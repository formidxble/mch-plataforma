/** Registros inventados para las pruebas de informes y Mis acciones. */
type Backend = { year: number; seed: (db: string, table: string, rows: Record<string, unknown>[]) => void };

export function sembrar(backend: Backend) {
  const y = backend.year;
  const ev = (id: string, student_id: string, author_id: string, x: Record<string, unknown>) => ({ id, student_id, course_id: student_id === 'stu_3' ? 'crs_2a' : 'crs_1a', date: `${y}-05-10`, area: 'docente', status: 'registrado', confidentiality: 'normal', author_id, details: {}, flags: {}, ...x });
  backend.seed('DB_LIBRO', 'student_events', [
    ev('sev_nota', 'stu_1', 'usr_docente', { kind: 'observacion', summary: 'Participa con entusiasmo en lectura' }),
    ev('sev_sens', 'stu_1', 'usr_utp', { kind: 'observacion', area: 'utp', summary: 'Texto sensible de prueba', confidentiality: 'area' }),
    ev('sev_res', 'stu_1', 'usr_conv', { kind: 'protocolo', area: 'convivencia', summary: 'Texto reservado de prueba', confidentiality: 'restricted' }),
    ev('sev_carta', 'stu_2', 'usr_docente', { kind: 'carta', area: 'convivencia', summary: 'Compromiso de prueba', status: 'impresa', carta: { titulo: 'Compromiso de prueba', cuerpo: 'Texto' } }),
  ]);
  backend.seed('DB_LIBRO', 'agreements', [
    { id: 'agr_1', event_id: 'sev_nota', scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', course_id: 'crs_1a', text: 'Enviar guía de lectura', responsible_id: 'usr_docente', due_date: `${y}-05-20`, status: 'pendiente' },
  ]);
}
