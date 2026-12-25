/** Entrega de carga horaria: documento por docente («Propuesta <año>») y planilla consolidada. */
import { FileSpreadsheet, Pencil, Printer, Table2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { contractByType, fmtN, type HourType } from '../../lib/dotacion';
import { jefaturasDe, lineasLectivas, planillaConsolidada, textoEntrega } from '../../lib/horarioDocente';
import { teacherCodes } from '../../lib/mantenimiento';
import type { Rec } from '../../lib/sync';
import { downloadBytes, XLSX_MIME } from '../../lib/descarga';
import { buildXlsx, type Cell } from '../../lib/xlsx';
import { str } from '../../ui/context';
import { Status } from '../../ui/kit';
import { fileName, rememberTeacher, sortedTeachers, TeacherPicker, usePrintSheets, useSelectedTeacher } from './cargaParts';
import { TeacherEditor } from './editors';
import { MantPage, MTabs } from './parts';
import { useStaffing, type Staffing } from './useStaffing';

const TYPES: HourType[] = ['SR', 'SEP', 'PIE'];
const TAB_KEY = 'mch.mant.entrega.tab';
const HIDE_KEY = 'mch.mant.entrega.talleres';

const today = () => new Date().toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/-/g, '/');

export function Entrega() {
  const s = useStaffing();
  const list = useMemo(() => sortedTeachers(s), [s.teachers]); // eslint-disable-line react-hooks/exhaustive-deps
  const [t, choose, move] = useSelectedTeacher(list);
  const [tab, setTabState] = useState(() => sessionStorage.getItem(TAB_KEY) ?? 'doc');
  const setTab = (v: string) => (sessionStorage.setItem(TAB_KEY, v), setTabState(v));
  const [hide, setHideState] = useState(() => sessionStorage.getItem(HIDE_KEY) === '1');
  const setHide = (v: boolean) => (sessionStorage.setItem(HIDE_KEY, v ? '1' : '0'), setHideState(v));
  const [editTeacher, setEditTeacher] = useState<Rec | null>(null);
  const render = useCallback((x: Rec) => <PropuestaSheet s={s} t={x} hide={hide} />, [s, hide]);
  const [printNode, print] = usePrintSheets(render);
  const codes = useMemo(() => teacherCodes(s.teachers), [s.teachers]);
  const rows = useMemo(() => planillaConsolidada(list, s.assignments, s.plan, s.tbl, (id) => jefaturasDe(id, s.plan.cursos, s.assignments), hide), [list, s.assignments, s.plan, s.tbl, hide]);

  const excelConsolidado = () => {
    const head: Cell[] = ['Docente', 'Código', 'Jefatura', 'Contrato', 'Máx. aula', 'Aula', 'Crono', 'Dif.', 'Asignación', 'Otras funciones'];
    const main: Cell[][] = [head, ...rows.map((r) => [str(r.teacher.nombre), codes.get(r.teacher.id) ?? '', r.jefatura.join(', '), r.contrato, r.max, r.aula, r.crono, r.dif, r.asignacion.join('\n'), r.otras])];
    const detalle: Cell[][] = [['Curso', 'Asignatura', 'Nombre', 'Docente', 'Código', 'Horas', 'Tipo', 'Franja', 'Sala']];
    const order = new Map(s.plan.cursos.map((c) => [c.id, c.orden]));
    const sorted = s.assignments.filter((a) => Number(a.horas) > 0).sort((a, b) => (order.get(String((a.cursos as string[])?.[0])) ?? 999) - (order.get(String((b.cursos as string[])?.[0])) ?? 999));
    for (const a of sorted) {
      const doc = s.teacherById.get(str(a.docente_id));
      const sala = s.plan.espacios.find((e) => e.id === str(a.espacio))?.nombre ?? '';
      for (const cid of Array.isArray(a.cursos) ? (a.cursos as string[]) : []) {
        detalle.push([s.plan.cursos.find((c) => c.id === cid)?.nombre ?? cid, s.plan.asignaturas.find((x) => x.id === a.asignatura)?.nombre ?? str(a.asignatura), hide && /^ta\d$/.test(str(a.asignatura)) ? '' : str(a.nombre), str(doc?.nombre), codes.get(str(a.docente_id)) ?? '', Number(a.horas), str(a.tipo) || 'SR', str(a.franja), sala]);
      }
    }
    const bytes = buildXlsx([
      { name: `Carga ${s.anio}`, rows: main },
      { name: 'Detalle por asignación', rows: detalle },
    ]);
    downloadBytes(fileName(`Entrega de carga ${s.anio} consolidada.xlsx`), bytes, XLSX_MIME);
  };

  const excelPorDocente = () => {
    const resumen: Cell[][] = [['Docente', 'Correo', 'Ciclo', ...TYPES, 'Total', 'Horas lectivas']];
    for (const x of list) resumen.push([str(x.nombre), emailOf(s, x), str(x.ciclo), ...TYPES.map((ty) => contractByType(x, ty)), TYPES.reduce((a, ty) => a + contractByType(x, ty), 0), lineasLectivas(x, s.assignments, s.plan, hide).reduce((a, l) => a + l.horas, 0)]);
    const sheets = [{ name: 'Resumen', rows: resumen }, ...list.map((x) => ({ name: str(x.nombre) || x.id, rows: propuestaRows(s, x, hide) }))];
    downloadBytes(fileName(`Entrega de carga ${s.anio}.xlsx`), buildXlsx(sheets), XLSX_MIME);
  };

  return (
    <MantPage
      title={`Entrega de carga horaria ${s.anio}`}
      lede={
        <>
          Reemplaza la última hoja de DOTACIÓN: se arma sola desde la base de dotación y se imprime o exporta en Excel con <strong>un profesor por hoja</strong> listo para firma.
        </>
      }
    >
      <div className="m-actions m-actions--left m-entrega-acts">
        <label className="m-check">
          <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> Ocultar nombres de talleres
        </label>
        <button className="m-btn" onClick={() => print(list)} disabled={!list.length}>
          <Printer size={16} aria-hidden="true" /> Imprimir todas
        </button>
        <button className="m-btn" onClick={excelConsolidado} disabled={!list.length}>
          <Table2 size={16} aria-hidden="true" /> Excel consolidado
        </button>
        <button className="m-btn m-btn--primary" onClick={excelPorDocente} disabled={!list.length}>
          <FileSpreadsheet size={16} aria-hidden="true" /> Excel (1 hoja por docente)
        </button>
      </div>
      <MTabs
        label="Vista de la entrega"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'doc', label: 'Documento por docente' },
          { id: 'planilla', label: 'Planilla consolidada' },
        ]}
      />
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      <section className="m-panel">
        {!t ? (
          <p className="m-empty">No hay docentes en la dotación {s.anio}.</p>
        ) : tab === 'doc' ? (
          <>
            <div className="m-toolbar m-toolbar--between">
              <TeacherPicker list={list} current={t} onChoose={choose} onMove={move} />
              <div className="m-actions">
                <button className="m-btn" onClick={() => setEditTeacher(t)}>
                  <Pencil size={16} aria-hidden="true" /> Editar docente y otras funciones
                </button>
                <button className="m-btn" onClick={() => print([t])}>
                  <Printer size={16} aria-hidden="true" /> Imprimir / PDF
                </button>
              </div>
            </div>
            <div className="m-doc-bg">
              <PropuestaSheet s={s} t={t} hide={hide} />
            </div>
          </>
        ) : (
          <div className="m-table-wrap">
            <table className="m-table m-table--dense m-consol">
              <thead>
                <tr>
                  <th>Docente</th>
                  <th>Contrato</th>
                  <th>Máx. aula</th>
                  <th>Aula</th>
                  <th>Crono</th>
                  <th>Dif.</th>
                  <th>Asignación</th>
                  <th>Otras funciones</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.teacher.id} className={r.teacher.vacante === true ? 'is-vacant' : ''}>
                    <td className="m-consol__doc">
                      <button
                        className="m-link"
                        onClick={() => {
                          rememberTeacher(r.teacher.id);
                          choose(r.teacher.id);
                          setTab('doc');
                        }}
                      >
                        {str(r.teacher.nombre) || 'Sin nombre'}
                      </button>
                      <span className="m-consol__code">
                        {codes.get(r.teacher.id)}
                        {r.jefatura.length ? ` · Jefatura ${r.jefatura.join(', ')}` : ''}
                      </span>
                    </td>
                    <td>{fmtN(r.contrato)}</td>
                    <td>{r.max}</td>
                    <td>{fmtN(r.aula)}</td>
                    <td>{fmtN(r.crono)}</td>
                    <td className={r.dif < 0 ? 'is-high' : ''}>{fmtN(r.dif)}</td>
                    <td className="m-consol__asig">
                      {r.asignacion.map((l, i) => (
                        <div key={i}>{l}</div>
                      ))}
                    </td>
                    <td>{r.otras}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {printNode}
      {editTeacher ? <TeacherEditor anio={s.anio} record={editTeacher} users={s.users} onClose={() => setEditTeacher(null)} /> : null}
    </MantPage>
  );
}

