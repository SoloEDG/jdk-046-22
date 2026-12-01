import type { ActiveOrder, Contract, FlightPlan, Ship, Voyage } from '../shared/document';
import type { ShipGas } from '../shared/pressure';
import { toggleCargo, loadMass, cargo, HOLD_LIMIT } from '../features/cargo';
import { FUEL_CAPACITY, INITIAL_PLAN } from '../features/maneuvers';
import { acceptOrder, CONTRACTS } from '../features/orders';
import { DEFAULT_SHIP_GAS } from '../features/pressure/model/spec';
import { endTime } from '../features/replay';

export interface Session {
  time: number;
  ship: Ship;
  cargoIds: readonly string[];
  order: ActiveOrder | null;
  plan: FlightPlan;
  credits: number;
  voyages: number;
  archive: Voyage | null;
}

export const initialSession: Session = {
  time: 0,
  ship: { port: 'dawn', fuel: FUEL_CAPACITY, gas: { ...DEFAULT_SHIP_GAS } },
  cargoIds: [], order: null,
  plan: { ...INITIAL_PLAN, pressure: { ...INITIAL_PLAN.pressure } },
  credits: 0, voyages: 0, archive: null,
};

export function dockAndSettle(session: Session, voyage: Voyage): Session {
  const docked = voyage.events.some(event => event.kind === 'dock');
  const delivered = voyage.result === 'delivered';
  // 压力不符时，读数合格的样箱仍会被单独签收；其余货件留在船上
  const signedPressureIds = voyage.gas ? voyage.gas.signedIds : [];
  const removedCargoIds = delivered
    ? voyage.order.cargoIds
    : signedPressureIds;
  const gas: ShipGas | undefined = voyage.gas
    ? { tank: voyage.gas.end.tank, outer: voyage.gas.end.outer }
    : session.ship.gas;
  return {
    time: endTime(voyage),
    ship: { port: docked ? voyage.order.target : voyage.origin, fuel: voyage.frames.at(-1)!.fuel, gas },
    cargoIds: session.cargoIds.filter(id => !removedCargoIds.includes(id)),
    order: null, plan: { ...INITIAL_PLAN, pressure: { ...INITIAL_PLAN.pressure } },
    credits: session.credits + voyage.reward,
    voyages: session.voyages + 1, archive: voyage,
  };
}

export function bookOrder(session: Session, contract: Contract): Session {
  if (session.order || session.ship.port !== contract.origin) return session;
  return { ...session, order: acceptOrder(contract, session.time) };
}

export function changeCargo(session: Session, id: string): Session {
  return { ...session, cargoIds: toggleCargo(session.cargoIds, id) };
}

export function refuel(session: Session): Session {
  if (session.ship.fuel >= FUEL_CAPACITY) return session;
  return { ...session, time: session.time + 6, ship: { ...session.ship, fuel: FUEL_CAPACITY } };
}

/**
 * 载入“总气量相同、调配顺序导致一箱无法签收”的标准航程：
 * 曙光港 → 翡翠站 的双压样箱订单，装好两只样箱，并把方案切到共罐·先调高压箱。
 */
export function loadCanonicalTrap(session: Session): Session {
  const contract = CONTRACTS.find(item => item.id === 'pgas');
  if (!contract) return session;
  let next = session;
  if (!next.order && next.ship.port === contract.origin) {
    next = { ...next, order: acceptOrder(contract, next.time) };
  }
  const ids = [...next.cargoIds];
  for (const id of contract.cargoIds) {
    if (ids.includes(id)) continue;
    if (loadMass(ids) + cargo(id).mass <= HOLD_LIMIT) ids.push(id);
  }
  return {
    ...next,
    cargoIds: ids,
    plan: { ...INITIAL_PLAN, pressure: { strategy: 'shared', order: 'highFirst' } },
  };
}
