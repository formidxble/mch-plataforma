/**
 * Pie del menú de Actividades, como en la plataforma publicada: estado «Sincronizado / Sincronizando…» según las
 * solicitudes en curso del `SyncClient` y, para gestión, el botón «Acciones pendientes» con su número y el panel
 * (reemplazos sin cubrir de los próximos días hábiles, solicitudes por responder y la revisión de datos).
 */
import { AlertTriangle } from 'lucide-react';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { type CoverageData, daySummary, affectedBlocks } from '../../lib/cobertura';
import { isClosedDate } from '../../lib/anios';
import { todayIso } from '../../lib/dates';
import { nextWorkdays, pendingActions, type PendingItem, shortName } from '../../lib/revisionDatos';
import { useSelectedDay } from '../../lib/vista';
import { useBooks } from '../../ui/books';
import { str, useApp, useTables } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { REVIEW_GROUP_KEY, useFindings } from './RevisionDatos';
import './tramites.css';

const PEND_DAYS = 10;
const TABLES = ['schedule_blocks', 'absences', 'class_suspensions', 'weekly_matrix', 'leave_requests'];
const KIND_LABEL: Record<string, string> = { administrativo: 'Día administrativo', admin_medio: '½ día administrativo', permiso: 'Permiso', capacitacion: 'Capacitación', otro: 'Otro permiso', salida_campeonato: 'Salida pedagógica' };

function useSyncing(): boolean {
  const { sync } = useApp();
  useSyncExternalStore(
    (cb) => sync.subscribeActivity(cb),
    () => sync.getActivityVersion(),
  );
  return sync.pendingRequests() > 0;
}

/** Acciones pendientes para gestión (se calculan con los datos ya sincronizados). */
function usePendingActions(enabled: boolean): PendingItem[] {
  const { user } = useApp();
  const review = useFindings(enabled);
  const core = useTables(['users', 'courses'], { enabled });
  const days = nextWorkdays(todayIso(), PEND_DAYS);
  const daysKey = days.join(',');
  const g = useBooks(TABLES, days, { enabled });
  const { on, active } = g;
  return useMemo(() => {
    if (!enabled) return [];
    const users = core.data.users ?? [];
    const byId = new Map(users.map((u) => [u.id, u]));
    const dataOf = (day: string): CoverageData => ({
      users,
      blocks: on(day).schedule_blocks ?? [],
      courses: core.data.courses ?? [],
      absences: g.data.absences ?? [],
      suspensions: g.data.class_suspensions ?? [],
      matrix: on(day).weekly_matrix ?? [],
      bookings: [],
    });
    // En un año cerrado ya no se asignan reemplazos: esos días no son una acción pendiente.
    const open = daysKey.split(',').filter((d) => !isClosedDate(d, active));
    const uncovered = open.map((date) => {
      const data = dataOf(date);
      const s = daySummary(data, date);
      const names = s.needing.filter((a) => affectedBlocks(data, a, date).some((x) => !x.cover)).map((a) => shortName(byId.get(str(a.user_id))) || str(a.name));
      return { date, missing: s.affected - s.covered, names };
    });
    const requests = (g.data.leave_requests ?? [])
      .filter((r) => r.status === 'pendiente' && r.user_id !== user.id)
      .sort((a, b) => str(a.date_from).localeCompare(str(b.date_from)))
      .map((r) => ({ id: r.id, title: `${shortName(byId.get(str(r.user_id)))}: ${KIND_LABEL[str(r.kind)] ?? str(r.kind)}`, detail: `${str(r.date_from)}${r.date_to && r.date_to !== r.date_from ? ` al ${str(r.date_to)}` : ''}` }));
    return pendingActions({ uncovered, requests, findings: review.findings });
  }, [enabled, core.data, g.data, on, active, daysKey, review.findings, user.id]);
}

export function SideStatus({ showPending }: { showPending: boolean }) {
  const syncing = useSyncing();
  const items = usePendingActions(showPending);
  const [open, setOpen] = useState(false);
  const [, setDay] = useSelectedDay();
  const go = (i: PendingItem) => {
    setOpen(false);
    if (i.kind === 'r' && i.date) {
      setDay(i.date);
      navigate('/hoy');
    } else if (i.kind === 's') navigate('/permisos-adm');
    else {
      if (i.reviewGroup) sessionStorage.setItem(REVIEW_GROUP_KEY, i.reviewGroup);
      navigate('/revision-datos');
    }
  };
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <>
      <div className="side-status act-status">
        <span className={`side-sync${syncing ? ' busy' : ''}`} title={syncing ? 'Guardando o trayendo cambios' : 'Datos al día'} role="status">
          <span className="dot" aria-hidden="true" />
          <span className="side-label">{syncing ? 'Sincronizando…' : 'Sincronizado'}</span>
        </span>
        {showPending && items.length ? (
          <button className="side-pend" title="Acciones pendientes" aria-label={`Acciones pendientes: ${items.length}`} onClick={() => setOpen(true)}>
            <AlertTriangle size={12} aria-hidden="true" /> {items.length}
          </button>
        ) : null}
      </div>
      {open ? (
        <Modal title="Acciones pendientes" onClose={() => setOpen(false)}>
          <div className="pend-list">
            {groups.map((g) => {
              const list = items.filter((i) => i.group === g);
              return (
                <section key={g}>
                  <h3>
                    {g} <span className="cnt">{list.length}</span>
                  </h3>
                  {list.map((i, k) => (
                    <button key={k} className={`pend-i k-${i.kind}`} onClick={() => go(i)}>
                      <b>{i.title}</b>
                      {i.detail ? <small>{i.detail}</small> : null}
                    </button>
                  ))}
                </section>
              );
            })}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