const emailOf = (s: Staffing, t: Rec) => str(s.usersById.get(str(t.user_id))?.email);

export function PropuestaSheet({ s, t, hide }: { s: Staffing; t: Rec; hide: boolean }) {
  const lineas = lineasLectivas(t, s.assignments, s.plan, hide);
  const total = TYPES.reduce((a, ty) => a + contractByType(t, ty), 0);
  return (
    <article className="m-doc m-doc--prop" aria-label={`Entrega de carga de ${str(t.nombre)}`}>
      <div className="m-doc__body">
        <p className="m-doc__colegio">{s.est.nombre}</p>
        <p className="m-doc__unidad">UTP</p>
        <h1 className="m-doc__title">Propuesta {s.anio}</h1>
        <table className="m-doc-t m-doc-t--info m-doc-t--prop">
          <tbody>
            <tr>
              <th>Nombre</th>
              <td>
                <strong>{str(t.nombre)}</strong>
              </td>
            </tr>
            <tr>
              <th>Correo</th>
              <td>{emailOf(s, t)}</td>
            </tr>
            <tr>
              <th>Ciclo</th>
              <td>{str(t.ciclo)}</td>
            </tr>
          </tbody>
        </table>
        <h4 className="m-doc__h4">Horas</h4>
        <table className="m-doc-t m-doc-t--tipo">
          <thead>
            <tr>
              <th>Tipo</th>
              <th className="t-num">Total</th>
            </tr>
          </thead>
          <tbody>
            {TYPES.map((ty) => (
              <tr key={ty}>
                <td>{ty}</td>
                <td className="t-num">{fmtN(contractByType(t, ty))}</td>
              </tr>
            ))}
            <tr className="is-total">
              <th>Total</th>
              <th className="t-num">{fmtN(total)}</th>
            </tr>
          </tbody>
        </table>
        <h4 className="m-doc__h4">Horas lectivas</h4>
        <table className="m-doc-t m-doc-t--lect">
          <thead>
            <tr>
              <th>Curso</th>
              <th>Asignatura</th>
              <th className="t-num">Horas</th>
            </tr>
          </thead>
          <tbody>
            {lineas.length ? (
              lineas.map((l, i) => (
                <tr key={i}>
                  <td>{l.curso}</td>
                  <td>{l.asignatura}</td>
                  <td className="t-num">
                    {fmtN(l.horas)}
                    {l.tipo !== 'SR' ? ` ${l.tipo}` : ''}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} className="m-doc__none">
                  Sin horas lectivas asignadas.
                </td>
              </tr>
            )}
            <tr className="is-total">
              <th colSpan={2} className="t-num">
                Total
              </th>
              <th className="t-num">{fmtN(lineas.reduce((a, l) => a + l.horas, 0))}</th>
            </tr>
          </tbody>
        </table>
      </div>
      <footer className="m-doc__foot">Fecha de entrega: {today()} · Esta es información propuesta y puede sufrir modificaciones.</footer>
    </article>
  );
}

function propuestaRows(s: Staffing, t: Rec, hide: boolean): Cell[][] {
  const lineas = lineasLectivas(t, s.assignments, s.plan, hide);
  return [
    [s.est.nombre],
    ['UTP'],
    [],
    [`Propuesta ${s.anio}`],
    [],
    ['Nombre', str(t.nombre)],
    ['Correo', emailOf(s, t)],
    ['Ciclo', str(t.ciclo)],
    [],
    ['Horas'],
    ['Tipo', 'Total'],
    ...TYPES.map((ty) => [ty, contractByType(t, ty)]),
    ['Total', TYPES.reduce((a, ty) => a + contractByType(t, ty), 0)],
    [],
    ['Horas lectivas'],
    ['Curso', 'Asignatura', 'Horas'],
    ...(lineas.length ? lineas.map((l) => [l.curso, l.asignatura, l.horas]) : [['Sin horas lectivas asignadas.']]),
    ['', 'Total', lineas.reduce((a, l) => a + l.horas, 0)],
    [],
    [textoEntrega(s.est, s.anio)],
    [],
    ['_______________________', '_______________________'],
    ['Docente', s.est.firma1],
    [],
    [`Fecha de entrega: ${today()} · Esta es información propuesta y puede sufrir modificaciones.`],
  ];
}
