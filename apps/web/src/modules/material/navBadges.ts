/**
 * Conteos del menú de Clases y Material, como en la plataforma publicada: material por ciclo, «Pronto» en
 * Resultados DIA, documentos con errores en Revisión docente, reubicaciones y materiales en Mi planificación.
 * Solo sincroniza mientras se mira esa aplicación (las tablas ya están en la caché local).
 */
import { useMemo } from 'react';
import { cicloCounts, isPublished } from '../../lib/bancoCiclos';
import { can } from '../../lib/nav';
import { severityOf } from '../../lib/revision';
import type { SessionUser } from '../../lib/session';
import { useTables } from '../../ui/context';
import { pendingRelocations } from '../../lib/reubicacion';
import { usePlan } from './usePlan';

export type BadgeTone = 'count' | 'ok' | 'err' | 'warn' | 'soon';
export interface NavBadge {
  text: string;
  tone: BadgeTone;
}

const fmt = (n: number) => n.toLocaleString('es-CL');

export function useMaterialBadges(enabled: boolean, user: SessionUser): Record<string, NavBadge | undefined> {
  const viewer = enabled && can(user, 'material.view');
  const curator = enabled && can(user, 'material.relocate');
  const mats = useTables(['materials'], { enabled: viewer });
  const revs = useTables(['material_reviews'], { enabled: curator });
  const { plan } = usePlan();
  const all = mats.data.materials;
  const reviews = revs.data.material_reviews;
  return useMemo(() => {
    if (!enabled) return {};
    const out: Record<string, NavBadge | undefined> = { pronto: { text: 'Pronto', tone: 'soon' } };
    if (plan.items.length) out.plan = { text: String(plan.items.length), tone: 'ok' };
    if (viewer && all?.length) {
      const pub = all.filter(isPublished);
      out['ciclo:'] = { text: fmt(pub.length), tone: 'count' };
      for (const [ciclo, n] of cicloCounts(pub)) out[`ciclo:${ciclo}`] = { text: fmt(n), tone: 'count' };
      const pend = pendingRelocations(all);
      if (curator && pend) out.reubicaciones = { text: fmt(pend), tone: 'warn' };
    }
    if (curator && reviews?.length) {
      const errores = reviews.filter((r) => severityOf(r.severity) !== 'limpio').length;
      if (errores) out.revision = { text: String(errores), tone: 'err' };
    }
    return out;
  }, [enabled, viewer, curator, all, reviews, plan.items.length]);
}
