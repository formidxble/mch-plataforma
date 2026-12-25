/** Exportación de la nómina y de la asistencia de un mes, en CSV y Excel. */
import { useState } from 'react';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { todayIso } from '../../../../lib/dates';
import { aCsv, exportarAsistencia, exportarNomina } from '../../../../lib/libroCargas';
import { ordenCurso, type Celda } from '../../../../lib/libroPlanillas';
import { can } from '../../../../lib/nav';
import { buildXlsx } from '../../../../lib/xlsx';
import { str, useApp, useTables } from '../../../../ui/context';
import { Select, Status, TextInput } from '../../../../ui/kit';
import { Pagina, useNucleo } from './comun';

export function Exportar() {
  const { user, info } = useApp();
  const n = useNucleo();
  const verAsistencia = can(user, 'libro.view_fichas') || can(user, 'libro.attendance_edit');
  const libro = useTables(['attendance'], { enabled: verAsistencia });
  const [curso, setCurso] = useState('');
  const [retirados, setRetirados] = useState(false);
  const hoy = todayIso();
  const [mes, setMes] = useState(hoy.startsWith(String(info.activeYear)) ? hoy.slice(0, 7) : `${info.activeYear}-03`);
  const cursos = n.courses.slice().sort(ordenCurso);
  const ids = curso ? [curso] : cursos.map((c) => c.id);
  const sufijo = curso ? str(cursos.find((c) => c.id === curso)?.name).replace(/[^\p{L}\d]+/gu, '-') : 'todos-los-cursos';
  const csv = (nombre: string, rows: Celda[][]) => downloadBytes(`${nombre}-${sufijo}.csv`, aCsv(rows), 'text/csv;charset=utf-8');
  const xlsx = (nombre: string, hojas: { name: string; rows: Celda[][] }[]) => downloadBytes(`${nombre}-${sufijo}.xlsx`, buildXlsx(hojas), XLSX_MIME);
  const nomina = () => exportarNomina(n.students, cursos, ids, info.activeYear, retirados);
  const asistencia = () => exportarAsistencia(n.students, cursos, ids, libro.data.attendance ?? [], mes);
  const mesValido = /^\d{4}-\d{2}$/.test(mes) && mes.startsWith(String(info.activeYear));
  const espera = n.loading && !n.students.length;
  return (
    <Pagina titulo="Exportar nómina y asistencia" sub={`Año ${info.activeYear}`} nucleo={n}>
      <p className="alert warn">El formato oficial de carga del SIGE está por confirmar. Estas columnas siguen las que el SIGE usa al descargar: revíselas antes de subir el archivo. Contiene datos personales: guárdelo solo donde corresponde.</p>
      <div className="lib-card res-campos">
        <Select label="Curso" value={curso} onChange={setCurso} options={cursos.map((c) => ({ value: c.id, label: str(c.name) }))} placeholder="Todos los cursos" />
      </div>
      <div className="lib-grid2">
        <section className="lib-card res-form" aria-label="Nómina">
          <h2 className="lib-ch">Nómina</h2>
          <label className="lib-check">
            <input type="checkbox" checked={retirados} onChange={(e) => setRetirados(e.target.checked)} /> Incluir retirados
          </label>
          <div className="lib-rapidos">
            <button className="lib-btn" disabled={espera} onClick={() => csv(`nomina-${info.activeYear}`, nomina())}>
              Descargar CSV
            </button>
            <button className="lib-btn" disabled={espera} onClick={() => xlsx(`nomina-${info.activeYear}`, [{ name: 'Nómina', rows: nomina() }])}>
              Descargar Excel
            </button>
          </div>
        </section>
        {verAsistencia ? (
          <section className="lib-card res-form" aria-label="Asistencia">
            <h2 className="lib-ch">Asistencia del mes</h2>
            <Status loading={libro.loading} error={libro.error} onRetry={() => void libro.refresh()} />
            <TextInput label="Mes" type="month" value={mes} onChange={setMes} hint={`Un mes de ${info.activeYear}. Un día sin marca queda vacío: no se supone presente.`} />
            <div className="lib-rapidos">
              <button className="lib-btn" disabled={espera || libro.loading || !mesValido} onClick={() => csv(`asistencia-${mes}`, asistencia().matriz)}>
                Descargar CSV
              </button>
              <button className="lib-btn" disabled={espera || libro.loading || !mesValido} onClick={() => xlsx(`asistencia-${mes}`, [{ name: 'Asistencia', rows: asistencia().matriz }, { name: 'Inasistencias', rows: asistencia().detalle }])}>
                Descargar Excel
              </button>
            </div>
          </section>
        ) : null}
      </div>
    </Pagina>
  );
}
