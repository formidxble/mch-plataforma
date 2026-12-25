/** Cursos sin reportes: estudiantes sin registros o sin entrevistas en un período, y resumen comparado de los cursos. */
import { FileSpreadsheet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { estudiantesDelCurso } from '../../../../lib/libroConsejo';
import { coincideEstudiante, nombreLista } from '../../../../lib/libroRegistro';
import { COLUMNAS, periodos, resumenCursos, sinReportes, type Falta } from '../../../../lib/libroSinReportes';
import { buildXlsx } from '../../../../lib/xlsx';
import { str, useApp, useTables } from '../../../../ui/context';
import { Badge, Page, Status } from '../../../../ui/kit';
import { Anios } from '../reuniones';
import { useBase } from '../reuniones/datos';
import { Seg } from '../reuniones/piezas';

export default function SinReportes({ path: _path }: { path: string }) {
  const { info } = useApp();
  const base = useBase();
  const [year, setYear] = useState(info.activeYear);
  const t = useTables(['student_events', 'attendance', 'plans', 'course_events'], { year });
  const [vista, setVista] = useState<'falta' | 'resumen'>('falta');
  const [falta, setFalta] = useState<Falta>('registros');
  const lista = periodos(year, todayIso());
  const [pid, setPid] = useState('anio');
  const p = lista.find((x) => x.id === pid)!.p;
  const [q, setQ] = useState('');
  const cursos = base.courses.filter((c) => c.status !== 'inactivo');
  // Cada estudiante, en el curso que tenía ese año.
  const students = useMemo(() => cursos.flatMap((c) => estudiantesDelCurso(base.students, c.id, year, info.activeYear).map((s) => ({ ...s, course_id: c.id }))), [base.students, base.courses, year, info.activeYear]);
  const filas = useMemo(() => sinReportes(cursos, students, t.data.student_events ?? [], p), [students, t.data.student_events, p.desde, p.hasta]);
  const resumen = useMemo(() => resumenCursos(cursos, { students, events: t.data.student_events ?? [], attendance: t.data.attendance ?? [], plans: t.data.plans ?? [], courseEvents: t.data.course_events ?? [] }, p), [students, t.data, p.desde, p.hasta]);
  const de = (x: (typeof filas)[number]) => (falta === 'registros' ? x.sinRegistros : x.sinEntrevistas).filter((s) => coincideEstudiante(s, q)).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b)));
  const total = filas.reduce((n, x) => n + (falta === 'registros' ? x.sinRegistros : x.sinEntrevistas).length, 0);
  const matricula = filas.reduce((n, x) => n + x.matricula, 0);
  const cargando = (t.loading && !(t.data.student_events ?? []).length) || (base.loading && !students.length);
  const maximos = Object.fromEntries(COLUMNAS.map((c) => [c.id, Math.max(0, ...resumen.map((r) => r[c.id]))]));

  const excel = () => {
    const nombre = lista.find((x) => x.id === pid)!.label;
    downloadBytes(
      `cursos-sin-reportes-${year}.xlsx`,
      buildXlsx([
        { name: 'Sin registros', rows: [['Curso', 'Estudiante', 'Último registro', 'Período'], ...filas.flatMap((x) => x.sinRegistros.map((s) => [str(x.course.name), nombreLista(s), x.ultimo.get(s.id) ?? '', nombre]))] },
        { name: 'Sin entrevistas', rows: [['Curso', 'Estudiante', 'Último registro', 'Período'], ...filas.flatMap((x) => x.sinEntrevistas.map((s) => [str(x.course.name), nombreLista(s), x.ultimo.get(s.id) ?? '', nombre]))] },
        { name: 'Resumen por curso', rows: [['Curso', ...COLUMNAS.map((c) => c.label)], ...resumen.map((r) => [str(r.course.name), ...COLUMNAS.map((c) => r[c.id])])] },
      ]),
      XLSX_MIME,
    );
  };

  return (
    <Page
      title="Cursos sin reportes"
      subtitle="Estudiantes que nadie ha registrado o entrevistado, y comparación entre cursos"
      actions={
        <button className="lib-btn" onClick={excel} disabled={cargando}>
          <FileSpreadsheet size={16} aria-hidden="true" /> Descargar Excel
        </button>
      }
    >
      <Status loading={t.loading || base.loading} error={t.error ?? base.error} onRetry={() => void t.refresh()} />
      <Seg
        label="Vista"
        opciones={[
          { id: 'falta', label: 'Estudiantes sin reportes' },
          { id: 'resumen', label: 'Resumen por curso' },
        ]}
        value={vista}
        onChange={setVista}
      />
      <div className="lib-filtros">
        <select aria-label="Período" value={pid} onChange={(e) => setPid(e.target.value)}>
          {lista.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
        <Anios year={year} onChange={setYear} />
        {vista === 'falta' ? (
          <>
            <Seg
              label="Qué falta"
              opciones={[
                { id: 'registros', label: 'Sin ningún registro' },
                { id: 'entrevistas', label: 'Sin entrevista' },
              ]}
              value={falta}
              onChange={setFalta}
            />
            <div className="lib-buscar">
              <input type="search" placeholder="Buscar estudiante" aria-label="Buscar estudiante" style={{ paddingLeft: 12 }} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </>
        ) : null}
      </div>
      {cargando ? null : vista === 'falta' ? (
        <>
          <p data-testid="sin-total">
            <strong>
              {total} de {matricula} estudiantes
            </strong>{' '}
            {falta === 'registros' ? 'no tienen registros' : 'no tienen entrevistas'} en el período. Los registros reservados también cuentan.
          </p>
          <div className="con-cursos">
            {filas
              .map((x) => ({ x, l: de(x) }))
              .filter(({ l }) => l.length)
              .map(({ x, l }) => (
                <details key={x.course.id} className="lib-card nopad con-curso" open={!!q.trim() || filas.length === 1 || undefined}>
                  <summary>
                    <strong>{str(x.course.name)}</strong>
                    <Badge tone={l.length * 2 > x.matricula ? 'danger' : 'warn'}>
                      {l.length} de {x.matricula}
                    </Badge>
                  </summary>
                  <div>
                    <ul className="con-lista">
                      {l.map((s) => (
                        <li key={s.id}>
                          <a href={`#/estudiantes/${encodeURIComponent(s.id)}`}>{nombreLista(s)}</a>
                          <small className="muted">{x.ultimo.get(s.id) ? `Último registro del año: ${formatDate(x.ultimo.get(s.id))}` : 'Sin registros en el año'}</small>
                        </li>
                      ))}
                    </ul>
                  </div>
                </details>
              ))}
          </div>
          {!total ? <p className="lib-vacio">Todos los estudiantes tienen al menos uno en el período.</p> : null}
        </>
      ) : (
        <section className="lib-card nopad sin-tabla">
          <table className="lib-t" aria-label="Resumen por curso">
            <thead>
              <tr>
                <th>Curso</th>
                {COLUMNAS.map((c) => (
                  <th key={c.id}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {resumen.map((r) => (
                <tr key={r.course.id}>
                  <td className="nom">
                    <a href={`#/cursos/${encodeURIComponent(r.course.id)}`}>{str(r.course.name)}</a>
                  </td>
                  {COLUMNAS.map((c) => (
                    <td key={c.id} className={c.id !== 'matricula' && resumen.length > 1 && r[c.id] > 0 && r[c.id] === maximos[c.id] ? 'max' : ''}>
                      {c.id === 'porEstudiante' ? String(r[c.id]).replace('.', ',') : r[c.id] || ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </Page>
  );
}
