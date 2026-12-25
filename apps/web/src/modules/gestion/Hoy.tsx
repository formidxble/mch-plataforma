import { useApp } from '../../ui/context';
import { can } from '../../lib/nav';
import { useSelectedDay, useViewProfile } from '../../lib/vista';
import { MiDia } from './docente/Docente';
import { HoyUtp } from './HoyUtp';

export function Hoy() {
  const { user } = useApp();
  const [date, setDate] = useSelectedDay();
  const [profile] = useViewProfile();
  if (can(user, 'core.gestion_edit') && profile === 'utp') return <HoyUtp date={date} setDate={setDate} />;
  return <MiDia date={date} setDate={setDate} />;
}
