import type { Contract } from '../../../shared/document';
import type { GasRun, PressureChoice, ShipGas } from '../../../shared/pressure';
import { HULL_MASS, loadMass } from '../../cargo';
import { port } from '../../orbits';
import { buildGasRun } from '../lib/gasPlan';
import { chamberTotal, gasToTonne } from './spec';

export interface QuoteOptionDef {
  key: string;
  choice: PressureChoice;
  title: string;
  detail: string;
}

/** 报价单同时陈列的三个具体方案：共罐的两种调配顺序 + 关阀独立等压 */
export const QUOTE_OPTIONS: readonly QuoteOptionDef[] = [
  {
    key: 'shared-low',
    choice: { strategy: 'shared', order: 'lowFirst' },
    title: '边卸边均压',
    detail: '共罐 · 先调低压箱（富余箱先给罐补气）',
  },
  {
    key: 'shared-high',
    choice: { strategy: 'shared', order: 'highFirst' },
    title: '边卸边均压',
    detail: '共罐 · 先调高压箱（亏气箱先抽罐 → 顺序陷阱）',
  },
  {
    key: 'independent',
    choice: { strategy: 'independent', order: 'lowFirst' },
    title: '独立等压',
    detail: '关阀 · 两箱分别经港口进/排气调到目标读数',
  },
];

export interface QuoteOption extends QuoteOptionDef {
  run: GasRun;
  dwell: number;
  transferred: number;
  vented: number;
  intaked: number;
  handed: number;
  signedCount: number;
  failedCount: number;
  allSigned: boolean;
  /** 到港调压开始时的飞船总质量（吨，含全部货与气） */
  arrivalMassT: number;
  /** 按该方案签收/拒收后的下一次机动预计船重（吨） */
  nextMassT: number;
  /** 调压结束后船载舱室剩余气量（u） */
  remainingGasU: number;
}

export function buildQuotes(
  order: Pick<Contract, 'cargoIds' | 'target'>,
  cargoIds: readonly string[],
  shipGas?: ShipGas,
): QuoteOption[] {
  const portPressure = port(order.target).airPressure;
  return QUOTE_OPTIONS.map(def => {
    const run = buildGasRun({ cargoIds: order.cargoIds, choice: def.choice, portPressure, shipGas });
    const sumKind = (kind: string) => run.segments
      .filter(segment => segment.kind === kind)
      .reduce((sum, segment) => sum + segment.amount, 0);
    // 全部合格 → 整单签收，订单货全部离船；否则只有读数合格的箱子被签收
    const removedIds = run.bothSigned ? order.cargoIds : run.signedIds;
    const remainingCargo = cargoIds.filter(id => !removedIds.includes(id));
    return {
      ...def,
      run,
      dwell: run.dwell,
      transferred: sumKind('transfer'),
      vented: run.end.vented,
      intaked: run.end.intaked,
      handed: run.end.handed,
      signedCount: run.signedIds.length,
      failedCount: run.failedIds.length,
      allSigned: run.bothSigned,
      arrivalMassT: HULL_MASS + loadMass(cargoIds) + gasToTonne(chamberTotal(run.start)),
      nextMassT: HULL_MASS + loadMass(remainingCargo) + gasToTonne(chamberTotal(run.end)),
      remainingGasU: chamberTotal(run.end),
    };
  });
}

/** 当前选择对应的报价行（找不到时回退到第一行） */
export function quoteForChoice(quotes: readonly QuoteOption[], choice: PressureChoice): QuoteOption {
  return quotes.find(q => q.choice.strategy === choice.strategy && q.choice.order === choice.order) ?? quotes[0];
}
