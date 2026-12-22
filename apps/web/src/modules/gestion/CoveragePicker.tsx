/** Elige quién cubre cada bloque usando `coverage.candidates` (cálculo en el servidor). */
import { useEffect, useState } from 'react';
import { formatDate } from '../../lib/dates';
import { useApp } from '../../ui/context';
import { Empty } from '../../ui/kit';

export interface Assignment {
  date: string;
  block_id: string;
  start: string;
  end: string;
  user_id: string;
}

interface Candidate {
  userId: string;
  name: string;
  role: string;
  coveragesToday: number;
}
interface BlockCandidates {
  blockId: string;
  start: string;
  end: string;
  courseId: string;
  subject: string;
  candidates: Candidate[];
}

export function CoveragePicker({ userId, dates, value, onChange }: { userId: string; dates: string[]; value: Assignment[]; onChange: (a: Assignment[]) => void }) {
  const { call, toast } = useApp();
  const [data, setData] = useState<Record<string, BlockCandidates[]>>({});
  const [loading, setLoading] = useState(true);
  const datesKey = dates.join(',');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all(datesKey.split(',').filter(Boolean).map((date) => call<{ blocks: BlockCandidates[] }>('API_CORE', 'coverage.candidates', { date, userId }).then((r) => [date, r.blocks] as const)))
      .then((pairs) => !cancelled && setData(Object.fromEntries(pairs)))
      .catch(() => !cancelled && toast('No se pudieron calcular las coberturas.', 'error'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [call, toast, userId, datesKey]);

  if (loading) return <p className="muted">Calculando disponibilidad…</p>;
  const entries = Object.entries(data).filter(([, b]) => b.length > 0);
  if (entries.length === 0) return <Empty>No hay bloques de clase que cubrir en esas fechas.</Empty>;

  const pick = (date: string, b: BlockCandidates, uid: string) => {
    const rest = value.filter((a) => !(a.date === date && a.block_id === b.blockId));
    onChange(uid ? [...rest, { date, block_id: b.blockId, start: b.start, end: b.end, user_id: uid }] : rest);
  };

  return (
    <div className="coverage">
      {entries.map(([date, blocks]) => (
        <div key={date}>
          <h4>{formatDate(date, true)}</h4>
          {blocks.map((b) => {
            const current = value.find((a) => a.date === date && a.block_id === b.blockId)?.user_id ?? '';
            return (
              <label key={b.blockId} className="coverage-row">
                <span>
                  {b.start}–{b.end} · {b.subject}
                </span>
                <select value={current} onChange={(e) => pick(date, b, e.target.value)} aria-label={`Cobertura ${b.start}`}>
                  <option value="">Sin asignar</option>
                  {b.candidates.map((c) => (
                    <option key={c.userId} value={c.userId}>
                      {c.name} ({c.role}{c.coveragesToday ? `, ${c.coveragesToday} hoy` : ''})
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>
      ))}
    </div>
  );
}
