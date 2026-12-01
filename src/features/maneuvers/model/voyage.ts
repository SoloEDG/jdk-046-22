import type { ActiveOrder, FlightEvent, FlightFrame, FlightPlan, FlightResult, Voyage } from '../../../shared/document';
import type { ShipGas } from '../../../shared/pressure';
import { add, scale } from '../../../shared/geometry';
import { HULL_MASS, loadMass, shipMass } from '../../cargo';
import { port, portState } from '../../orbits';
import { settleDock } from '../../orders';
import { anchorGasRun, buildGasRun, gasSnapshot } from '../../pressure';
import { chamberTotal, gasToTonne, PRESSURE_BOXES } from '../../pressure';
import { fuelFor, makeBurns } from '../lib/burns';
import { canDock } from '../lib/capture';
import { ARRIVAL_TAIL, STEP } from './constants';

interface Input {
  id: number;
  order: ActiveOrder;
  plan: FlightPlan;
  cargoIds: readonly string[];
  time: number;
  fuel: number;
  shipGas?: ShipGas;
}

export function simulateVoyage({ id, order, plan, cargoIds, time, fuel, shipGas }: Input): Voyage {
  const burns = makeBurns(order, plan, time);
  const launch = burns[0].time;
  const limit = launch + plan.coast + ARRIVAL_TAIL;

  const cargoComplete = order.cargoIds.every(cargoId => cargoIds.includes(cargoId));
  const hasPressure = order.cargoIds.some(cargoId => Boolean(PRESSURE_BOXES[cargoId]));
  const gasPlan = cargoComplete && hasPressure
    ? buildGasRun({ cargoIds: order.cargoIds, choice: plan.pressure, portPressure: port(order.target).airPressure, shipGas })
    : null;
  const initialGasT = gasPlan ? gasToTonne(chamberTotal(gasPlan.start)) : 0;

  let frame: FlightFrame = { time, ...portState(order.origin, time), fuel, mass: shipMass(cargoIds, initialGasT) };
  const frames = [frame];
  const events: FlightEvent[] = [];
  let result: FlightResult = 'missed';
  let reward = 0;
  let gasRun = gasPlan ?? undefined;

  for (let next = time; next <= limit + STEP; ) {
    const dt = next - frame.time;
    const state = next <= launch ? portState(order.origin, next)
      : { position: add(frame.position, scale(frame.velocity, dt)), velocity: frame.velocity };
    frame = { ...frame, ...state, time: next };
    const burn = burns.find(item => Math.abs(item.time - next) < 1e-7);
    if (burn) {
      const cost = fuelFor(burn, frame.mass);
      if (cost > frame.fuel + 1e-7) {
        result = 'outOfFuel';
        events.push({ time: next, kind: 'miss', label: '点火失败 · 燃料不足' });
        frames.push(frame);
        break;
      }
      frame = { ...frame, fuel: Math.max(0, frame.fuel - cost), velocity: add(frame.velocity, burn.delta) };
      events.push({ time: next, kind: burn === burns[0] ? 'launch' : 'burn', label: burn.label });
    }
    if (next > launch && canDock(frame, order.target)) {
      // 货件不齐：保持原有结算，不进入舱压流程
      if (!cargoComplete) {
        ({ result, reward } = settleDock(order, cargoIds, next));
        events.push({ time: next, kind: 'dock', label: '交会 · 货件不齐' });
        frames.push(frame);
        break;
      }

      // 无压力样箱：沿用即时交会卸货
      if (!gasPlan) {
        ({ result, reward } = settleDock(order, cargoIds, next));
        const delivered = result === 'delivered';
        if (delivered) frame = { ...frame, mass: Math.max(HULL_MASS, frame.mass - loadMass(order.cargoIds)) };
        events.push({ time: next, kind: 'dock', label: delivered ? '交会 · 已卸货' : '交会 · 未交付' });
        frames.push(frame);
        break;
      }

      // 到港后的舱压调配：逐段推进转移 / 泄放 / 进气 / 卸货交接，时间与质量账同步回放
      const run = anchorGasRun(gasPlan, next);
      gasRun = run;
      events.push({ time: next, kind: 'dock', label: '交会对接 · 气闸接管，开始舱压调配' });
      frames.push({ ...frame, gas: gasSnapshot(run.start) });

      const unloaded = new Set<string>();
      for (const segment of run.segments) {
        if (segment.kind === 'unload' && segment.from) unloaded.add(segment.from);
        const hardwareOnBoard = loadMass(cargoIds.filter(cargoId => !unloaded.has(cargoId)));
        const mass = HULL_MASS + hardwareOnBoard + gasToTonne(chamberTotal(segment.after));
        frame = { ...frame, time: segment.end, mass, gas: gasSnapshot(segment.after) };
        frames.push(frame);
        events.push({ time: segment.end, kind: 'gas', label: segment.label });
      }

      const finishTime = run.segments.at(-1)?.end ?? next;
      if (finishTime > order.deadline + 1e-7) {
        result = 'late';
        reward = 0;
        events.push({ time: finishTime, kind: 'dock', label: '舱压调配完成但超过订单时限 · 逾期' });
      } else if (!run.bothSigned) {
        result = 'pressure';
        reward = 0;
        const failedNames = run.verdicts.filter(v => !v.ok).map(v => v.name).join('、');
        events.push({ time: finishTime, kind: 'dock', label: `气闸已开 · ${failedNames}读数不符，无法签收` });
      } else {
        result = 'delivered';
        reward = order.reward;
        events.push({ time: finishTime, kind: 'dock', label: '外舱压力达标 · 双箱读数合格，已签收' });
      }
      break;
    }
    if (next >= limit) {
      events.push({ time: next, kind: 'miss', label: '错过交会 · 拖船返航' });
      frames.push(frame);
      break;
    }
    frames.push(frame);
    const upcoming = burns.find(item => item.time > next + 1e-7);
    next = Math.min(next + STEP, upcoming?.time ?? Infinity, limit);
  }

  return { id, origin: order.origin, order, frames, events, result, reward, gas: gasRun };
}
