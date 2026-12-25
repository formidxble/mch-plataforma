/** Materiales elegidos para la clase: son los de «Mi planificación» (los usa el Planificador de unidades). */
import { usePlan } from './usePlan';

export interface Basket {
  ids: string[];
  has: (id: string) => boolean;
  remove: (id: string) => void;
  clear: () => void;
}

export function useBasket(): Basket {
  const { plan, has, update, clear } = usePlan();
  return {
    ids: plan.items.map((x) => x.materialId),
    has,
    remove: (id) => update({ items: plan.items.filter((x) => x.materialId !== id) }),
    clear,
  };
}
