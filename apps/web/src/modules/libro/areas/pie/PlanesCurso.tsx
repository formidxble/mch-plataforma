import type { Rec } from '../../../../lib/sync';
import { useTables } from '../../../../ui/context';
import { Status } from '../../../../ui/kit';
import { PlanesDe } from './Planes';

/** Pestaña «Planes» de la ficha de curso: planes del curso completo. */
export default function PlanesCurso({ course }: { course: Rec; students: Rec[] }) {
  const t = useTables(['plans']);
  return (
    <section className="lib-card">
      <h2 className="lib-h2">Planes del curso</h2>
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <PlanesDe titular={{ scope: 'course', id: course.id, courseId: course.id }} plans={(t.data.plans ?? []).filter((p) => p.scope_type === 'course' && p.scope_id === course.id)} />
    </section>
  );
}
