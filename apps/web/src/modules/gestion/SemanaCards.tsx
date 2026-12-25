/** Tarjetas de la Semana (pantalla y PDF carta): actividades, reuniones fijas agrupadas, talleres y cumpleaños. */
import type { DragEvent, ReactNode } from 'react';
import { itemText, parseDetail, SECTION_CLASS } from '../../lib/detalle';
import type { Birthday } from '../../lib/gestionDiaria';
import { meetingShortTitle, routineShortTitle, sectionOf, shortName, withFixedTime, type Block } from '../../lib/semana';
import type { Rec } from '../../lib/sync';
import { str } from '../../ui/context';

export interface Names {
  space: (id: string) => string;
  course: (id: string) => string;
}

const SHORT_DAY = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const toMin = (v: string) => {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(v.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** Hora visible de la tarjeta: la propia del evento, salvo que ya esté en el título o abra el detalle. */
function visibleTime(e: Rec): string {
  const own = str(e.time).trim();
  if (!own) return '';
  if (str(e.title).replace('.', ':').includes(own.slice(0, 5))) return '';
  const first = parseDetail(e.detail_lines).find((i) => !('sub' in i) && i.hora) as { hora: string } | undefined;
  if (first) {
    const flat = (x: string) => x.replace(/[–a]/g, '-').replace(/\s+/g, '');
    const range = /\d\s*[-–a]\s*\d/.test(own);
    if (range ? flat(first.hora) === flat(own) : toMin(first.hora) === toMin(own)) return '';
  }
  return own.replace('-', '–');
}

export function EventCard({ e, fixed = null, names, dup, tools, onOpen, draggable, onDragStart }: { e: Rec; fixed?: Rec | null; names: Names; dup?: boolean; tools?: ReactNode; onOpen?: () => void; draggable?: boolean; onDragStart?: (ev: DragEvent) => void }) {
  const ev = withFixedTime(e, fixed);
  const items = parseDetail(ev.detail_lines);
  const time = visibleTime(ev);
  const extra = items.length ? '' : [(Array.isArray(ev.courses) ? (ev.courses as string[]) : []).map(names.course).filter(Boolean).join(', '), str(ev.space_id) ? names.space(str(ev.space_id)) : ''].filter(Boolean).join(' · ');
  return (
    <div
      className={`ev grp evs ${SECTION_CLASS[sectionOf(ev)] ?? 'k-est'}${dup ? ' dup' : ''}${onOpen ? ' clic' : ''}`}
      draggable={draggable}
      onDragStart={onDragStart}
      onClick={onOpen}
      onKeyDown={onOpen ? (k) => (k.key === 'Enter' && k.target === k.currentTarget ? onOpen() : undefined) : undefined}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      aria-label={onOpen ? str(ev.title) : undefined}
    >
      <b className="gt">{str(ev.title)}</b>
      {time || extra ? (
        <div className="gl">
          {time ? <b>{time}</b> : null}
          {extra ? <span className="lug">{time ? ` (${extra})` : extra}</span> : null}
        </div>
      ) : null}
      {dup ? <i className="tag amber">¿duplicado?</i> : null}
      {items.length ? (
        <div className="det">
          {items.map((i, n) =>
            'sub' in i ? (
              <div key={n} className="dsub">
                {i.sub}
              </div>
            ) : (
              <div key={n} className="dit">
                {i.hora ? <b>{i.hora}</b> : null} {itemText(i)}
              </div>
            ),
          )}
        </div>
      ) : null}
      {tools}
    </div>
  );
}

/** Líneas de una tarjeta de actividades fijas; con `onLine` cada una se puede tocar para cambiarla. */
function Lines({ items, names, title, onLine }: { items: Rec[]; names: Names; title: (m: Rec) => string; onLine?: (m: Rec) => void }) {
  return (
    <>
      {items.map((m) => {
        const body = (
          <>
            <b>{str(m.start)}</b> {title(m)}
            {str(m.space_id) && names.space(str(m.space_id)) ? <span className="lug"> ({names.space(str(m.space_id))})</span> : null}
          </>
        );
        return onLine ? (
          <button key={m.id} type="button" className="gl fija" title="Cambiar solo este día o desde una fecha" onClick={() => onLine(m)}>
            {body}
          </button>
        ) : (
          <div key={m.id} className="gl">
            {body}
          </div>
        );
      })}
    </>
  );
}

/** Reuniones fijas del mismo tipo en una sola tarjeta. */
export function GroupCard({ b, names, onLine }: { b: Extract<Block, { kind: 'group' }>; names: Names; onLine?: (m: Rec) => void }) {
  return (
    <div className={`ev grp lst ${SECTION_CLASS[b.section] ?? 'k-func'}`}>
      <b className="gt">{b.label}</b>
      <Lines items={b.items} names={names} title={b.meeting === 'GEN' ? (m) => str(m.title) : meetingShortTitle} onLine={onLine} />
    </div>
  );
}

export function RoutineCard({ kind, items, names, onLine }: { kind: 'ref' | 'tal'; items: Rec[]; names: Names; onLine?: (m: Rec) => void }) {
  if (!items.length) return null;
  return (
    <div className={`ev grp lst ${kind === 'ref' ? 'k-ref' : 'k-tal'}`}>
      <b className="gt">{kind === 'ref' ? 'Reforzamiento' : 'Talleres extraescolares'}</b>
      <Lines items={items} names={names} title={routineShortTitle} onLine={onLine} />
    </div>
  );
}

export function BirthdayCard({ list, onPick }: { list: Birthday[]; onPick?: (u: Rec) => void }) {
  if (!list.length) return null;
  return (
    <div className="ev grp k-cum">
      <b className="gt">🎂 ¡Feliz cumpleaños!</b>
      {list.map((b) => {
        const wd = new Date(`${b.date}T12:00:00Z`).getUTCDay() || 7;
        const label = (
          <>
            {wd > 5 ? <b>{`${SHORT_DAY[wd]} ${Number(b.date.slice(8, 10))} `}</b> : null}
            {shortName(b.user)}
          </>
        );
        return onPick ? (
          <button key={`${b.user.id}-${b.date}`} type="button" className="gl cumn" onClick={() => onPick(b.user)}>
            {label}
          </button>
        ) : (
          <div key={`${b.user.id}-${b.date}`} className="gl cumn">
            {label}
          </div>
        );
      })}
    </div>
  );
}

/** Bloque de un día (evento, reuniones agrupadas o talleres). */
export function BlockCard({ b, names, render, onLine }: { b: Block; names: Names; render: (e: Rec, fixed: Rec | null) => ReactNode; onLine?: (m: Rec) => void }) {
  if (b.kind === 'event') return <>{render(b.e, b.fixed)}</>;
  if (b.kind === 'group') return <GroupCard b={b} names={names} onLine={onLine} />;
  return <RoutineCard kind={b.kind} items={b.items} names={names} onLine={onLine} />;
}

export const LEGEND: [string, string][] = [
  ['k-nota', 'Información'],
  ['k-cum', 'Cumpleaños'],
  ['k-est', 'Estudiantes'],
  ['k-func', 'UTP'],
  ['k-pie', 'PIE'],
  ['k-col', 'Colegio'],
  ['k-ext', 'Externa'],
  ['k-ref', 'Reforzamiento'],
  ['k-tal', 'Taller extraescolar'],
];

export function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="legend semleg">
      {items.map(([k, n]) => (
        <span key={k}>
          <i className={`sw ${k}`} />
          {n}
        </span>
      ))}
    </div>
  );
}
