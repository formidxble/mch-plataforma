/** Datos del año planificado para las pantallas de Mantenimiento (dotación, cursos, PIE, asignación). */
import { useCallback, useMemo, useRef, useState } from 'react';
import { scheduleUnits, configData, planConfig, tablaOf, teacherCodes, type PlanConfig, type Unit } from '../../lib/mantenimiento';
import { staffCourses, type StaffCourse } from '../../lib/dotacion';
import type { MutateOp, Rec } from '../../lib/sync';
import { str, useApp, useTables } from '../../ui/context';

export interface Staffing {
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  years: number[];
  anio: number;
  setYear: (y: number) => void;
  cfg: Rec | undefined;
  plan: PlanConfig;
  tbl: Record<string, number>;
  teachers: Rec[];
  teacherById: Map<string, Rec>;
  codes: Map<string, string>;
  assignments: Rec[];
  courses: StaffCourse[];
  units: Unit[];
  users: Rec[];
  usersById: Map<string, Rec>;
  /** Guarda cambios de la configuración del año (en orden, siempre sobre la revisión vigente). */
  saveConfig: (change: (p: PlanConfig) => PlanConfig, okText?: string) => Promise<boolean>;
  /** Cambios de asignaciones o docentes en una sola operación. */
  mutate: (ops: MutateOp[], okText?: string) => Promise<boolean>;
}

export function useStaffing(): Staffing {
  const { sync, run } = useApp();
  const t = useTables(['staffing_config', 'staffing_teachers', 'staffing_assignments', 'users']);
  const configs = t.data.staffing_config ?? [];
  const teachersAll = t.data.staffing_teachers ?? [];
  const assignmentsAll = t.data.staffing_assignments ?? [];
  const years = useMemo(() => [...new Set([...configs, ...teachersAll].map((r) => Number(r.anio)).filter(Number.isInteger))].sort((a, b) => b - a), [configs, teachersAll]);
  const [yearSel, setYear] = useState<number | null>(null);
  const anio = yearSel ?? years[0] ?? new Date().getFullYear() + 1;
  const cfg = configs.find((c) => Number(c.anio) === anio);
  const plan = useMemo(() => planConfig(cfg, anio), [cfg, anio]);
  const teachers = useMemo(() => teachersAll.filter((x) => Number(x.anio) === anio), [teachersAll, anio]);
  const assignments = useMemo(() => assignmentsAll.filter((x) => Number(x.anio) === anio), [assignmentsAll, anio]);
  const users = t.data.users ?? [];
  const usersById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const teacherById = useMemo(() => new Map(teachers.map((x) => [x.id, x])), [teachers]);
  const codes = useMemo(() => teacherCodes(teachers), [teachers]);
  const courses = useMemo(() => staffCourses(cfg), [cfg]);
  const units = useMemo(() => scheduleUnits(assignments, plan.asignaturas), [assignments, plan.asignaturas]);

  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const saveConfig = useCallback(
    (change: (p: PlanConfig) => PlanConfig, okText?: string) => {
      const next = queue.current.then(async () => {
        const id = `stc_${anio}`;
        const current = sync.get('staffing_config', id);
        const data = configData(current, change(planConfig(current, anio)));
        const ok = await run(() => sync.mutate([{ table: 'staffing_config', op: 'upsert', id, expectedRev: current?.rev ?? 0, data }]), okText);
        return ok !== undefined;
      });
      queue.current = next.catch(() => false);
      return next;
    },
    [anio, sync, run],
  );
  const mutate = useCallback(async (ops: MutateOp[], okText?: string) => ops.length === 0 || (await run(() => sync.mutate(ops), okText)) !== undefined, [sync, run]);

  return { loading: t.loading, error: t.error, refresh: t.refresh, years, anio, setYear, cfg, plan, tbl: tablaOf(plan), teachers, teacherById, codes, assignments, courses, units, users, usersById, saveConfig, mutate };
}

/** Nombre completo del docente (o «Sin docente»). */
export const teacherName = (s: Pick<Staffing, 'teacherById'>, id: unknown) => {
  const t = s.teacherById.get(str(id));
  return t ? str(t.nombre) || t.id : 'Sin docente';
};
