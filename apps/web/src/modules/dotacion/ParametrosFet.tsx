/** Parámetros de horario y FET: reglas generales y por docente, exportación `.fet` y lectura del resultado. */
import { FileDown, Pencil, SlidersHorizontal, UserCog, Workflow } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatDateTime } from '../../lib/dates';
import { downloadBytes } from '../../lib/descarga';
import { fmtN, teacherLoad } from '../../lib/dotacion';
import { exportFet, fetGrid, importFet } from '../../lib/fet';
import { DIAS, DIAS_CORTOS, noDisponible, type FetReglas } from '../../lib/horarioDocente';
import { planResultado, reglasDocente, type NuevoBloque, type PlanResultado, type ReglasDocente } from '../../lib/horariosCurso';
import { fmtMin } from '../../lib/mantenimiento';
import type { Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { fileName, horarioCtx, sortedTeachers, teacherOp, useCambiarSesiones } from './cargaParts';
import { TeacherEditor } from './editors';
import { FileButton } from './Importar';
import { MantPage, Note, PanelTitle } from './parts';
import { useStaffing, type Staffing } from './useStaffing';

const EXPORT_KEY = 'mch.mant.fet.exportado';

/** Entero dentro del rango; vacío o inválido → `null`. */
const entero = (v: string, min: number, max: number): number | null => {
  const n = Number(v.trim());
  return v.trim() === '' || !Number.isFinite(n) ? null : Math.min(max, Math.max(min, Math.round(n)));
};

/** `vacio`: valor que toma la regla si se borra el campo (`null` = sin límite). */
function Regla({ label, hint, value, vacio = null, min, max, onSave }: { label: string; hint: string; value: number | null; vacio?: number | null; min: number; max: number; onSave: (n: number | null) => void }) {
  return (
    <label className="m-field m-field--regla" key={`${label}-${value ?? ''}`}>
      <span className="m-field__label">{label}</span>
      <input
        className="m-input"
        type="number"
        min={min}
        max={max}
        defaultValue={value ?? ''}
        onBlur={(e) => {
          const n = entero(e.target.value, min, max) ?? vacio;
          e.target.value = n === null ? '' : String(n);
          if (n !== value) onSave(n);
        }}
      />
      <span className="m-field__hint">{hint}</span>
    </label>
  );
}

export function ParametrosFet() {
  const s = useStaffing();
  const { fet, plan, units } = s;
  const [exportado, setExportado] = useState(() => {
    const [anio, ts] = (sessionStorage.getItem(EXPORT_KEY) ?? '').split('|');
    return Number(anio) === s.anio ? Number(ts) : 0;
  });
  const [avisos, setAvisos] = useState<string[]>([]);
  const [result, setResult] = useState<ReturnType<typeof importFet> | null>(null);
  const [edit, setEdit] = useState<Rec | null>(null);
  const grid = useMemo(() => fetGrid(plan, units), [plan, units]);
  const list = sortedTeachers(s);
  const save = (patch: Partial<FetReglas>) => void s.saveConfigFields((cfg) => ({ fet: { ...fet, ...(cfg?.fet as object | undefined), ...patch } }), 'Regla guardada.');

  const exportar = () => {
    const out = exportFet(horarioCtx(s), `${s.est.nombre} ${s.anio}`);
    downloadBytes(fileName(`Horarios ${s.anio}.fet`), out.xml, 'application/xml');
    const now = Date.now();
    sessionStorage.setItem(EXPORT_KEY, `${s.anio}|${now}`);
    setExportado(now);
    setAvisos(out.avisos);
  };

  return (
    <MantPage
      title="Parámetros de horario y FET"
      lede={
        <>
          Las condiciones que debe cumplir el horario. Se usan para exportar a <strong>FET</strong> (programa libre de horarios) y traer de vuelta el resultado; también las respeta la generación automática.
        </>
      }
      actions={
        <>
          <button className="m-btn m-btn--primary" onClick={exportar} disabled={!units.length}>
            <FileDown size={16} aria-hidden="true" /> Exportar a FET (.fet)
          </button>
          <FileButton label="Importar resultado de FET" accept=".fet,.xml" onText={(text) => setResult(importFet(text, { plan, units }))} />
        </>
      }
    >
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      {avisos.length ? (
        <div className="alert warn" role="status">
          <strong>El archivo se exportó con {avisos.length === 1 ? 'un aviso' : `${avisos.length} avisos`}</strong>
          <ul>
            {avisos.slice(0, 12).map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="m-grid-2">
        <section className="m-panel">
          <PanelTitle icon={<SlidersHorizontal size={18} aria-hidden="true" />}>Reglas generales</PanelTitle>
          <Regla label="Horas libres (ventanas) por semana, máximo por docente" hint="Bloques de 45 min sin clase entre clases. Vacío = sin límite. Los recreos no cuentan. Solo para FET." value={fet.ventanas} min={0} max={40} onSave={(n) => save({ ventanas: n })} />
          <Regla label="Bloques de clase por día, máximo por docente" hint="Vacío = sin límite." value={fet.bloques_dia} min={1} max={16} onSave={(n) => save({ bloques_dia: n })} />
          <Regla label="Repartir una asignatura en días distintos (importancia %)" hint="0 = no exigir; 95 = casi siempre; 100 = obligatorio (puede no tener solución). Solo para FET." value={fet.repartir} vacio={95} min={0} max={100} onSave={(n) => save({ repartir: n ?? 95 })} />
          <Regla label="Cambios de sede por día, máximo por docente (si hay más de 1 sede)" hint="Vacío = sin límite. Solo para FET, y requiere considerar salas y recintos." value={fet.cambios_sede} min={0} max={10} onSave={(n) => save({ cambios_sede: n })} />
          <label className="m-check">
            <input type="checkbox" checked={fet.cursos_sin_ventanas} onChange={(e) => save({ cursos_sin_ventanas: e.target.checked })} /> Los cursos no tienen horas libres entre clases
          </label>
          <label className="m-check">
            <input type="checkbox" checked={fet.salas} onChange={(e) => save({ salas: e.target.checked })} /> Considerar salas y recintos (laboratorio, gimnasio, sala del curso)
          </label>
          <Note>Además, siempre: sin choques de curso ni docente; jornadas y bloques sin clases de cada curso; actividades no lectivas y «no disponible» de cada docente; bloques dobles sin cruzar recreos; bloques fijados se respetan.</Note>
        </section>
        <section className="m-panel">
          <PanelTitle icon={<Workflow size={18} aria-hidden="true" />}>Cómo usar FET</PanelTitle>
          <ol className="m-ol">
            <li>
              Descargue FET desde{' '}
              <a href="https://lalescu.ro/liviu/fet/" target="_blank" rel="noreferrer">
                lalescu.ro/liviu/fet
              </a>{' '}
              (gratuito, Mac, Windows y Linux).
            </li>
            <li>
              Presione <strong>Exportar a FET</strong> y abra el archivo en FET (Archivo → Abrir).
            </li>
            <li>En FET: Horarios → Generar nuevo. Si no encuentra solución, baje la importancia o afloje reglas aquí y exporte de nuevo.</li>
            <li>
              FET guarda el resultado en la carpeta <code>fet-results/timetables/…</code>. Importe aquí el archivo <code>…_data_and_timetable.fet</code>.
            </li>
            <li>Revise choques en Horarios por curso: la utilidad compara con la hora real de cada jornada.</li>
          </ol>
          <p className="m-p">{exportado ? `Última exportación a FET en esta sesión: ${formatDateTime(exportado)}.` : 'Todavía no se ha exportado a FET en esta sesión.'}</p>
          <p className="m-p">
            Grilla para FET: {grid.n} tramos de {grid.tramo} min por día ({fmtMin(grid.ini)} a {fmtMin(grid.fin)}). En FET cada clase de 45 min aparece como {Math.round(45 / grid.tramo)} tramos seguidos.
          </p>
        </section>
      </div>
      <section className="m-panel">
        <PanelTitle icon={<UserCog size={18} aria-hidden="true" />}>Condiciones por docente</PanelTitle>
        <p className="m-p">Deje vacío para usar la regla general. Los horarios «no disponible» se editan en la ficha del docente.</p>
        <div className="m-table-wrap">
          <table className="m-table m-table--fet">
            <thead>
              <tr>
                <th>Docente</th>
                <th>Aula</th>
                <th>Días máx. por semana</th>
                <th>Bloques máx. por día</th>
                <th>Ventanas máx. por semana</th>
                <th>No disponible</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((t) => (
                <FilaDocente key={`${t.id}-${t.rev}`} s={s} t={t} onEdit={() => setEdit(t)} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {edit ? <TeacherEditor anio={s.anio} record={edit} users={s.users} title="Editar docente" onClose={() => setEdit(null)} /> : null}
      {result ? <ResultadoFet s={s} result={result} onClose={() => setResult(null)} /> : null}
    </MantPage>
  );
}

function FilaDocente({ s, t, onEdit }: { s: Staffing; t: Rec; onEdit: () => void }) {
  const r = reglasDocente(t);
  const campo = (k: keyof ReglasDocente, label: string, general: number | null, min: number, max: number) => (
    <input
      className="m-input m-input--num"
      type="number"
      min={min}
      max={max}
      aria-label={`${label} de ${str(t.nombre)}`}
      placeholder={general === null ? '' : String(general)}
      defaultValue={r[k] ?? ''}
      onBlur={(e) => {
        const n = entero(e.target.value, min, max);
        e.target.value = n === null ? '' : String(n);
        if (n !== r[k]) void s.mutate([teacherOp(t, { fet: { ...r, [k]: n } })], 'Condición guardada.');
      }}
    />
  );
  return (
    <tr>
      <td>
        {str(t.nombre)} <span className="m-consol__code">{s.codes.get(t.id)}</span>
      </td>
      <td>{fmtN(teacherLoad(t, s.assignments, s.tbl).aula)}</td>
      <td>{campo('dias_max', 'Días máx. por semana', 5, 1, 5)}</td>
      <td>{campo('bloques_dia', 'Bloques máx. por día', s.fet.bloques_dia, 1, 16)}</td>
      <td>{campo('ventanas', 'Ventanas máx. por semana', s.fet.ventanas, 0, 40)}</td>
      <td>
        {noDisponible(t)
          .map((x) => `${DIAS_CORTOS[x.dia]} ${x.ini}–${x.fin}`)
          .join(', ')}
      </td>
      <td className="t-actions">
        <button className="m-icon-btn" title="Editar docente" aria-label={`Editar a ${str(t.nombre)}`} onClick={onEdit}>
          <Pencil size={15} aria-hidden="true" />
        </button>
      </td>
    </tr>
  );
}

function ResultadoFet({ s, result, onClose }: { s: Staffing; result: { bloques: NuevoBloque[]; errores: string[] }; onClose: () => void }) {
  const { notify } = useNotice();
  const { cambiar, problem } = useCambiarSesiones(s.anio);
  const { refresh, sessions, plan, units } = s;
  // Al abrir se relee el horario: otra persona puede haber fijado bloques después de exportar.
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let vivo = true;
    void refresh().finally(() => vivo && setBusy(false));
    return () => {
      vivo = false;
    };
  }, [refresh]);
  const { quedan, diferencias } = useMemo(() => planResultado(sessions, result.bloques, units), [sessions, result, units]);
  const aplicar = async () => {
    setBusy(true);
    let hecho: PlanResultado | null = null;
    const ok = await cambiar((vigentes) => (hecho = planResultado(vigentes, result.bloques, units)));
    setBusy(false);
    if (!ok) return;
    const { quedan: n, diferencias: d } = hecho ?? { quedan, diferencias };
    await notify(`${n} bloques de FET en los horarios por curso.${d.length ? ` ${d.length === 1 ? 'Una asignación quedó' : `${d.length} asignaciones quedaron`} con diferencias: revise Horarios por curso.` : ''}`);
    onClose();
  };
  return (
    <Modal title="Importar resultado de FET" onClose={onClose} wide>
      <div className="form">
        <p>
          <strong>{result.bloques.length}</strong> bloques leídos. Reemplazan a los bloques no fijados de esas asignaciones; los fijados y el resto del horario no cambian.
        </p>
        {result.errores.length ? (
          <div className="alert warn">
            <strong>{result.errores.length === 1 ? 'Un problema' : `${result.errores.length} problemas`}</strong>
            <ul>
              {result.errores.slice(0, 12).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {diferencias.length ? (
          <div className="alert warn" role="status">
            <strong>{diferencias.length === 1 ? 'Una asignación queda con diferencias' : `${diferencias.length} asignaciones quedan con diferencias`} por bloques fijados u horas cambiadas después de exportar</strong>
            <ul className="m-fet-dif">
              {diferencias.map((d) => (
                <li key={d.unit.key}>
                  {d.unit.etiqueta} ({d.unit.cursos.map((id) => plan.cursos.find((c) => c.id === id)?.nombre ?? id).join(', ')}): no se {d.omitidos.length === 1 ? 'aplica' : 'aplican'}{' '}
                  {d.omitidos.map((b) => `${DIAS[b.dia]}, bloque ${b.p + 1} (${b.len} h)`).join('; ')}.{d.faltan ? ` Quedan ${fmtN(d.faltan)} h por ubicar.` : ''}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {problem ? (
          <div className="alert error" role="alert">
            {problem}
          </div>
        ) : null}
        <div className="row end">
          <button className="ghost" onClick={onClose} disabled={busy}>
            {problem ? 'Cerrar' : 'Cancelar'}
          </button>
          <button onClick={() => void aplicar()} disabled={busy || !quedan}>
            {problem ? 'Reintentar' : `Aplicar ${quedan} bloques`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Aviso breve de éxito con el sistema de avisos de la aplicación. */
function useNotice() {
  const { run } = useApp();
  return { notify: (text: string) => run(async () => true, text) };
}
