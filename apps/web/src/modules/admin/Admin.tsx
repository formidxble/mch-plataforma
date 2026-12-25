/**
 * Administración / Planificación (carga diferida, solo perfiles autorizados — AGENTS.md §2.4):
 * usuarios y permisos, cargas masivas, bitácora y sistema (diagnóstico, cuota, respaldos, cierre de año).
 */
import { useEffect, useState } from 'react';
import { ALL_PERMS, ROLES } from '../../../../../backends/shared/rbac';
import { declaredHours, fmtHours, parseHours } from '../../lib/gestionDiaria';
import type { Service } from '../../lib/api';
import { chunks, toRecords } from '../../lib/csv';
import { formatDateTime } from '../../lib/dates';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Card, Check, Empty, Modal, Page, Select, Status, Table, TextInput } from '../../ui/kit';

export default function Admin({ path }: { path: string }) {
  if (path === '/admin/usuarios') return <Usuarios />;
  if (path === '/admin/importar') return <Importar />;
  if (path === '/admin/bitacora') return <Bitacora />;
  return <Sistema />;
}

const ROLE_LABEL: Record<string, string> = { admin: 'Administración', directivo_utp: 'Directivo / UTP', convivencia: 'Convivencia', pie: 'PIE', docente: 'Docente', asistente_enfermeria: 'Enfermería', paradocente: 'Paradocente / Inspectoría' };

function Usuarios() {
  const t = useTables(['users', 'courses']);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  const courses = byId(t.data.courses ?? []);
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const list = (t.data.users ?? []).filter((u) => norm(`${personName(u)} ${str(u.email)} ${str(u.cargo)}`).includes(norm(q))).sort((a, b) => personName(a).localeCompare(personName(b)));
  return (
    <Page title="Usuarios y permisos" actions={<button onClick={() => setEditing('new')}>Nuevo usuario</button>}>
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <input type="search" placeholder="Buscar por nombre, correo o cargo…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar usuario" />
      <Table
        head={['Nombre', 'Correo', 'Perfil', 'Cursos', 'Estado', '']}
        rows={list.map((u) => [
          personName(u),
          str(u.email),
          ROLE_LABEL[str(u.role)] ?? str(u.role),
          (Array.isArray(u.assigned_courses) ? (u.assigned_courses as string[]) : []).map((c) => str(courses.get(c)?.name) || c).join(', ') || '—',
          <Badge tone={u.status === 'active' ? 'ok' : 'neutral'}>{u.status === 'active' ? 'Activo' : 'Inactivo'}</Badge>,
          <button className="ghost small" onClick={() => setEditing(u)}>
            Editar
          </button>,
        ])}
      />
      {editing ? <UserEditor record={editing === 'new' ? null : editing} users={t.data.users ?? []} courses={t.data.courses ?? []} onClose={() => setEditing(null)} /> : null}
    </Page>
  );
}

