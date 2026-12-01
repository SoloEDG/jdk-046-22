import { cargo, HOLD_LIMIT, HULL_MASS } from '../model/catalog';

export const loadMass = (ids: readonly string[]) => ids.reduce((mass, id) => mass + cargo(id).mass, 0);

/**
 * 飞船总质量（吨）= 船体 + 已装货硬件 + 船载气折算质量。
 * gasMassT 为气账气量按 GAS_TONNE_PER_UNIT 折算后的吨数。
 */
export const shipMass = (ids: readonly string[], gasMassT = 0) => HULL_MASS + loadMass(ids) + gasMassT;

export function toggleCargo(ids: readonly string[], id: string): readonly string[] {
  if (ids.includes(id)) return ids.filter(value => value !== id);
  if (loadMass(ids) + cargo(id).mass > HOLD_LIMIT) return ids;
  return [...ids, id];
}
