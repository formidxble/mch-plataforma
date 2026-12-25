/** Registro de entrevistas por periodo, perfil y funcionario, con el avance de las metas. */
import { Download, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { formatDate } from '../../../../lib/dates';
import { avanceMeta, conteosPapel, ESTAMENTOS, estamentoLabel, filasRegistro, metasDe, papelPorCurso, PERIODOS, rangoPeriodo, resumenPersonas, type FilaRegistro } from '../../../../lib/libroEntrevistas';
import { buildXlsx } from '../../../../lib/xlsx';
import { str, useApp } from '../../../../ui/context';
import { Badge, Table } from '../../../../ui/kit';
import { PrintDoc } from '../../../gestion/PrintDoc';
import { Barra, EnlaceEstudiante, href, SelectCurso, veTodas, type Datos } from './datos';

const PAGINA = 100;

/** Filas del registro del año y conteo en papel, una sola vez por cambio de datos. */
export function useRegistro(d: Datos, periodo: string) {
  const { info } = useApp();
  const year = info.activeYear;
  const { events, agreements, users, coursesById, results } = d;
  const filas = useMemo(() => filasRegistro(events, agreements, { users, courses: coursesById }, rangoPeriodo(year, periodo)), [events, agreements, users, coursesById, year, periodo]);
  const recs = useMemo(() => papelPorCurso(results, year), [results, year]);
  const papel = useMemo(() => conteosPapel(recs.values()), [recs]);
  return { year, filas, recs, papel };
}

export function Registro({ d }: { d: Datos }) {
  const { user } = useApp();
  const todas = veTodas(user);
  const [periodo, setPeriodo] = useState('anio');
  const [perfil, setPerfil] = useState('');
  const [quien, setQuien] = useState(todas ? '' : user.id);
  const [curso, setCurso] = useState('');
  const [n, setN] = useState(PAGINA);
  const { year, filas, papel } = useRegistro(d, periodo);
  const visibles = filas.filter((f) => (todas || f.userId === user.id) && (!perfil || f.estamento === perfil) && (!curso || f.courseId === curso));
  const lista = visibles.filter((f) => !quien || (quien === 'reservadas' ? !f.userId : f.userId === quien));
  const resumen = resumenPersonas(visibles);
  const metas = metasDe(d.config);
  const conMeta = Object.keys(metas).filter((id) => (todas || id === user.id) && d.users.get(id)?.status === 'active' && (!quien || id === quien));
  const nombrePeriodo = PERIODOS.find((p) => p.value === periodo)!.label;
  const realizadas = lista.filter((f) => f.tipo === 'entrevista').length;
  const quienes = (f: FilaRegistro) => (f.userId ? d.persona(f.userId) || str(f.rec.responsible_name) || 'Funcionario' : 'Reservada');

  // Se imprime la lista completa, no solo la parte que se está mostrando.
  const imprimir = () => {
    flushSync(() => setN(Infinity));
    window.print();
  };
  const exportar = () =>
    downloadBytes(
      `entrevistas-${year}-${periodo}.xlsx`,
      buildXlsx([
        { name: 'Entrevistas', rows: [['Fecha', 'Resultado', 'Estudiante', 'Curso', 'Entrevistador(a)', 'Perfil', 'Motivo'], ...lista.map((f) => [f.date, f.tipo === 'entrevista' ? 'Realizada' : 'No asistió', d.estudiante(f.studentId), d.curso(f.courseId), quienes(f), estamentoLabel(f.estamento), f.reservada ? 'Reservada' : f.motivo])] },
        { name: 'Por funcionario', rows: [['Funcionario', 'Realizadas', 'No asistió', 'Total', 'Estudiantes', 'Última'], ...resumen.map((r) => [r.userId ? d.persona(r.userId) : 'Reservadas (sin autor visible)', r.realizadas, r.noAsistio, r.realizadas + r.noAsistio, r.estudiantes, r.ultima])] },
      ]),
      XLSX_MIME,
    );

  return (
    <>
      <div className="lib-filtros filters">
        <select aria-label="Periodo" value={periodo} onChange={(e) => (setPeriodo(e.target.value), setN(PAGINA))}>
          {PERIODOS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <select aria-label="Perfil" value={perfil} onChange={(e) => setPerfil(e.target.value)}>
          <option value="">Todos los perfiles</option>
          {ESTAMENTOS.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
        {todas ? (
          <select aria-label="Funcionario" value={quien} onChange={(e) => (setQuien(e.target.value), setN(PAGINA))}>
            <option value="">Todos los funcionarios</option>
            {d.staff.map((u) => (
              <option key={u.id} value={u.id}>
                {d.persona(u.id)}
              </option>
            ))}
            <option value="reservadas">Reservadas (sin autor visible)</option>
          </select>
        ) : null}
        <SelectCurso d={d} value={curso} onChange={setCurso} />
        <button className="ghost" onClick={exportar} disabled={!lista.length}>
          <Download size={16} aria-hidden="true" /> Excel
        </button>
        <button className="ghost" onClick={imprimir}>
          <Printer size={16} aria-hidden="true" /> Imprimir
        </button>
      </div>
      <PrintDoc title="Registro de entrevistas" subtitle={`${nombrePeriodo} ${year}${quien && quien !== 'reservadas' ? ` · ${d.persona(quien)}` : ''}${perfil ? ` · ${estamentoLabel(perfil)}` : ''}${curso ? ` · ${d.curso(curso)}` : ''}`} printOnlyHead>
        <div className="stats">
          <div className="stat">
            <strong>{realizadas}</strong>
            <span>Realizadas</span>
          </div>
          <div className="stat">
            <strong>{lista.length - realizadas}</strong>
            <span>No asistió</span>
          </div>
          <div className="stat">
            <strong>{new Set(lista.filter((f) => f.tipo === 'entrevista').map((f) => f.studentId)).size}</strong>
            <span>Estudiantes</span>
          </div>
        </div>
        {conMeta.length ? (
          <section className="lib-card ent-sep-b">
            <h2 className="lib-h2">Metas{/^\d/.test(periodo) ? '' : ` · ${nombrePeriodo.toLowerCase()}`}</h2>
            {/^\d/.test(periodo) ? (
              <p className="muted small">Las metas son por semestre: elija un semestre o el año.</p>
            ) : (
              <Table
                head={['Funcionario', 'Avance', 'Estudiantes con la meta']}
                rows={conMeta.map((id) => {
                  const a = avanceMeta(id, metas[id]!, { periodo, filas, papel, students: d.students, courses: d.courses, users: d.users });
                  return [d.persona(id), a.estudiantes ? <Barra pct={a.pct} /> : <span className="muted small">Sin estudiantes a cargo</span>, `${a.completos} de ${a.estudiantes}`];
                })}
              />
            )}
          </section>
        ) : null}
        {todas && !quien ? (
          <section className="lib-card ent-sep-b">
            <h2 className="lib-h2">Por funcionario</h2>
            <Table
              head={['Funcionario', 'Realizadas', 'No asistió', 'Estudiantes', 'Última']}
              empty="Sin entrevistas en este periodo."
              rows={resumen.map((r) => [
                r.userId ? (
                  <button className="link ent-persona" onClick={() => setQuien(r.userId)}>
                    {d.persona(r.userId) || 'Funcionario'}
                  </button>
                ) : (
                  <span className="muted">Reservadas (sin autor visible)</span>
                ),
                r.realizadas,
                r.noAsistio,
                r.estudiantes,
                formatDate(r.ultima),
              ])}
            />
          </section>
        ) : null}
        <section className="lib-card">
          <h2 className="lib-h2">Detalle ({lista.length})</h2>
          <Table
            head={['Fecha', 'Estudiante', 'Entrevistador(a)', 'Motivo', '']}
            empty="Sin entrevistas en este periodo."
            rows={lista.slice(0, n).map((f) => [
              formatDate(f.date),
              <EnlaceEstudiante d={d} id={f.studentId} />,
              <span>
                {quienes(f)}
                <span className="muted small block">{estamentoLabel(f.estamento)}</span>
              </span>,
              f.reservada ? <span className="muted">Reservada</span> : f.motivo,
              f.tipo === 'no_asistio' ? <Badge tone="danger">No asistió</Badge> : <a href={href('ficha', f.id)}>Ver</a>,
            ])}
          />
          {lista.length > n ? (
            <button className="lib-btn" onClick={() => setN(n + PAGINA)}>
              Mostrar más
            </button>
          ) : null}
        </section>
      </PrintDoc>
    </>
  );
}