function UserEditor({ record, users, courses, onClose }: { record: Rec | null; users: Rec[]; courses: Rec[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const arr = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
  const [f, setF] = useState({
    email: str(record?.email),
    nombres: str(record?.nombres),
    apellidos: str(record?.apellidos),
    cargo: str(record?.cargo),
    estamento: str(record?.estamento),
    departamento: str(record?.departamento),
    cumpleanos: str(record?.cumpleanos),
    role: str(record?.role) || 'docente',
    status: str(record?.status) || 'active',
    assigned_courses: arr(record?.assigned_courses),
    perms: arr(record?.perms),
    revoked_perms: arr(record?.revoked_perms),
    replaces_user_id: str(record?.replaces_user_id),
  });
  const h = declaredHours(record ?? undefined);
  const [horas, setHoras] = useState({ contrato: h?.contrato ? fmtHours(h.contrato) : '', lectivas: h?.lectivas ? fmtHours(h.lectivas) : '', no_lectivas: h?.no_lectivas ? fmtHours(h.no_lectivas) : '' });
  const hoursOk = Object.values(horas).every((v) => v.trim() === '' || Number.isFinite(parseHours(v.trim())));
  const birthdayOk = f.cumpleanos.trim() === '' || /^\d{1,2}-\d{1,2}$/.test(f.cumpleanos.trim());
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const toggle = (k: 'assigned_courses' | 'perms' | 'revoked_perms', id: string, on: boolean) => set(k)(on ? [...f[k], id] : f[k].filter((x) => x !== id));
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim());

  const save = async (bumpSession = false) => {
    const data = { ...(record ?? {}), ...f, horas, cumpleanos: f.cumpleanos.trim(), email: f.email.trim().toLowerCase(), ...(bumpSession ? { session_ver: Number(record?.session_ver ?? 0) + 1 } : {}) };
    const ok = await run(() => sync.mutate([{ table: 'users', op: 'upsert', id: record?.id ?? newId('usr_'), expectedRev: record?.rev ?? 0, data }]), bumpSession ? 'Sesiones revocadas.' : 'Usuario guardado.');
    if (ok) onClose();
  };

  return (
    <Modal title={record ? `Editar ${personName(record)}` : 'Nuevo usuario'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <TextInput label="Nombres" value={f.nombres} onChange={set('nombres')} />
          <TextInput label="Apellidos" value={f.apellidos} onChange={set('apellidos')} />
        </div>
        <div className="row wrap">
          <TextInput label="Correo institucional" type="email" value={f.email} onChange={set('email')} error={f.email && !emailOk ? 'Correo inválido' : undefined} />
          <TextInput label="Cargo" value={f.cargo} onChange={set('cargo')} />
        </div>
        <div className="row wrap">
          <Select label="Estamento" value={f.estamento} onChange={set('estamento')} placeholder="—" options={['Docente', 'Asistente', 'Gestión', 'Docente,Gestión'].map((v) => ({ value: v, label: v.replace(',', ' y ') }))} />
          <TextInput label="Departamento" value={f.departamento} onChange={set('departamento')} />
          <TextInput label="Cumpleaños (MM-DD)" value={f.cumpleanos} onChange={set('cumpleanos')} placeholder="03-14" error={birthdayOk ? undefined : 'Use MM-DD'} />
        </div>
        <div className="row wrap">
          <TextInput label="Horas de contrato" value={horas.contrato} onChange={(v) => setHoras((x) => ({ ...x, contrato: v }))} placeholder="44" hint="Semanales; acepta 37,5 o 37:30" />
          <TextInput label="Horas lectivas" value={horas.lectivas} onChange={(v) => setHoras((x) => ({ ...x, lectivas: v }))} placeholder="28:30" />
          <TextInput label="Horas no lectivas" value={horas.no_lectivas} onChange={(v) => setHoras((x) => ({ ...x, no_lectivas: v }))} placeholder="15:30" />
        </div>
        {!hoursOk ? <div className="alert error">Revise las horas: use números como 44, 37,5 o 28:30.</div> : null}
        <div className="row wrap">
          <Select label="Perfil" value={f.role} onChange={set('role')} options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] ?? r }))} />
          <Select label="Estado" value={f.status} onChange={set('status')} options={[{ value: 'active', label: 'Activo' }, { value: 'inactive', label: 'Inactivo' }]} />
          <Select label="Reemplaza a" value={f.replaces_user_id} onChange={set('replaces_user_id')} placeholder="—" options={users.filter((u) => u.id !== record?.id).map((u) => ({ value: u.id, label: personName(u) }))} />
        </div>
        <fieldset className="chips">
          <legend>Cursos asignados (vacío = todo el colegio solo para Administración, UTP, Convivencia y Paradocente)</legend>
          {courses
            .slice()
            .sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0))
            .map((c) => (
              <Check key={c.id} label={str(c.name) || c.id} checked={f.assigned_courses.includes(c.id)} onChange={(v) => toggle('assigned_courses', c.id, v)} />
            ))}
        </fieldset>
        <details>
          <summary>Permisos adicionales y quitados</summary>
          <div className="perm-grid">
            {ALL_PERMS.map((p) => (
              <div key={p} className="perm-row">
                <code>{p}</code>
                <Check label="agregar" checked={f.perms.includes(p)} onChange={(v) => toggle('perms', p, v)} />
                <Check label="quitar" checked={f.revoked_perms.includes(p)} onChange={(v) => toggle('revoked_perms', p, v)} />
              </div>
            ))}
          </div>
        </details>
        <div className="row end">
          {record ? (
            <button className="ghost danger" onClick={() => window.confirm('Cerrará todas las sesiones abiertas de esta persona. ¿Continuar?') && void save(true)}>
              Revocar sesiones
            </button>
          ) : null}
          <button onClick={() => void save()} disabled={!emailOk || !hoursOk || !birthdayOk}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}

const IMPORTS: { table: string; label: string; service: Service; prefix: string; year?: boolean }[] = [
  { table: 'users', label: 'Funcionarios', service: 'API_CORE', prefix: 'usr_' },
  { table: 'students', label: 'Estudiantes (SIGE)', service: 'API_CORE', prefix: 'stu_' },
  { table: 'courses', label: 'Cursos', service: 'API_CORE', prefix: 'crs_' },
  { table: 'spaces', label: 'Espacios', service: 'API_CORE', prefix: 'spc_' },
  { table: 'school_weeks', label: 'Semanas lectivas', service: 'API_CORE', prefix: 'wk_', year: true },
  { table: 'calendar_events', label: 'Calendario', service: 'API_CORE', prefix: 'cal_', year: true },
  { table: 'weekly_matrix', label: 'Actividades permanentes', service: 'API_CORE', prefix: 'mtx_', year: true },
  { table: 'schedule_blocks', label: 'Horarios', service: 'API_CORE', prefix: 'blk_', year: true },
  { table: 'grades', label: 'Notas', service: 'API_LIBRO', prefix: 'grd_', year: true },
  { table: 'attendance', label: 'Asistencia', service: 'API_LIBRO', prefix: 'att_', year: true },
  { table: 'materials', label: 'Banco de material', service: 'API_MATERIAL', prefix: 'mat_' },
  { table: 'unit_plannings', label: 'Planificaciones', service: 'API_MATERIAL', prefix: 'upl_' },
];

