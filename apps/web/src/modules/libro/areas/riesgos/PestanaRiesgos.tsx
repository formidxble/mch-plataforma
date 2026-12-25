/** Pestaña «Riesgos» de la ficha del curso. */
import { fichaRiesgos } from '../../../../lib/libroRiesgos';
import { filasCurso, filasDe } from '../../../../lib/libroTraspaso';
import type { Rec } from '../../../../lib/sync';
import { useApp } from '../../../../ui/context';
import { Status } from '../../ui';
import { useDetalle, useFichas } from '../traspaso/datos';
import { RiesgosCurso } from './Curso';

export default function PestanaRiesgos({ course, students }: { course: Rec; students: Rec[] }) {
  const { info } = useApp();
  const t = useFichas(info.activeYear);
  const det = useDetalle(info.activeYear);
  return (
    <div className="tra-lista">
      <Status loading={false} error={t.error ?? det.error} onRetry={() => void t.refresh()} />
      <RiesgosCurso t={t} det={det} course={course} students={students} filas={filasCurso(filasDe(t.rows, fichaRiesgos(t.year)), course.id)} />
    </div>
  );
}
