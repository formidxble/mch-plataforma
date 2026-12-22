/**
 * Único módulo que habla con Firestore. Aplica la política antes de devolver datos y
 * escribe la bitácora ANTES de entregar: si no se puede dejar registro, no hay lectura.
 *
 * Colecciones:
 *   usuarios/{id}                         funcionario, perfil, cursos
 *   cursos/{id}                           nombre + nómina agrupada (1 lectura por curso, sin RUT)
 *   estudiantes/{id}                      nombre y curso
 *   estudiantes/{id}/reservado/{seccion}  identidad · contacto · pie · salud, cada una por separado
 *   estudiantes/{id}/eventos/{id}         registro único (schemas/event-catalog.json)
 *   bitacora/{id}                         solo se agrega
 */
import { randomUUID } from 'node:crypto';
import type { DocumentReference, Firestore, Transaction } from '@google-cloud/firestore';
import { ApiError, validation } from '../../../backends/shared/errors';
import {
  confidencialidadFinal, enSuAlcance, puedeCrearEvento, puedeModificarEvento, puedeVerEvento, seccionesFicha,
  tienePermiso, tipoEvento, tiposQuePuedeCrear, veTodosLosCursos,
  type Evento, type Usuario,
} from './politica';

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_TEXTO = 10_000;

type Accion = 'ingresar' | 'ver_ficha' | 'crear' | 'corregir' | 'anular' | 'exportar_titular' | 'ver_bitacora';

export class Repositorio {
  /** Documentos leídos: sirve para estimar el consumo de la cuota gratuita. */
  lecturas = 0;

  constructor(private db: Firestore, private ahora: () => Date = () => new Date()) {}

  // ─────────── Usuarios ───────────

  async usuarioPorCorreo(correo: string): Promise<Usuario | null> {
    const r = await this.db.collection('usuarios').where('correo', '==', correo.toLowerCase()).limit(1).get();
    this.lecturas += Math.max(1, r.size);
    const d = r.docs[0];
    return d ? ({ ...d.data(), id: d.id } as Usuario) : null;
  }

  async usuario(id: string): Promise<Usuario | null> {
    const d = await this.leer(this.db.doc(`usuarios/${idValido(id)}`));
    return d ? ({ ...d, id } as Usuario) : null;
  }

  async usuariosDemo(): Promise<Pick<Usuario, 'id' | 'nombre' | 'perfil' | 'cursos'>[]> {
    const r = await this.db.collection('usuarios').get();
    return r.docs.map((d) => { const u = d.data() as Usuario; return { id: d.id, nombre: u.nombre, perfil: u.perfil, cursos: u.cursos }; });
  }

  // ─────────── Lecturas ───────────

  async cursos(u: Usuario) {
    if (veTodosLosCursos(u)) {
      const r = await this.db.collection('cursos').orderBy('orden').get();
      this.lecturas += Math.max(1, r.size);
      return r.docs.map((d) => ({ id: d.id, nombre: d.get('nombre') as string, estudiantes: d.get('nomina') as { id: string; nombre: string }[] }));
    }
    const docs = await Promise.all(u.cursos.map(async (id) => ({ id, d: await this.leer(this.db.doc(`cursos/${idValido(id)}`)) })));
    return docs.filter((x) => x.d).map((x) => ({ id: x.id, nombre: x.d!.nombre as string, estudiantes: x.d!.nomina as { id: string; nombre: string }[] }));
  }

  async ficha(u: Usuario, estudianteId: string) {
    const ref = this.db.doc(`estudiantes/${idValido(estudianteId)}`);
    const est = await this.estudianteEnAlcance(u, ref, 'ver_ficha');
    const s = seccionesFicha(u, est.curso);
    const seccion = async (permitido: boolean, nombre: string) => (permitido ? this.leer(ref.collection('reservado').doc(nombre)) : null);
    // Lo no permitido ni siquiera se lee de la base.
    const [identidad, contacto, pie, salud, eventos] = await Promise.all([
      seccion(s.rut, 'identidad'), seccion(s.contacto, 'contacto'),
      seccion(s.diagnosticoPie || s.apoyosEnAula, 'pie'), seccion(s.salud, 'salud'),
      this.eventos(ref),
    ]);
    const visibles = eventos.filter((e) => !e.deleted_at && puedeVerEvento(u, e));
    const salida = {
      id: estudianteId, nombre: est.nombre, curso: est.curso,
      ...(identidad ? { rut: identidad.rut as string } : {}),
      ...(contacto ? { contacto } : {}),
      ...(pie ? { pie: s.diagnosticoPie ? pie : { apoyosEnAula: pie.apoyosEnAula } } : {}),
      ...(salud ? { salud } : {}),
      eventos: visibles.map((e) => ({ ...e, tipoNombre: tipoEvento(e.kind)?.label ?? e.kind, puedeModificar: puedeModificarEvento(u, e) })),
      puedeCrear: tiposQuePuedeCrear(u, est.curso),
    };
    const secciones = ['rut', 'contacto', 'pie', 'salud'].filter((k) => k in salida);
    await this.anotar(u, 'ver_ficha', estudianteId, { secciones, eventos: visibles.map((e) => e.id) });
    return salida;
  }