function Importar() {
  const { call, info, sync } = useApp();
  const [table, setTable] = useState(IMPORTS[0]!.table);
  const [text, setText] = useState('');
  const [year, setYear] = useState(String(info.activeYear));
  const [progress, setProgress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const def = IMPORTS.find((i) => i.table === table)!;
  const parsed = text.trim() ? toRecords(text, def.prefix) : null;

  const load = async (file: File | undefined) => {
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) {
      setProgress('Exporte la planilla como CSV (Archivo → Descargar → CSV) y cárguela nuevamente.');
      return;
    }
    setText(await file.text());
    setProgress(null);
  };

  const run = async () => {
    if (!parsed || parsed.errors.length || parsed.records.length === 0) return;
    setBusy(true);
    let applied = 0;
    let unchanged = 0;
    try {
      const parts = chunks(parsed.records, 500);
      for (let i = 0; i < parts.length; i++) {
        setProgress(`Enviando lote ${i + 1} de ${parts.length}…`);
        const res = await call<{ applied: number; unchanged: number }>(def.service, 'admin.importBatch', { table, records: parts[i], ...(def.year ? { year: Number(year) } : {}) });
        applied += res.applied;
        unchanged += res.unchanged;
      }
      setProgress(`Listo: ${applied} registros aplicados, ${unchanged} sin cambios.`);
      void sync.sync([table], def.year ? { year: Number(year) } : {}).catch(() => {});
    } catch (err) {
      setProgress(`Se detuvo: ${(err as Error).message}. Los lotes anteriores quedaron aplicados; puede reintentar (la importación es idempotente).`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="Importar planillas" subtitle="El archivo se lee en este navegador; solo se envían los registros.">
      <Card>
        <div className="form">
          <div className="row wrap">
            <Select label="Tabla" value={table} onChange={setTable} options={IMPORTS.map((i) => ({ value: i.table, label: `${i.label} (${i.table})` }))} />
            {def.year ? <TextInput label="Año" type="number" value={year} onChange={setYear} /> : null}
          </div>
          <div className="field">
            <label htmlFor="imp-file">Archivo CSV (separado por coma o punto y coma) o JSON</label>
            <input id="imp-file" type="file" accept=".csv,.json,.txt" onChange={(e) => void load(e.target.files?.[0])} />
          </div>
          <p className="muted small">
            Primera fila con los nombres de campo; «id» obligatorio con prefijo <code>{def.prefix}</code>. Las listas u objetos se escriben como JSON en la celda. Reimportar el mismo archivo no duplica registros.
          </p>
          {parsed ? (
            <>
              <p>
                {parsed.records.length} registros leídos.{' '}
                {parsed.errors.length ? <Badge tone="danger">{parsed.errors.length} problemas</Badge> : <Badge tone="ok">sin problemas</Badge>}
              </p>
              {parsed.errors.length ? (
                <ul className="error-text">
                  {parsed.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              ) : null}
              <details>
                <summary>Vista previa (primeros 3)</summary>
                <pre className="preview">{JSON.stringify(parsed.records.slice(0, 3), null, 2)}</pre>
              </details>
            </>
          ) : null}
          <div className="row end">
            <button className="ghost" onClick={() => (setText(''), setProgress(null))}>
              Limpiar
            </button>
            <button onClick={run} disabled={busy || !parsed || parsed.errors.length > 0 || parsed.records.length === 0}>
              Importar
            </button>
          </div>
          {progress ? <div className="alert info">{progress}</div> : null}
        </div>
      </Card>
    </Page>
  );
}

function Bitacora() {
  const { call, run } = useApp();
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [access, setAccess] = useState<Record<string, unknown>[] | null>(null);
  const [tab, setTab] = useState<'log' | 'access'>('log');
  useEffect(() => {
    void run(() => call<{ rows: Record<string, unknown>[]; total: number }>('API_CORE', 'admin.audit', { offset, limit: 100 })).then((r) => {
      if (r) {
        setRows(r.rows);
        setTotal(r.total);
      }
    });
  }, [call, run, offset]);
  useEffect(() => {
    if (tab === 'access' && access === null) void run(() => call<{ rows: Record<string, unknown>[] }>('API_CORE', 'admin.accessSummary')).then((r) => r && setAccess(r.rows));
  }, [tab, access, call, run]);
  const ts = (v: unknown) => formatDateTime(typeof v === 'number' ? v : Number(v));
  return (
    <Page title="Bitácora" subtitle="Registro inmutable de ingresos, cambios y accesos (sin contenido de los registros)">
      <div className="tabs">
        <button className={tab === 'log' ? 'tab active' : 'tab'} onClick={() => setTab('log')}>
          Movimientos ({total})
        </button>
        <button className={tab === 'access' ? 'tab active' : 'tab'} onClick={() => setTab('access')}>
          Accesos por persona
        </button>
      </div>
      {tab === 'log' ? (
        <>
          <Table head={['Fecha', 'Servicio', 'Correo', 'Acción', 'Tabla', 'Registro', 'Detalle']} rows={rows.map((r) => [ts(r.timestamp), str(r.service), str(r.email), str(r.action), str(r.table), <code>{str(r.record_id)}</code>, str(r.summary)])} />
          <div className="row end">
            <button className="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 100))}>
              Más recientes
            </button>
            <button className="ghost" disabled={offset + 100 >= total} onClick={() => setOffset(offset + 100)}>
              Anteriores
            </button>
          </div>
        </>
      ) : access ? (
        <Table head={['Correo', 'Último ingreso', 'Ingresos', 'Último rechazo', 'Motivo']} rows={access.map((r) => [str(r.email), ts(r.last_login_at), str(r.login_count), ts(r.last_failed_at), str(r.last_failed_reason)])} />
      ) : (
        <p className="muted">Cargando…</p>
      )}
    </Page>
  );
}

const SERVICES: Service[] = ['API_CORE', 'API_LIBRO', 'API_MATERIAL'];

function Sistema() {
  const { call, run, info } = useApp();
  const [diag, setDiag] = useState<Record<string, Record<string, unknown> | string>>({});
  const [quota, setQuota] = useState<Record<string, unknown> | null>(null);
  const [closing, setClosing] = useState(false);
  const check = async () => {
    const out: Record<string, Record<string, unknown> | string> = {};
    await Promise.all(
      SERVICES.map(async (s) => {
        try {
          out[s] = await call<Record<string, unknown>>(s, 'admin.diagnostico');
        } catch (err) {
          out[s] = (err as Error).message;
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
  const backup = (s: Service) => run(() => call(s, 'admin.backup'), `Respaldo de ${s} creado en Drive.`);
  const pct = quota && typeof quota.ratio === 'number' ? Math.round((quota.ratio as number) * 100) : null;
  return (
    <Page title="Año, respaldo y plataforma" actions={<button className="ghost" onClick={() => void check()}>Revisar de nuevo</button>}>
      <div className="grid three">
        {SERVICES.map((s) => {
          const d = diag[s];
          return (
            <Card key={s} title={s} actions={<button className="ghost small" onClick={() => void backup(s)}>Respaldar ahora</button>}>
              {d === undefined ? (
                <p className="muted">Consultando…</p>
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
            </Card>
          );
        })}
      </div>
      <Card title="Almacenamiento en Drive">
        {quota ? (
          <>
            <div className="meter" role="meter" aria-valuenow={pct ?? 0} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${pct ?? 0}%` }} className={`level-${str(quota.level)}`} />
            </div>
            <p>
              {pct}% usado · <Badge tone={quota.level === 'ok' ? 'ok' : quota.level === 'warn' ? 'warn' : 'danger'}>{str(quota.level)}</Badge> (alerta al 80 %, subidas bloqueadas al 95 %)
            </p>
          </>
        ) : (
          <Empty>Sin datos de cuota.</Empty>
        )}
      </Card>
      <Card title="Cierre de año escolar" className="danger-zone">
        <p>Congela el año {info.activeYear} (solo consulta), respalda todo en Drive y abre el año {info.activeYear + 1}. Se ejecuta en API_CORE y luego en API_LIBRO.</p>
        <button className="danger" onClick={() => setClosing(true)}>
          Cerrar año {info.activeYear}
        </button>
      </Card>
      {closing ? <CloseYear year={info.activeYear} onClose={() => setClosing(false)} /> : null}
    </Page>
  );
}

function CloseYear({ year, onClose }: { year: number; onClose: () => void }) {
  const { call, run } = useApp();
  const [confirm, setConfirm] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const expected = `CERRAR ${year}`;
  const go = async () => {
    for (const s of ['API_CORE', 'API_LIBRO', 'API_MATERIAL'] as Service[]) {
      setLog((l) => [...l, `${s}: cerrando…`]);
      const ok = await run(() => call(s, 'admin.closeYear', { year, confirm }));
      setLog((l) => [...l, ok ? `${s}: listo` : `${s}: falló (revise y reintente)`]);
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
