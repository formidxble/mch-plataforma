/** Pestaña «Traspaso» de la ficha del curso. */
import { fichaTraspaso, filasCurso } from '../../../../lib/libroTraspaso';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Status } from '../../ui';
import { useDetalle, useFichas } from './datos';
import { Ficha } from './Ficha';
import './traspaso.css';

export default function PestanaTraspaso({ course, students }: { course: Rec; students: Rec[] }) {
  const { info } = useApp();
  const t = useFichas(info.activeYear);
  const det = useDetalle(info.activeYear);
  return (
    <>
      <Status loading={false} error={t.error ?? det.error} onRetry={() => void t.refresh()} />
      <Ficha t={t} det={det} course={course} ficha={fichaTraspaso(t.year)} filas={filasCurso(t.filas, course.id)} students={students} titulo={`Ficha de traspaso ${str(course.name)} ${t.year}`} />
    </>
  );
}
