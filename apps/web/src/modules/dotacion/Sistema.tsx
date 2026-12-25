/**
 * Año, respaldo y plataforma (Mantenimiento): base de la plataforma, año de trabajo, respaldo en archivo, empezar
 * de cero, tabla 65/35 y datos del establecimiento; al final, el estado de los servicios y el cierre del año escolar.
 */
import { ArrowLeftRight, Calendar, Cloud, CloudDownload, Copy, Download, Link2, Percent, Save, Server, Settings, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Service } from '../../lib/api';
import { chunks } from '../../lib/csv';
import { exportTables, parseTabla, readImport, tablaText, type ImportPlan } from '../../lib/cargas';
import { formatDateTime } from '../../lib/dates';
import { DEFAULT_6535, fmtN } from '../../lib/dotacion';
import type { Establecimiento } from '../../lib/horarioDocente';
import { DEFAULT_PIE_REGLAS, planConfig, type PieReglas } from '../../lib/mantenimiento';
import { newId, type MutateOp, type Rec } from '../../lib/sync';
import { downloadBytes } from '../../lib/descarga';
import { str, useApp } from '../../ui/context';
import { Badge, Modal, TextInput } from '../../ui/kit';
import { fileName } from './cargaParts';
import { ImportDialog } from './Importar';
import { MantPage, Note, numOrNull, PanelTitle } from './parts';
import { LinkUsers } from './Resumen';
import { useStaffing, type Staffing } from './useStaffing';
import './mantenimiento.css';

const BACKUP_TABLES = ['staffing_config', 'staffing_teachers', 'staffing_assignments', 'staffing_sessions'] as const;

