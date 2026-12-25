import { useState } from 'react';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Card, Empty, Select, TextArea, TextInput } from '../../ui/kit';

export * from '../../ui/kit';

const PLAN_TYPES = [
  { value: 'apoyo', label: 'Plan de apoyo individual' },
  { value: 'pie', label: 'Plan PIE (PACI)' },
  { value: 'convivencia', label: 'Plan de acompañamiento convivencia' },
  { value: 'academico', label: 'Plan académico / repitencia' },
];

/** Planes de apoyo del estudiante (`plans`): lista y alta simple. */
export function Plan({ studentId, courseId, plans }: { studentId: string; courseId: string; plans: Rec[] }) {
  const { user, sync, run } = useApp();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ type: 'apoyo', objective: '', strategies: '' });
  const editable = can(user, 'libro.create_events') || can(user, 'libro.edit_fichas');
  const area = user.role === 'pie' ? 'pie' : user.role === 'convivencia' ? 'convivencia' : user.role === 'directivo_utp' ? 'utp' : 'docente';
  const save = async () => {
    const ok = await run(
      () =>
        sync.mutate([
          {
            table: 'plans',
            op: 'upsert',
            id: newId('pln_'),
            expectedRev: 0,
            data: { scope_type: 'student', scope_id: studentId, course_id: courseId, area, status: 'activo', type: f.type, objective: f.objective.trim(), strategies: f.strategies.split('\n').map((s) => s.trim()).filter(Boolean), evaluation: [] },
          },
        ]),
      'Plan guardado.',
    );
    if (ok) {
      setOpen(false);
      setF({ type: 'apoyo', objective: '', strategies: '' });
    }
  };
  return (
    <div>
      {plans.length === 0 ? <Empty>Sin planes registrados.</Empty> : null}
      {plans
        .filter((p) => p.restricted === true)
        .map((p) => (
          <p key={p.id} className="muted small">
            Plan reservado{p.area === 'pie' ? ' · Equipo PIE' : p.area === 'convivencia' ? ' · Convivencia Escolar' : ''}
          </p>
        ))}
      {plans.filter((p) => p.restricted !== true).map((p) => (
        <Card key={p.id} title={PLAN_TYPES.find((t) => t.value === p.type)?.label ?? str(p.type)}>
          <p>{str(p.objective)}</p>
          <ul>
            {(Array.isArray(p.strategies) ? p.strategies : []).map((s, i) => (
              <li key={i}>{str(s)}</li>
            ))}
          </ul>
        </Card>
      ))}
      {editable ? (
        open ? (
          <Card title="Nuevo plan">
            <div className="form">
              <Select label="Tipo" value={f.type} onChange={(v) => setF((x) => ({ ...x, type: v }))} options={PLAN_TYPES} />
              <TextInput label="Objetivo" value={f.objective} onChange={(v) => setF((x) => ({ ...x, objective: v }))} />
              <TextArea label="Estrategias (una por línea)" value={f.strategies} onChange={(v) => setF((x) => ({ ...x, strategies: v }))} />
              <div className="row end">
                <button className="ghost" onClick={() => setOpen(false)}>
                  Cancelar
                </button>
                <button onClick={save} disabled={!f.objective.trim()}>
                  Guardar
                </button>
              </div>
            </div>
          </Card>
        ) : (
          <button onClick={() => setOpen(true)}>Nuevo plan</button>
        )
      ) : null}
    </div>
  );
}
