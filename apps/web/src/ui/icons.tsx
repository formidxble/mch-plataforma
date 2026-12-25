/** Íconos de línea (lucide, licencia ISC) con nombres propios de la plataforma. */
import {
  BookOpen,
  Building2,
  Calendar,
  Check,
  LayoutGrid,
  MapPin,
  Repeat2,
  User,
  CalendarCheck,
  CalendarDays,
  CalendarOff,
  ClipboardPlus,
  BellRing,
  ClipboardList,
  ClipboardPen,
  ChartColumn,
  ChartGantt,
  Columns3,
  Database,
  GraduationCap,
  House,
  IdCard,
  Inbox,
  Library,
  Printer,
  ListChecks,
  FileSearch,
  NotebookPen,
  Replace,
  Route,
  ScrollText,
  Target,
  Wrench,
  Upload,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { AppId } from '../lib/nav';

const NAV_ICONS: Record<string, LucideIcon> = {
  hoy: House,
  semana: Columns3,
  calendario: Calendar,
  parte: ClipboardList,
  sinclases: CalendarOff,
  personal: IdCard,
  coberturas: Replace,
  pme: ChartGantt,
  permisos: Inbox,
  espacios: Building2,
  horarios: LayoutGrid,
  permanentes: Repeat2,
  pendientes: Check,
  pedir: MapPin,
  'permisos-docente': User,
  inicio: House,
  alertas: BellRing,
  estudiantes: Users,
  'nuevo-registro': ClipboardPlus,
  registrar: ClipboardPen,
  cursos: GraduationCap,
  acuerdos: ListChecks,
  planificador: NotebookPen,
  evaluaciones: CalendarCheck,
  banco: Library,
  curriculo: Target,
  cobertura: ChartColumn,
  trayectorias: Route,
  copias: Printer,
  revision: FileSearch,
  usuarios: Users,
  dotacion: UsersRound,
  importar: Upload,
  bitacora: ScrollText,
  sistema: Database,
};

const APP_ICONS: Record<AppId, LucideIcon> = {
  actividades: CalendarDays,
  material: BookOpen,
  libro: GraduationCap,
  admin: Wrench,
};

export function NavIcon({ name, size = 16 }: { name: string; size?: number }) {
  const Icon = NAV_ICONS[name] ?? House;
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}

export function AppIcon({ app, size = 17 }: { app: AppId; size?: number }) {
  const Icon = APP_ICONS[app];
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}
