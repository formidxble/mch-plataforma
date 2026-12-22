/** Datos inventados para la demostración y las pruebas. Ninguna persona es real. */
import type { Firestore } from '@google-cloud/firestore';
import type { Evento, Usuario } from './politica';

const usuario = (id: string, nombre: string, perfil: Usuario['perfil'], area: string, cursos: string[] = [], permisos: string[] = []): Usuario =>
  ({ id, nombre, perfil, area, cursos, permisos, correo: `${id}@example.cl`, activo: true, sesionVer: 1 });

export const USUARIOS: Usuario[] = [
  usuario('admin', 'Administración (ficticia)', 'admin', 'direccion'),
  usuario('utp', 'Jefatura UTP (ficticia)', 'directivo_utp', 'utp'),
  usuario('convivencia', 'Encargada de Convivencia (ficticia)', 'convivencia', 'convivencia'),
  usuario('pie', 'Educadora PIE (ficticia)', 'pie', 'pie', ['1A']),
  usuario('docente1', 'Docente de 1° A (ficticio)', 'docente', 'docente', ['1A']),
  usuario('docente2', 'Docente de 2° A (ficticia)', 'docente', 'docente', ['2A']),
  usuario('enfermeria', 'Enfermería (ficticia)', 'asistente_enfermeria', 'enfermeria', ['1A', '2A']),
];

const ESTUDIANTES = [
  ['e1', 'Estudiante Alerce', '1A'], ['e2', 'Estudiante Boldo', '1A'], ['e3', 'Estudiante Canelo', '1A'],
  ['e4', 'Estudiante Lenga', '2A'], ['e5', 'Estudiante Maitén', '2A'], ['e6', 'Estudiante Notro', '2A'],
] as const;

const evento = (id: string, student: string, course: string, date: string, autor: string, kind: string, confidentiality: Evento['confidentiality'], details: Record<string, string>): Evento => {
  const a = USUARIOS.find((u) => u.id === autor)!;
  return {
    id, rev: 1, student_id: student, course_id: course, date, area: a.area, kind, confidentiality, author_id: a.id, author_name: a.nombre,
    shared_with: [], details, created_at: `${date}T12:00:00.000Z`, updated_at: `${date}T12:00:00.000Z`, deleted_at: '', delete_reason: '',
  };
};

export const EVENTOS: Evento[] = [
  evento('sev_anot', 'e1', '1A', '2026-11-04', 'docente1', 'anotacion', 'normal', { polaridad: 'Positiva', summary: 'Ayudó a ordenar la sala de arte.' }),
  evento('sev_entr', 'e1', '1A', '2026-11-12', 'utp', 'entrevista', 'normal', { participantes: 'Apoderado ficticio', motivo: 'Avance en lectura', desarrollo: 'Se acuerda lectura diaria en casa.' }),
  evento('sev_prot', 'e1', '1A', '2026-11-18', 'convivencia', 'protocolo', 'restricted', { tipo_protocolo: 'Ejemplo ficticio', hechos: 'RESERVADO: antecedentes de ejemplo.', acciones_inmediatas: 'RESERVADO: acciones de ejemplo.' }),
  evento('sev_deri', 'e1', '1A', '2026-11-20', 'pie', 'derivacion', 'area', { institucion: 'Centro ficticio', motivo: 'INTERNO PIE: evaluación de ejemplo.' }),
  evento('sev_enfe', 'e1', '1A', '2026-11-25', 'enfermeria', 'atencion', 'area', { motivo: 'Dolor de cabeza', intervencion: 'INTERNO ENFERMERÍA: reposo de 15 minutos.' }),
  evento('sev_dos', 'e4', '2A', '2026-11-26', 'docente2', 'observacion', 'normal', { summary: 'Participa activamente en grupo.' }),
];

export async function sembrar(db: Firestore): Promise<void> {
  const b = db.batch();
  for (const { id, ...u } of USUARIOS) b.set(db.doc(`usuarios/${id}`), u);
  for (const [i, [id, nombre]] of ([['1A', '1° Básico A'], ['2A', '2° Básico A']] as const).entries()) {
    b.set(db.doc(`cursos/${id}`), { nombre, orden: i + 1, nomina: ESTUDIANTES.filter((e) => e[2] === id).map(([eid, n]) => ({ id: eid, nombre: n })) });
  }
  for (const [id, nombre, curso] of ESTUDIANTES) {
    const ref = db.doc(`estudiantes/${id}`);
    b.set(ref, { nombre, curso });
    b.set(ref.collection('reservado').doc('identidad'), { rut: `RUT-FICTICIO-${id}` });
    b.set(ref.collection('reservado').doc('contacto'), { apoderado: `Apoderado de ${nombre}`, correo: `apoderado.${id}@example.cl` });
  }
  const e1 = db.doc('estudiantes/e1').collection('reservado');
  b.set(e1.doc('pie'), { diagnostico: 'DIAGNÓSTICO FICTICIO', apoyosEnAula: 'Instrucciones breves y ubicación cercana a la pizarra.' });
  b.set(e1.doc('salud'), { alergias: 'ALERGIA FICTICIA', indicaciones: 'Avisar al apoderado.' });
  for (const { id, ...e } of EVENTOS) b.set(db.doc(`estudiantes/${e.student_id}/eventos/${id}`), e);
  await b.commit();
}