  // ─────────── Escrituras ───────────

  async crear(u: Usuario, estudianteId: string, datos: Record<string, unknown>) {
    const ref = this.db.doc(`estudiantes/${idValido(estudianteId)}`);
    const est = await this.estudianteEnAlcance(u, ref, 'crear');
    const kind = String(datos.kind ?? '');
    if (!tipoEvento(kind)) throw validation('Tipo de registro desconocido.');
    if (!puedeCrearEvento(u, kind, est.curso)) return this.negar(u, 'crear', estudianteId);
    const ts = this.ahora().toISOString();
    const e: Omit<Evento, 'id'> = {
      rev: 1, student_id: estudianteId, course_id: est.curso, date: fecha(datos.date), area: u.area, kind,
      confidentiality: confidencialidadFinal(kind, datos.confidentiality), author_id: u.id, author_name: u.nombre,
      shared_with: [], details: detalles(kind, datos.details), created_at: ts, updated_at: ts, deleted_at: '', delete_reason: '',
    };
    const evRef = ref.collection('eventos').doc(`sev_${randomUUID()}`);
    await this.db.runTransaction(async (t) => {
      t.create(evRef, e);
      this.anotarEn(t, u, 'crear', estudianteId, { evento: evRef.id, kind });
    });
    return { id: evRef.id, rev: 1 };
  }

  corregir(u: Usuario, estudianteId: string, eventoId: string, datos: Record<string, unknown>) {
    return this.modificar(u, 'corregir', estudianteId, eventoId, datos.expectedRev, (e) => ({
      date: fecha(datos.date ?? e.date), details: detalles(e.kind, datos.details),
    }));
  }

  anular(u: Usuario, estudianteId: string, eventoId: string, datos: Record<string, unknown>) {
    const motivo = String(datos.motivo ?? '').trim();
    if (motivo.length < 5) throw validation('Indique el motivo de la anulación.');
    return this.modificar(u, 'anular', estudianteId, eventoId, datos.expectedRev, () => ({
      deleted_at: this.ahora().toISOString(), delete_reason: motivo.slice(0, 500),
    }));
  }

  private async modificar(u: Usuario, accion: Accion, estudianteId: string, eventoId: string, expectedRev: unknown, cambio: (e: Evento) => Partial<Evento>) {
    const ref = this.db.doc(`estudiantes/${idValido(estudianteId)}/eventos/${idValido(eventoId)}`);
    const r = await this.db.runTransaction(async (t) => {
      const d = await t.get(ref);
      this.lecturas++;
      const e = d.exists ? ({ ...d.data(), id: d.id } as Evento) : null;
      // Misma respuesta si no existe o si no puede verlo: no se revela que existe.
      if (!e || e.deleted_at || !puedeVerEvento(u, e)) return null;
      if (!puedeModificarEvento(u, e)) return null;
      if (e.rev !== expectedRev) throw new ApiError('CONFLICT', 'Otra persona modificó este registro. Actualice antes de guardar.', { serverRev: e.rev });
      t.update(ref, { ...cambio(e), rev: e.rev + 1, updated_at: this.ahora().toISOString() });
      this.anotarEn(t, u, accion, estudianteId, { evento: eventoId, kind: e.kind });
      return { id: eventoId, rev: e.rev + 1 };
    });
    return r ?? this.negar(u, accion, estudianteId);
  }

  // ─────────── Derechos del titular y bitácora ───────────

