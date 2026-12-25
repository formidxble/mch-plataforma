import type { Rec } from '../../../../lib/sync';
import { PlanesDe } from './Planes';

/** Planes en la ficha del estudiante (pestaña «Apoyos»). */
export default function PlanesEstudiante({ studentId, courseId, plans }: { studentId: string; courseId: string; plans: Rec[] }) {
  return <PlanesDe titular={{ scope: 'student', id: studentId, courseId }} plans={plans} />;
}