export function Sistema() {
  const s = useStaffing();
  const { user, info } = useApp();
  const [linking, setLinking] = useState(false);
  const [lastSync, setLastSync] = useState(() => Date.now());
  const [restore, setRestore] = useState<ImportPlan | null>(null);
  const [copying, setCopying] = useState(false);
  const [wiping, setWiping] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const yearOptions = [...new Set([...s.years, s.anio, Math.max(info.activeYear, s.anio, ...s.years) + 1])].sort((a, b) => a - b);
  const [yearPick, setYearPick] = useState(String(s.anio));
  useEffect(() => setYearPick(String(s.anio)), [s.anio]);

  const traer = async () => {
    await s.refresh();
    setLastSync(Date.now());
  };
  const backup = () => {
    const json = exportTables({ staffing_config: s.cfg ? [s.cfg] : [], staffing_teachers: s.teachers, staffing_assignments: s.assignments, staffing_sessions: s.sessions.map((x) => ({ id: x.id, rev: x.rev, anio: s.anio, unidad: x.unidad, dia: x.dia, p: x.p, len: x.len, fijo: x.fijo })) });
    downloadBytes(fileName(`Respaldo Mantenimiento ${s.anio} ${new Date().toISOString().slice(0, 10)}.json`), json, 'application/json');
  };

  return (
    <MantPage
      title="Año, respaldo y plataforma"
      lede={`Año de trabajo ${s.anio}. Con su sesión de la plataforma los datos se guardan en la base de la plataforma (solo usuarios autorizados por UTP); además puede descargar respaldos.`}
    >
      <div className="m-grid-2">
        <section className="m-panel">
          <PanelTitle icon={<Cloud size={18} aria-hidden="true" />}>Base de la plataforma</PanelTitle>
          <p className="m-p">
            Conectado como <strong>{user.email}</strong>. Almacenamiento: <strong>base de Dotación de la plataforma (DB_CORE)</strong> · cada cambio se guarda al momento.
          </p>
          <div className="m-actions m-actions--left">
            <button className="m-btn" onClick={() => void traer()}>
              <CloudDownload size={16} aria-hidden="true" /> Traer {s.anio} de la plataforma
            </button>
          </div>
          <div className="m-subbox">
            <h3 className="m-h3">
              <Settings size={16} aria-hidden="true" /> Configurar la plataforma desde esta base
            </h3>
            <p className="m-p">Vincula cada docente de la dotación con su cuenta de la plataforma, para que su horario y su entrega de carga queden asociados a la persona.</p>
            <div className="m-actions m-actions--left">
              <button className="m-btn" onClick={() => setLinking(true)}>
                <Link2 size={16} aria-hidden="true" /> Vincular IDs con la plataforma
              </button>
            </div>
          </div>
          <p className="m-muted">Última sincronización: {formatDateTime(lastSync)}</p>
        </section>

        <section className="m-panel">
          <PanelTitle icon={<Calendar size={18} aria-hidden="true" />}>Año de trabajo</PanelTitle>
          <div className="m-toolbar">
            <label className="m-field">
              <span className="m-field__label">Año</span>
              <select className="m-input m-input--auto" value={yearPick} onChange={(e) => setYearPick(e.target.value)}>
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                    {y === s.anio ? ' (actual)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <button className="m-btn" onClick={() => s.setYear(Number(yearPick))}>
              <ArrowLeftRight size={16} aria-hidden="true" /> Cambiar de año
            </button>
          </div>
          <p className="m-p">Cada año tiene su propia dotación, horarios y entrega de carga.</p>
          <div className="m-actions m-actions--left">
            <button className="m-btn m-btn--sm" onClick={() => setCopying(true)} disabled={!s.teachers.length && !s.cfg}>
              <Copy size={15} aria-hidden="true" /> Copiar {s.anio} como punto de partida de otro año…
            </button>
          </div>
        </section>
      </div>

      <div className="m-grid-2">
        <section className="m-panel">
          <PanelTitle icon={<Download size={18} aria-hidden="true" />}>Respaldo (archivo)</PanelTitle>
          <p className="m-p">El archivo contiene nombres y correos de funcionarios: guárdelo en una carpeta institucional, no lo comparta ni lo suba al repositorio.</p>
          <div className="m-actions m-actions--left">
            <button className="m-btn m-btn--primary" onClick={backup}>
              <Download size={16} aria-hidden="true" /> Descargar respaldo
            </button>
            <button className="m-btn" onClick={() => fileRef.current?.click()}>
              <Upload size={16} aria-hidden="true" /> Restaurar respaldo
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              hidden
              aria-label="Restaurar respaldo"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) setRestore(readImport(await f.text(), BACKUP_TABLES, 'staffing_teachers'));
              }}
            />
          </div>
          <div className="m-subbox">
            <h3 className="m-h3">
              <Trash2 size={16} aria-hidden="true" /> Empezar de cero
            </h3>
            <p className="m-p">Borra el año {s.anio} de la plataforma (dotación, asignaciones, horarios y configuración).</p>
            <button className="m-btn m-btn--danger m-btn--sm" onClick={() => setWiping(true)}>
              Borrar todo
            </button>
          </div>
        </section>

        <Tabla6535 s={s} />
      </div>

      <SchoolData s={s} />

      {user.role === 'admin' ? <Servicios /> : null}

      {linking ? <LinkUsers onClose={() => setLinking(false)} /> : null}
      {restore ? <ImportDialog title={`Restaurar respaldo de Mantenimiento`} plan={restore} onClose={() => setRestore(null)} /> : null}
      {copying ? <CopyYear s={s} onClose={() => setCopying(false)} /> : null}
      {wiping ? <WipeYear s={s} onClose={() => setWiping(false)} /> : null}
    </MantPage>
  );
}

