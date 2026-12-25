/**
 * Importar planillas (Mantenimiento): DOTACIÓN y horarios por curso con las cargas masivas de la plataforma
 * (`admin.importBatch`, CSV o JSON, idempotentes). No se lee formato de Excel (colores ni negritas): AGENTS.md §2.3.
 */
import { ArrowLeftRight, CalendarDays, Database, FileDown, FileText, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { DOTACION_TABLES, exportTables, IMPORTS, readImport, type ImportPlan } from '../../lib/cargas';
import { chunks } from '../../lib/csv';
import { downloadBytes } from '../../lib/descarga';
import { useApp } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { fileName } from './cargaParts';
import { MantPage, Note, PanelTitle } from './parts';
import { useStaffing } from './useStaffing';
import './mantenimiento.css';

/** Envía los lotes con la carga masiva existente y muestra el avance. `revive`: recupera lo borrado (restaurar un respaldo). */
export function ImportDialog({ title, plan, year, revive, onClose }: { title: string; plan: ImportPlan; year?: number; revive?: boolean; onClose: () => void }) {
  const { call, sync } = useApp();
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const total = plan.parts.reduce((t, p) => t + p.records.length, 0);
  const label = (table: string) => IMPORTS.find((i) => i.table === table)?.label ?? table;
  const go = async () => {
    setBusy(true);
    try {
      for (const p of plan.parts) {
        const def = IMPORTS.find((i) => i.table === p.table);
        if (!def || !p.records.length) continue;
        let applied = 0;
        let unchanged = 0;
        const lots = chunks(p.records, 500);
        for (let i = 0; i < lots.length; i++) {
          setLog((l) => [...l.filter((x) => !x.startsWith('Enviando')), `Enviando ${label(p.table)}: lote ${i + 1} de ${lots.length}…`]);
          const res = await call<{ applied: number; unchanged: number }>(def.service, 'admin.importBatch', { table: p.table, records: lots[i], ...(def.year && year ? { year } : {}), ...(revive ? { revive: true } : {}) });
          applied += res.applied;
          unchanged += res.unchanged;
        }
        setLog((l) => [...l.filter((x) => !x.startsWith('Enviando')), `${label(p.table)}: ${applied} aplicados, ${unchanged} sin cambios.`]);
        void sync.sync([p.table], def.year && year ? { year } : {}).catch(() => {});
      }
      setDone(true);
    } catch (err) {
      setLog((l) => [...l.filter((x) => !x.startsWith('Enviando')), `Se detuvo: ${(err as Error).message}. Los lotes anteriores quedaron guardados; puede reintentar (cargar de nuevo no duplica registros).`]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="form">
        {plan.parts.length ? (
          <ul className="m-list">
            {plan.parts.map((p) => (
              <li key={p.table}>
                <strong>{label(p.table)}</strong>: {p.records.length} registros leídos
              </li>
            ))}
          </ul>
        ) : null}
        {plan.errors.length ? (
          <div className="alert error">
            <strong>{plan.errors.length} problemas</strong>
            <ul>
              {plan.errors.slice(0, 12).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {plan.parts.length ? (
          <details>
            <summary>Vista previa (primeros 3 de {label(plan.parts[0]!.table)})</summary>
            <pre className="preview">{JSON.stringify(plan.parts[0]!.records.slice(0, 3), null, 2)}</pre>
          </details>
        ) : null}
        {log.length ? (
          <ul className="plain">
            {log.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : null}
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            {done ? 'Cerrar' : 'Cancelar'}
          </button>
          {!done ? (
            <button onClick={() => void go()} disabled={busy || plan.errors.length > 0 || total === 0}>
              Importar {total} registros
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

/** Botón que abre un archivo y lo deja listo para revisar antes de importar. */
export function FileButton({ label, accept, primary, onText }: { label: string; accept: string; primary?: boolean; onText: (text: string, name: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={`m-btn ${primary ? 'm-btn--primary' : ''}`} onClick={() => ref.current?.click()}>
        <Upload size={16} aria-hidden="true" /> {label}
      </button>
      <input
        ref={ref}
        type="file"
        accept={accept}
        hidden
        aria-label={label}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onText(await f.text(), f.name);
        }}
      />
    </>
  );
}

const isSpreadsheet = (name: string) => /\.(xlsx?|ods)$/i.test(name);
const SPREADSHEET_ERR = 'La plataforma no lee archivos de Excel: guarde cada hoja como CSV (Archivo → Descargar → CSV) o use el JSON que exporta esta utilidad.';

/** Lee una carga; los libros de Excel se rechazan con una explicación. */
export const planDeArchivo = (text: string, name: string, allowed: readonly string[], fallback: string): ImportPlan => (isSpreadsheet(name) ? { parts: [], errors: [SPREADSHEET_ERR] } : readImport(text, allowed, fallback));

export function Importar() {
  const s = useStaffing();
  const { info } = useApp();
  const [dialog, setDialog] = useState<{ title: string; plan: ImportPlan; year?: number } | null>(null);
  const [dotTable, setDotTable] = useState<(typeof DOTACION_TABLES)[number]>('staffing_teachers');
  const [table, setTable] = useState(IMPORTS[0]!.table);
  const [year, setYear] = useState(String(info.activeYear));
  const def = IMPORTS.find((i) => i.table === table)!;

  const open = (title: string, text: string, name: string, allowed: readonly string[], fallback: string, y?: number) => {
    setDialog({ title, plan: planDeArchivo(text, name, allowed, fallback), ...(y ? { year: y } : {}) });
  };
  const exportDotacion = () => {
    const json = exportTables({ staffing_config: s.cfg ? [s.cfg] : [], staffing_teachers: s.teachers, staffing_assignments: s.assignments });
    downloadBytes(fileName(`DOTACION ${s.anio}.json`), json, 'application/json');
  };

  return (
    <MantPage title="Importar planillas" lede="Cargue las planillas que ya usa el colegio. Todo se revisa antes de guardar y puede volver a cargarse cuando cambien.">
      <div className="m-grid-2">
        <section className="m-panel">
          <PanelTitle icon={<FileText size={18} aria-hidden="true" />}>DOTACIÓN {s.anio}</PanelTitle>
          <p className="m-p">
            Lee la DOTACIÓN completa en tres tablas: <strong>docentes</strong> (nombre, departamento, ciclo, horas de contrato SR/SEP/PIE titular y contrata, horas SEP y otras funciones), <strong>asignaciones</strong> (curso × asignatura → docente y horas, talleres, plan diferenciado y electivos) y la <strong>configuración {s.anio}</strong> (cursos, PIE y tabla 6535).
          </p>
          <ul className="m-ul">
            <li>
              Acepta el <strong>JSON exportado</strong> por esta utilidad (las tres tablas juntas) o un <strong>CSV por tabla</strong> con los campos en la primera fila.
            </li>
            <li>
              Cada fila lleva su id (<code>stt_…</code>, <code>sta_…</code>, <code>stc_{s.anio}</code>): volver a cargar el mismo archivo no duplica registros.
            </li>
            <li>Los docentes que aún no tienen cuenta quedan sin vincular; luego use «Vincular IDs con la plataforma».</li>
            <li>Los electivos se reparten en franjas en Asignación (SR) y los horarios ya armados se conservan.</li>
          </ul>
          <div className="m-actions m-actions--left">
            <FileButton label="Elegir DOTACIÓN (JSON o CSV)" accept=".json,.csv,.txt,.xlsx,.xls" primary onText={(text, name) => open(`Importar DOTACIÓN ${s.anio}`, text, name, DOTACION_TABLES, dotTable)} />
            <button className="m-btn" onClick={exportDotacion}>
              <FileDown size={16} aria-hidden="true" /> Exportar DOTACIÓN {s.anio}
            </button>
          </div>
          <label className="m-field m-field--inline m-small">
            <span className="m-field__label">Si es un CSV, es la tabla de</span>
            <select className="m-input m-input--auto" value={dotTable} onChange={(e) => setDotTable(e.target.value as (typeof DOTACION_TABLES)[number])}>
              <option value="staffing_teachers">docentes</option>
              <option value="staffing_assignments">asignaciones</option>
              <option value="staffing_config">configuración del año</option>
            </select>
          </label>
        </section>
        <section className="m-panel">
          <PanelTitle icon={<CalendarDays size={18} aria-hidden="true" />}>Horarios por curso</PanelTitle>
          <p className="m-p">
            Lee los bloques de los horarios por curso del año planificado: una fila por bloque con la asignación (<code>A:sta_…</code>) o la franja (<code>F:Electivo 1</code>), el día (<code>dia</code>, 0 = lunes), el bloque de la jornada (<code>p</code>, desde 0) y cuántos bloques seguidos ocupa (<code>len</code>).
          </p>
          <ul className="m-ul">
            <li>Cada clase se vincula con la asignación del curso (misma asignatura) y así ocupa al docente.</li>
            <li>«Electivo 1, 2…» se vincula con la franja del mismo nombre.</li>
            <li>Sirve para partir desde el horario del año anterior o para traer lo que armó en otro programa.</li>
          </ul>
          <div className="m-actions m-actions--left">
            <FileButton label="Elegir archivo de horarios" accept=".json,.csv,.txt,.xlsx,.xls" primary onText={(text, name) => open('Importar horarios por curso', text, name, ['staffing_sessions'], 'staffing_sessions')} />
          </div>
        </section>
      </div>

      <section className="m-panel">
        <PanelTitle icon={<ArrowLeftRight size={18} aria-hidden="true" />}>Trabajar con otro programa de horarios</PanelTitle>
        <p className="m-p">Si distribuye los horarios en otro programa, use esta utilidad para preparar los datos y para revisar el resultado:</p>
        <ol className="m-ol">
          <li>
            <strong>FET</strong> (libre): en{' '}
            <button className="m-link" onClick={() => navigate('/mantenimiento/fet')}>
              <strong>Parámetros y FET</strong>
            </button>{' '}
            exporte el archivo <code>.fet</code>, ábralo y genere en FET, e importe ahí mismo el resultado.
          </li>
          <li>
            Otro programa: exporte la lista de clases (curso, asignatura, docente, horas, sala y franja) desde{' '}
            <button className="m-link" onClick={() => navigate('/mantenimiento/entrega')}>
              <strong>Entrega de carga → Excel consolidado</strong>
            </button>{' '}
            (hoja "Detalle por asignación"), arme los horarios y cargue el resultado como horarios por curso.
          </li>
          <li>La utilidad genera los horarios de cada docente, revisa choques y calcula la ocupación de salas.</li>
        </ol>
      </section>

      <section className="m-panel">
        <PanelTitle icon={<Database size={18} aria-hidden="true" />}>Cargas masivas (CSV o JSON)</PanelTitle>
        <p className="m-p">Otras tablas de la plataforma. El archivo se lee en este navegador y solo se envían los registros; primera fila con los nombres de campo e «id» con el prefijo de la tabla.</p>
        <div className="m-toolbar">
          <label className="m-field">
            <span className="m-field__label">Tabla</span>
            <select className="m-input m-input--auto" value={table} onChange={(e) => setTable(e.target.value)}>
              {IMPORTS.map((i) => (
                <option key={i.table} value={i.table}>
                  {i.label} ({i.table})
                </option>
              ))}
            </select>
          </label>
          {def.year ? (
            <label className="m-field">
              <span className="m-field__label">Año</span>
              <input className="m-input m-input--num" type="number" value={year} onChange={(e) => setYear(e.target.value)} />
            </label>
          ) : null}
          <FileButton label="Elegir archivo" accept=".csv,.json,.txt,.xlsx,.xls" onText={(text, name) => open(`Cargar ${def.label}`, text, name, [table], table, def.year ? Number(year) : undefined)} />
        </div>
        <Note>
          Prefijo de id: <code>{def.prefix}</code>. Las listas u objetos se escriben como JSON en la celda. Reimportar el mismo archivo no duplica registros.
        </Note>
      </section>
      {dialog ? <ImportDialog title={dialog.title} plan={dialog.plan} {...(dialog.year ? { year: dialog.year } : {})} onClose={() => setDialog(null)} /> : null}
    </MantPage>
  );
}
