/** Carga de resultados desde Excel, CSV o texto pegado, e ingreso a mano: siempre se revisa antes de guardar. */
import { useMemo, useState } from 'react';
import { chunks } from '../../../../lib/csv';
import { filasDeTexto, leerArchivo } from '../../../../lib/libroPlanillas';
import { armarResultado, bloqueDe, bloqueNuevo, CATALOGO_ID, claveGuardada, contenido, existente, leerHoja, objetivoGuardado, opParche, opResultado, pendientes, periodoLabel, periodosDe, TIPOS, type Bloque, type Periodo, type Tipo } from '../../../../lib/libroResultados';
import { can } from '../../../../lib/nav';
import { newId, type Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Modal } from '../../../../ui/kit';
import { delCurso, type Datos } from './comun';
import { Editor } from './Editor';

export interface Abrir {
  modo: 'planilla' | 'mano' | 'editar';
  tipo: Tipo;
  courseId?: string;
  periodo?: Periodo;
  asignatura?: string;
  actual?: Rec;
}

const AYUDA: Record<Tipo, string> = {
  dia: 'Planilla con un estudiante por fila y los indicadores en columnas, o solo los ejes con su porcentaje. Los ejes se leen de los títulos y se pueden corregir.',
  condiciones: 'Dimensiones con su porcentaje favorable y, si vienen, las preguntas del informe. Solo resultados del curso completo: nunca respuestas de una persona.',
  lector: 'Planilla con nombre o RUN y columnas de calidad, velocidad, dificultad y palabras por minuto.',
  prebasica: 'Pauta con ámbitos, núcleos y objetivos en filas y un estudiante por columna, con L, ML, PL o NE.',
};

/** Aviso y bloqueo de un bloque respecto de lo ya guardado. */
function situacion(b: Bloque, d: Datos, otros: Bloque[]): { tipo: 'ok' | 'warn' | 'err'; texto: string } {
  const p = pendientes(b);
  if (p.length) return { tipo: 'err', texto: p.join(' · ') };
  const data = armarResultado(b);
  const llave = (x: Bloque) => [x.tipo, x.courseId, x.periodo, x.tipo === 'dia' ? x.asignatura : ''].join('|');
  if (otros.some((x) => x !== b && x.incluir && llave(x) === llave(b))) return { tipo: 'err', texto: 'Otra hoja incluida tiene el mismo curso, período y asignatura' };
  const cur = existente(d.results, data);
  if (cur && !d.puedeEditar(cur)) return { tipo: 'err', texto: 'Ya existe y lo cargó otra persona: solo ella o UTP lo puede reemplazar' };
  if (cur) return { tipo: 'warn', texto: 'Reemplaza lo guardado y conserva conclusiones e informe' };
  return { tipo: 'ok', texto: 'Resultado nuevo' };
}