function Tabla6535({ s }: { s: Staffing }) {
  const current = Object.keys(s.plan.tabla6535).length ? s.plan.tabla6535 : DEFAULT_6535;
  const [txt, setTxt] = useState(() => tablaText(current));
  const key = JSON.stringify(s.plan.tabla6535);
  useEffect(() => setTxt(tablaText(Object.keys(s.plan.tabla6535).length ? s.plan.tabla6535 : DEFAULT_6535)), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const parsed = parseTabla(txt);
  return (
    <section className="m-panel">
      <PanelTitle icon={<Percent size={18} aria-hidden="true" />}>Tabla 65/35 (hoja "6535")</PanelTitle>
      <label className="m-field">
        <span className="m-field__label">Horas de contrato = máximo de horas pedagógicas de aula (una por línea)</span>
        <textarea className="m-input m-textarea m-textarea--prose m-tabla" rows={8} value={txt} onChange={(e) => setTxt(e.target.value)} spellCheck={false} />
      </label>
      {parsed.errors.length ? <p className="m-error">Revise: {parsed.errors.slice(0, 3).join(' · ')}</p> : null}
      <div className="m-actions m-actions--left m-tight">
        <button className="m-btn m-btn--sm" disabled={parsed.errors.length > 0 || !Object.keys(parsed.tabla).length} onClick={() => void s.saveConfig((p) => ({ ...p, tabla6535: parsed.tabla }), 'Tabla 65/35 guardada.')}>
          <Save size={15} aria-hidden="true" /> Guardar tabla
        </button>
        <button className="m-btn m-btn--ghost m-btn--sm" onClick={() => void s.saveConfig((p) => ({ ...p, tabla6535: {} }), 'Se usa la tabla original.')}>
          Volver a la tabla original
        </button>
      </div>
      <Note>Se usa para el máximo de aula de cada docente y, al revés, para las horas de contrato que requiere el PIE.</Note>
    </section>
  );
}

function SchoolData({ s }: { s: Staffing }) {
  const est = s.est;
  const saveEst = (patch: Partial<Establecimiento>) => {
    const next = { ...est, ...patch };
    if (JSON.stringify(next) === JSON.stringify(est)) return;
    void s.saveConfigFields(() => ({ establecimiento: next }), 'Datos guardados.');
  };
  const saveRegla = (k: keyof PieReglas, v: string) => {
    const n = numOrNull(v);
    const value = n === null ? DEFAULT_PIE_REGLAS[k] : n;
    if (value === s.plan.pie_reglas[k]) return;
    void s.saveConfig((p) => ({ ...p, pie_reglas: { ...p.pie_reglas, [k]: value } }), 'Datos guardados.');
  };
  const text = (k: keyof Establecimiento, label: string) => (
    <label className="m-field" key={`${k}-${String(est[k])}`}>
      <span className="m-field__label">{label}</span>
      <input className="m-input" defaultValue={String(est[k])} onBlur={(e) => saveEst({ [k]: e.target.value.trim() })} />
    </label>
  );
  const number = (k: 'recreo_min' | 'prep_pct', label: string) => (
    <label className="m-field" key={`${k}-${est[k]}`}>
      <span className="m-field__label">{label}</span>
      <input
        className="m-input"
        inputMode="decimal"
        defaultValue={est[k].toLocaleString('es-CL', { maximumFractionDigits: 3 })}
        onBlur={(e) => {
          const n = numOrNull(e.target.value);
          if (n !== null && n >= 0 && n <= (k === 'prep_pct' ? 100 : 15)) saveEst({ [k]: n });
        }}
      />
    </label>
  );
  const reglas: [keyof PieReglas, string][] = [
    ['base_jec', 'Base con JEC'],
    ['base_sin_jec', 'Base sin JEC'],
    ['por_neep', 'Horas por NEEP'],
    ['neet_jec', 'Prof. PIE NEET con JEC'],
    ['neet_sin_jec', 'Prof. PIE NEET sin JEC'],
  ];
  return (
    <section className="m-panel">
      <PanelTitle icon={<Settings size={18} aria-hidden="true" />}>Datos del establecimiento y cálculos</PanelTitle>
      <div className="m-grid-2 m-grid-2--form">
        {text('nombre', 'Establecimiento')}
        {text('rbd', 'RBD')}
        {text('comuna', 'Comuna')}
        <label className="m-field">
          <span className="m-field__label">Base para no lectivas (horario del docente)</span>
          <select className="m-input" value={est.base_no_lectivas} onChange={(e) => saveEst({ base_no_lectivas: e.target.value === 'total' ? 'total' : 'sr' })}>
            <option value="sr">Horas de contrato SR (como la planilla actual)</option>
            <option value="total">Total del contrato (SR + SEP + PIE)</option>
          </select>
        </label>
        {number('recreo_min', 'Minutos de recreo por hora de clase')}
        {number('prep_pct', '% de las no lectivas para preparación')}
        {text('firma1', 'Firma 1 (entrega de carga)')}
        {text('firma2', 'Firma 2 (entrega de carga)')}
      </div>
      <label className="m-field" key={`texto-${est.texto_entrega}`}>
        <span className="m-field__label">Texto de la entrega de carga ({'{anio}'} se reemplaza por el año)</span>
        <textarea className="m-input m-textarea m-textarea--prose" rows={3} defaultValue={est.texto_entrega} onBlur={(e) => saveEst({ texto_entrega: e.target.value.trim() })} />
      </label>
      <h3 className="m-h3 m-h3--pie">PIE (decreto 170)</h3>
      <div className="m-pie-reglas">
        {reglas.map(([k, label]) => (
          <label className="m-field" key={`${k}-${s.plan.pie_reglas[k]}`}>
            <span className="m-field__label">{label}</span>
            <input className="m-input" inputMode="decimal" defaultValue={fmtN(s.plan.pie_reglas[k])} onBlur={(e) => saveRegla(k, e.target.value)} />
          </label>
        ))}
      </div>
      <Note>
        Horario del docente: clases = horas pedagógicas × 45 min; recreo = horas × {est.recreo_min.toLocaleString('es-CL', { maximumFractionDigits: 3 })} min; el resto de la base se divide en preparación ({fmtN(est.prep_pct)} %) y colaboración.
      </Note>
    </section>
  );
}

/** Copia la dotación del año a otro (docentes, asignaciones, configuración y horarios), con ids nuevos. */
function CopyYear({ s, onClose }: { s: Staffing; onClose: () => void }) {
  const options = [s.anio + 1, s.anio + 2, s.anio - 1].filter((y) => !s.years.includes(y));
  const [target, setTarget] = useState(String(options[0] ?? s.anio + 1));
  const [busy, setBusy] = useState(false);
  const go = async () => {
    const y = Number(target);
    if (s.years.includes(y) && !window.confirm(`El año ${y} ya tiene datos. Se agregarán los de ${s.anio}. ¿Continuar?`)) return;
    setBusy(true);
    const strip = (r: Rec) => {
      const { id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...rest } = r;
      return rest;
    };
    const tMap = new Map(s.teachers.map((t) => [t.id, newId('stt_')]));
    const aMap = new Map(s.assignments.map((a) => [a.id, newId('sta_')]));
    const cfg = planConfig(s.cfg, s.anio);
    const ops: MutateOp[][] = [];
    ops.push([{ table: 'staffing_config', op: 'upsert', id: `stc_${y}`, expectedRev: 0, data: { ...(s.cfg ? strip(s.cfg) : {}), ...cfg, anio: y, cursos: cfg.cursos.map((c) => ({ ...c, jefe: c.jefe ? (tMap.get(c.jefe) ?? '') : '' })), pie: { ...cfg.pie, coord: { ...cfg.pie.coord, docente: cfg.pie.coord.docente ? (tMap.get(cfg.pie.coord.docente) ?? '') : '' } }, actividades: s.actividades.map((a) => ({ ...a, docentes: a.docentes.map((d) => tMap.get(d) ?? '').filter(Boolean) })) } }]);
    ops.push(...chunks<MutateOp>(s.teachers.map((t) => ({ table: 'staffing_teachers', op: 'upsert', id: tMap.get(t.id)!, expectedRev: 0, data: { ...strip(t), anio: y } })), 400));
    ops.push(...chunks<MutateOp>(s.assignments.map((a) => ({ table: 'staffing_assignments', op: 'upsert', id: aMap.get(a.id)!, expectedRev: 0, data: { ...strip(a), anio: y, docente_id: str(a.docente_id) ? (tMap.get(str(a.docente_id)) ?? '') : '' } })), 400));
    const unit = (u: string) => (u.startsWith('A:') ? (aMap.has(u.slice(2)) ? `A:${aMap.get(u.slice(2))}` : '') : u);
    ops.push(...chunks<MutateOp>(s.sessions.filter((x) => unit(x.unidad)).map((x) => ({ table: 'staffing_sessions', op: 'upsert', id: newId('sts_'), expectedRev: 0, data: { anio: y, unidad: unit(x.unidad), dia: x.dia, p: x.p, len: x.len, fijo: x.fijo } })), 400));
    for (const [i, lot] of ops.entries()) {
      if (!(await s.mutate(lot, i === ops.length - 1 ? `Año ${y} creado a partir de ${s.anio}.` : undefined))) {
        setBusy(false);
        return;
      }
    }
    s.setYear(y);
    onClose();
  };
  return (
    <Modal title={`Copiar ${s.anio} como punto de partida`} onClose={onClose}>
      <div className="form">
        <p>Se copian la configuración (cursos, sedes, bloques, PIE y tabla 65/35), los docentes, las asignaciones, las actividades no lectivas y los horarios por curso. El año {s.anio} no cambia.</p>
        <label className="m-field">
          <span className="m-field__label">Año nuevo</span>
          <input className="m-input m-input--num" type="number" min={2020} max={2100} value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={() => void go()} disabled={busy || !/^20\d{2}$/.test(target) || Number(target) === s.anio}>
            Copiar
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Borra (con marca de eliminación) todo lo del año planificado. */
function WipeYear({ s, onClose }: { s: Staffing; onClose: () => void }) {
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const expected = `BORRAR ${s.anio}`;
  const go = async () => {
    setBusy(true);
    const del = (table: string, rows: { id: string; rev: number }[]): MutateOp[] => rows.map((r) => ({ table, op: 'delete', id: r.id, expectedRev: r.rev }));
    const lots = [
      ...chunks(del('staffing_sessions', s.sessions), 400),
      ...chunks(del('staffing_assignments', s.assignments), 400),
      ...chunks(del('staffing_teachers', s.teachers), 400),
      ...(s.cfg ? [del('staffing_config', [s.cfg])] : []),
    ];
    for (const [i, lot] of lots.entries()) {
      if (!(await s.mutate(lot, i === lots.length - 1 ? `Año ${s.anio} borrado.` : undefined))) break;
    }
    setBusy(false);
    onClose();
  };
  return (
    <Modal title={`Borrar el año ${s.anio}`} onClose={onClose}>
      <div className="form">
        <p>
          Se borran la dotación, las asignaciones, los horarios por curso y la configuración de {s.anio} ({s.teachers.length} docentes, {s.assignments.length} asignaciones, {s.sessions.length} bloques). Descargue antes un respaldo. Escriba «{expected}» para confirmar.
        </p>
        <TextInput label="Confirmación" value={confirm} onChange={setConfirm} />
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="danger" disabled={busy || confirm !== expected} onClick={() => void go()}>
            Borrar todo
          </button>
        </div>
      </div>
    </Modal>
  );
}

const SERVICES: Service[] = ['API_CORE', 'API_LIBRO', 'API_MATERIAL'];

/** Estado de los servicios, cuota de Drive, respaldos en Drive y cierre del año escolar (solo administración). */
function Servicios() {
  const { call, run, info } = useApp();
  const [diag, setDiag] = useState<Record<string, Record<string, unknown> | string>>({});
  const [quota, setQuota] = useState<Record<string, unknown> | null>(null);
  const [closing, setClosing] = useState(false);
  const check = async () => {
    const out: Record<string, Record<string, unknown> | string> = {};
    await Promise.all(
      SERVICES.map(async (sv) => {
        try {
          out[sv] = await call<Record<string, unknown>>(sv, 'admin.diagnostico');
        } catch (err) {
          out[sv] = (err as Error).message;
        }
      }),
    );
    setDiag(out);
    setQuota((await run(() => call<Record<string, unknown>>('API_CORE', 'files.quota'))) ?? null);
  };
  useEffect(() => {
    void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const backup = (sv: Service) => run(() => call(sv, 'admin.backup'), `Respaldo de ${sv} creado en Drive.`);
  const pct = quota && typeof quota.ratio === 'number' ? Math.round((quota.ratio as number) * 100) : null;
  return (
    <section className="m-panel">
      <PanelTitle
        icon={<Server size={18} aria-hidden="true" />}
        actions={
          <button className="m-btn m-btn--sm" onClick={() => void check()}>
            Revisar de nuevo
          </button>
        }
      >
        Plataforma: servicios, Drive y cierre del año escolar
      </PanelTitle>
      <div className="m-grid-3">
        {SERVICES.map((sv) => {
          const d = diag[sv];
          return (
            <div key={sv} className="m-subbox m-subbox--flat">
              <div className="m-subbox__head">
                <strong>{sv}</strong>
                <button className="m-btn m-btn--sm" onClick={() => void backup(sv)}>
                  Respaldar ahora
                </button>
              </div>
              {d === undefined ? (
                <p className="m-muted">Consultando…</p>
              ) : typeof d === 'string' ? (
                <div className="alert error">{d}</div>
              ) : (
                <ul className="plain">
                  <li>
                    Versión {str(d.version)} · año {str(d.activeYear)}
                  </li>
                  {Object.entries((d.books as Record<string, boolean>) ?? {}).map(([k, v]) => (
                    <li key={k}>
                      {k}: <Badge tone={v ? 'ok' : 'danger'}>{v ? 'configurado' : 'falta'}</Badge>
                    </li>
                  ))}
                  <li>
                    Bitácora: <Badge tone={d.audit ? 'ok' : 'warn'}>{d.audit ? 'activa' : 'sin configurar'}</Badge>
                  </li>
                </ul>
              )}
            </div>
          );
        })}
      </div>
      <h3 className="m-h3">Almacenamiento en Drive</h3>
      {quota ? (
        <>
          <div className="meter" role="meter" aria-valuenow={pct ?? 0} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${pct ?? 0}%` }} className={`level-${str(quota.level)}`} />
          </div>
          <p className="m-p">
            {pct}% usado · <Badge tone={quota.level === 'ok' ? 'ok' : quota.level === 'warn' ? 'warn' : 'danger'}>{str(quota.level)}</Badge> (alerta al 80 %, subidas bloqueadas al 95 %)
          </p>
        </>
      ) : (
        <p className="m-muted">Sin datos de cuota.</p>
      )}
      <h3 className="m-h3">Cierre de año escolar</h3>
      <p className="m-p">
        Congela el año {info.activeYear} (solo consulta), respalda todo en Drive y abre el año {info.activeYear + 1}. Se ejecuta en API_CORE y luego en API_LIBRO.
      </p>
      <button className="m-btn m-btn--danger m-btn--sm" onClick={() => setClosing(true)}>
        Cerrar año {info.activeYear}
      </button>
      {closing ? <CloseYear year={info.activeYear} onClose={() => setClosing(false)} /> : null}
    </section>
  );
}

function CloseYear({ year, onClose }: { year: number; onClose: () => void }) {
  const { call, run } = useApp();
  const [confirm, setConfirm] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const expected = `CERRAR ${year}`;
  const go = async () => {
    for (const sv of SERVICES) {
      setLog((l) => [...l, `${sv}: cerrando…`]);
      const ok = await run(() => call(sv, 'admin.closeYear', { year, confirm }));
      setLog((l) => [...l, ok ? `${sv}: listo` : `${sv}: falló (revise y reintente)`]);
      if (!ok) return;
    }
    setLog((l) => [...l, 'Cierre completo. Copie DB_AUDIT del nuevo año a API_LIBRO y API_MATERIAL y recargue la página.']);
  };
  return (
    <Modal title={`Cerrar año ${year}`} onClose={onClose}>
      <div className="form">
        <p>Esta acción no se puede deshacer desde la plataforma. Escriba «{expected}» para confirmar.</p>
        <TextInput label="Confirmación" value={confirm} onChange={setConfirm} />
        <button className="danger" disabled={confirm !== expected} onClick={() => void go()}>
          Cerrar año
        </button>
        {log.length ? (
          <ul className="plain">
            {log.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </Modal>
  );
}
