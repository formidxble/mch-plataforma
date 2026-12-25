/**
 * Administración / Planificación (carga diferida, solo perfiles autorizados — AGENTS.md §2.4):
 * usuarios y permisos y bitácora. Importar planillas y Año, respaldo y plataforma viven en `modules/dotacion`.
 */
import { useEffect, useState } from 'react';
import { ALL_PERMS, ROLES } from '../../../../../backends/shared/rbac';
import { declaredHours, fmtHours, parseHours } from '../../lib/gestionDiaria';
import { formatDateTime } from '../../lib/dates';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Check, Modal, Page, Select, Status, Table, TextInput } from '../../ui/kit';
// Importar planillas y Año, respaldo y plataforma son pantallas de Mantenimiento (estética de la plataforma anterior).
import { Importar } from '../dotacion/Importar';
import { Sistema } from '../dotacion/Sistema';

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