  /** Todo lo que el colegio guarda de un estudiante, para responder una solicitud de acceso. */
  async exportarTitular(u: Usuario, estudianteId: string) {
    const ref = this.db.doc(`estudiantes/${idValido(estudianteId)}`);
    if (!tienePermiso(u, 'core.derechos_titular')) return this.negar(u, 'exportar_titular', estudianteId);
    const est = await this.leer(ref);
    if (!est) throw validation('Estudiante no encontrado.');
    const [reservado, eventos] = await Promise.all([ref.collection('reservado').get(), this.eventos(ref)]);
    this.lecturas += reservado.size;
    const reservados = eventos.filter((e) => !puedeVerEvento(u, e)).length;
    await this.anotar(u, 'exportar_titular', estudianteId, { eventos: eventos.length - reservados, reservados });
    return {
      generado: this.ahora().toISOString(), estudiante: { id: estudianteId, ...est },
      secciones: Object.fromEntries(reservado.docs.map((d) => [d.id, d.data()])),
      eventos: eventos.filter((e) => puedeVerEvento(u, e)),
      // Puede haber datos de terceros o de una investigación: los revisa Convivencia antes de entregar.
      pendientesDeRevision: reservados,
    };
  }

  async bitacora(u: Usuario) {
    if (!tienePermiso(u, 'core.audit')) return this.negar(u, 'ver_bitacora', '');
    const r = await this.db.collection('bitacora').orderBy('fecha', 'desc').limit(100).get();
    this.lecturas += r.size;
    await this.anotar(u, 'ver_bitacora', '', {});
    return r.docs.map((d) => d.data());
  }

  anotar(u: Usuario, accion: Accion, estudianteId: string, detalle: Record<string, unknown>, permitido = true) {
    return this.db.collection('bitacora').doc().create(this.fila(u, accion, estudianteId, detalle, permitido));
  }

  private anotarEn(t: Transaction, u: Usuario, accion: Accion, estudianteId: string, detalle: Record<string, unknown>) {
    t.create(this.db.collection('bitacora').doc(), this.fila(u, accion, estudianteId, detalle, true));
  }

  /** Guarda qué se consultó, nunca el contenido ni nombres de estudiantes. */
  private fila(u: Usuario, accion: Accion, estudianteId: string, detalle: Record<string, unknown>, permitido: boolean) {
    return { fecha: this.ahora().toISOString(), usuario_id: u.id, usuario: u.nombre, perfil: u.perfil, accion, estudiante_id: estudianteId, permitido, detalle };
  }

  // ─────────── Internos ───────────

  private async negar(u: Usuario, accion: Accion, estudianteId: string): Promise<never> {
    await this.anotar(u, accion, estudianteId, {}, false);
    throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
  }

  private async estudianteEnAlcance(u: Usuario, ref: DocumentReference, accion: Accion) {
    const est = (await this.leer(ref)) as { nombre: string; curso: string } | null;
    if (!est || !enSuAlcance(u, est.curso)) return this.negar(u, accion, ref.id);
    return est;
  }

  private async eventos(ref: DocumentReference): Promise<Evento[]> {
    const r = await ref.collection('eventos').orderBy('date', 'desc').get();
    this.lecturas += Math.max(1, r.size);
    return r.docs.map((d) => ({ ...d.data(), id: d.id }) as Evento);
  }

  private async leer(ref: DocumentReference): Promise<Record<string, unknown> | null> {
    this.lecturas++;
    const d = await ref.get();
    return d.exists ? (d.data() as Record<string, unknown>) : null;
  }
}

function idValido(id: string): string {
  if (typeof id !== 'string' || !ID.test(id)) throw validation('Identificador inválido.');
  return id;
}

function fecha(v: unknown): string {
  const s = String(v ?? '');
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw validation('Fecha inválida.');
  return s;
}

/** Solo entran los campos que define el catálogo; el resto se descarta. */
function detalles(kind: string, v: unknown): Record<string, string> {
  const src = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const campo of tipoEvento(kind)?.requiredFields ?? []) {
    const t = typeof src[campo] === 'string' ? src[campo].trim() : '';
    if (!t) throw validation(`Falta completar: ${campo.replaceAll('_', ' ')}.`, { campo });
    if (t.length > MAX_TEXTO) throw validation(`Texto demasiado largo en: ${campo.replaceAll('_', ' ')}.`, { campo });
    if (campo === 'polaridad' && t !== 'Positiva' && t !== 'Negativa') throw validation('Indique si la anotación es positiva o negativa.', { campo });
    out[campo] = t;
  }
  return out;
}