export function Importar({ abrir, d, onClose }: { abrir: Abrir; d: Datos; onClose: () => void }) {
  const { user, run, sync, toast } = useApp();
  const [tipo, setTipo] = useState<Tipo>(abrir.tipo);
  const [bloques, setBloques] = useState<Bloque[] | null>(() =>
    abrir.modo === 'editar' && abrir.actual
      ? [bloqueDe(abrir.actual, d.students)]
      : abrir.modo === 'mano'
        ? [bloqueNuevo(abrir.tipo, abrir.courseId ?? '', abrir.periodo ?? periodosDe(abrir.tipo)[0]!, delCurso(d, abrir.courseId ?? ''), abrir.asignatura)]
        : null,
  );
  const [texto, setTexto] = useState('');
  const [avisos, setAvisos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const editar = abrir.modo === 'editar' ? abrir.actual : undefined;

  const leer = (hojas: { archivo: string; name: string; rows: ReturnType<typeof filasDeTexto> }[], errores: string[]) => {
    const ctx = { courses: d.courses, students: d.students, ...(abrir.courseId ? { courseId: abrir.courseId } : {}) };
    const out = hojas.flatMap((h) => leerHoja(tipo, { name: h.name, rows: h.rows }, ctx, h.archivo) ?? []).map((b) => (b.tipo === 'dia' && !b.asignatura && abrir.asignatura ? { ...b, asignatura: abrir.asignatura } : b));
    const sin = hojas.length - out.length;
    if (!out.length) errores.push(`No se reconoció ${TIPOS.find((t) => t.id === tipo)!.largo} en lo entregado. Revise que sea el tipo correcto o ingréselo a mano.`);
    else if (sin) errores.push(`${sin} ${sin === 1 ? 'hoja no tenía' : 'hojas no tenían'} datos de este tipo y se omitió.`);
    setAvisos(errores);
    if (out.length) setBloques(out);
  };
  const archivos = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const errores: string[] = [];
    const hojas = [];
    for (const f of files) {
      try {
        for (const h of await leerArchivo(f)) hojas.push({ archivo: f.name.replace(/\.[^.]+$/, ''), name: h.name, rows: h.rows as string[][] });
      } catch (e) {
        errores.push(e instanceof Error ? e.message : `No se pudo leer ${f.name}.`);
      }
    }
    if (hojas.length) leer(hojas, errores);
    else setAvisos(errores);
    setBusy(false);
  };

  const estados = useMemo(
    () =>
      (bloques ?? []).map((b) => {
        if (!editar) return situacion(b, d, bloques ?? []);
        const cur = existente(d.results, armarResultado(b));
        const p = [...pendientes(b), ...(cur && cur.id !== editar.id ? ['Ya hay otro resultado con ese período y asignatura'] : [])];
        return { tipo: p.length ? ('err' as const) : ('ok' as const), texto: p.join(' · ') };
      }),
    [bloques, d, editar],
  );
  const listos = (bloques ?? []).filter((b, i) => b.incluir && estados[i]!.tipo !== 'err');
  const nuevosCatalogos = [...new Map(listos.filter((b) => b.tipo === 'prebasica' && b.catalogo.length).map((b) => [claveGuardada(b.catalogo, d.catalogos), b.catalogo])).entries()].filter(([k]) => !d.catalogos[k]);
  const faltaUtp = nuevosCatalogos.length > 0 && !can(user, 'libro.edit_fichas');

  const guardar = async () => {
    setBusy(true);
    const ok = await run(async () => {
      if (editar) return sync.mutate([opParche(editar, armarResultado(listos[0]!))]);
      if (nuevosCatalogos.length) {
        const cur = d.config.find((r) => r.clave === 'catalogo_prebasica');
        await sync.mutate([{ table: 'libro_config', op: 'upsert', id: cur?.id ?? CATALOGO_ID, expectedRev: cur?.rev ?? 0, data: { ...(cur ? contenido(cur) : {}), clave: 'catalogo_prebasica', catalogos: { ...(cur?.catalogos as object | undefined), ...Object.fromEntries(nuevosCatalogos.map(([k, l]) => [k, l.map(objetivoGuardado)])) } } }]);
      }
      for (const lote of chunks(listos, 10)) await sync.mutate(lote.map((b) => opResultado(d.results, { ...armarResultado(b), ...(b.tipo === 'prebasica' ? { catalogo: claveGuardada(b.catalogo, d.catalogos) } : {}) }, newId)));
      return true;
    });
    setBusy(false);
    if (ok === undefined) return;
    toast(editar ? 'Resultado corregido.' : listos.length === 1 ? 'Resultado guardado.' : `${listos.length} resultados guardados.`, 'ok');
    onClose();
  };

  const nombre = TIPOS.find((t) => t.id === tipo)!.largo;
  const titulo = abrir.modo === 'editar' ? `Corregir · ${nombre}` : abrir.modo === 'mano' ? `Ingresar a mano · ${nombre}` : `Cargar planilla · ${nombre}`;
  return (
    <Modal title={titulo} onClose={onClose} wide>
      <div className="res-form">
        {!bloques ? (
          <>
            <div className="lib-seg" role="group" aria-label="Tipo de resultado">
              {TIPOS.map((t) => (
                <button key={t.id} aria-pressed={t.id === tipo} className={t.id === tipo ? 'on' : ''} onClick={() => setTipo(t.id)}>
                  {t.label}
                </button>
              ))}
            </div>
            <p className="muted">{AYUDA[tipo]}</p>
            <label className="reg-fld">
              <span>Archivos Excel o CSV (uno o varios)</span>
              <input type="file" multiple accept=".xlsx,.xls,.csv,.txt,.htm,.html" disabled={busy} onChange={(e) => void archivos(e.target.files)} />
            </label>
            <label className="reg-fld">
              <span>Pegar texto</span>
              <textarea rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Celdas copiadas de una planilla, o el texto seleccionado y copiado del informe PDF" />
            </label>
            <div className="row end">
              <button className="lib-primary" disabled={!texto.trim() || busy} onClick={() => leer([{ archivo: '', name: 'Texto pegado', rows: filasDeTexto(texto) }], [])}>
                Leer texto
              </button>
            </div>
          </>
        ) : null}
        {avisos.map((a) => (
          <p key={a} className="alert warn">
            {a}
          </p>
        ))}
        {bloques?.map((b, i) => {
          const e = estados[i]!;
          const set = (n: Bloque) => setBloques(bloques.map((x, k) => (k === i ? n : x)));
          const cuerpo = (
            <>
              {b.anio && b.anio !== d.year ? <p className="alert warn">El archivo menciona el año {b.anio} y se guardará en {d.year}. Revise que sea el correcto.</p> : null}
              <Editor b={b} set={set} d={d} fijo={!!editar} />
            </>
          );
          if (bloques.length === 1)
            return (
              <div key={i}>
                {e.texto ? <p className={`reg-tag ${e.tipo}`}>{e.texto}</p> : null}
                {cuerpo}
              </div>
            );
          return (
            <details key={i} className="res-bloque" open={e.tipo === 'err' && bloques.length < 4}>
              <summary>
                <input type="checkbox" aria-label={`Incluir ${b.hoja}`} checked={b.incluir} onChange={(x) => set({ ...b, incluir: x.target.checked })} />
                <b>{b.hoja}</b>
                <span className="muted">
                  {[str(d.courses.find((c) => c.id === b.courseId)?.name), b.tipo === 'dia' ? b.asignatura : '', periodoLabel(b.tipo, b.periodo), b.filas.length ? `${b.filas.length} estudiantes` : `${b.ejes.length} ejes`].filter(Boolean).join(' · ')}
                </span>
                <span className={`reg-tag ${e.tipo}`}>{e.texto}</span>
              </summary>
              {cuerpo}
            </details>
          );
        })}
        {faltaUtp ? <p className="alert warn">Esta pauta de Prebásica trae objetivos que aún no están guardados. Pida a UTP que cargue la primera; después podrá cargar las siguientes.</p> : null}
        {bloques ? (
          <div className="row end res-pie">
            <button className="lib-btn" onClick={() => (abrir.modo === 'planilla' ? (setBloques(null), setAvisos([])) : onClose())}>
              {abrir.modo === 'planilla' ? 'Elegir otro archivo' : 'Cancelar'}
            </button>
            <button className="lib-primary" disabled={busy || !listos.length || faltaUtp} onClick={() => void guardar()}>
              {busy ? 'Guardando…' : listos.length > 1 ? `Guardar ${listos.length} resultados` : 'Guardar resultado'}
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
