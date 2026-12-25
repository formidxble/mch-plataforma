/** Aviso al entrar al Libro: secciones de la ficha de traspaso que faltan por completar. */
import { ArrowLeftRight } from 'lucide-react';
import { fechaCorta } from '../../../../lib/libroRegistro';
import { textoPlazo } from '../../../../lib/libroTraspaso';
import { can } from '../../../../lib/nav';
import { useApp } from '../../../../ui/context';
import { useFichas } from './datos';
import './traspaso.css';

export default function AvisoTraspaso() {
  const { user } = useApp();
  return can(user, 'libro.course_events') ? <Aviso /> : null;
}

function Aviso() {
  const { info } = useApp();
  const t = useFichas(info.activeYear);
  const faltan = t.mias.filter((x) => x.estado !== 'lista');
  if (!faltan.length) return null;
  const cursos = new Set(faltan.map((x) => x.course.id)).size;
  const plazo = faltan.map((x) => x.plazo).filter(Boolean).sort()[0] ?? '';
  const v = textoPlazo(plazo, t.hoy);
  return (
    <div className={`alert tra-aviso ${v?.vencido ? 'error' : 'warn'}`} role="status">
      <ArrowLeftRight size={18} aria-hidden="true" />
      <span>
        <strong>Ficha de traspaso:</strong> le {faltan.length === 1 ? 'falta 1 sección' : `faltan ${faltan.length} secciones`}{cursos > 1 ? ` de ${cursos} cursos` : ''}.{v ? ` Plazo ${fechaCorta(plazo)} (${v.texto.toLowerCase()}).` : ''}
      </span>
      <a className="lib-btn sm" href="#/libro/traspaso/mis">Completar ahora</a>
    </div>
  );
}
