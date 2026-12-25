/** Porcentaje y evolución de la asistencia, sobre la planilla de la pestaña «Asistencia» de la ficha del estudiante. */
import { useMemo } from 'react';
import type { Rec } from '../../../../lib/sync';
import { DetalleEstudiante } from './Panel';
import { useDatos } from './comun';

export default function PestanaEstudiante({ student }: { student: Rec }) {
  const d = useDatos();
  const registros = useMemo(() => d.asistencia.filter((r) => r.student_id === student.id), [d.asistencia, student.id]);
  return <DetalleEstudiante registros={registros} anio={d.anio} meses={d.meses} cerrado={d.cerrado} />;
}
