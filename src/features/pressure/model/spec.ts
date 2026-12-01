import { CARGO, PRESSURE_CARGO_IDS } from '../../cargo/model/catalog';
import type { ShipGas } from '../../../shared/pressure';

/** 气量 u 折算为飞船质量吨数（放气减重会真实改变下一次机动的耗油） */
export const GAS_TONNE_PER_UNIT = 0.12;

/** 签收读数容差（bar）：|实际 - 要求| <= 容差才算保住读数 */
export const PRESSURE_TOL = 0.05;

/** 管系转移速率（u / 时间单位） */
export const TRANSFER_RATE = 2.0;
/** 有限排气速度 */
export const VENT_RATE = 1.2;
/** 有限进气速度 */
export const INTAKE_RATE = 1.6;
/** 每只样箱开闸卸货 / 签收占用的停港时间 */
export const UNLOAD_TIME = 1.6;

/** 共用储气罐容积与初始状态 */
export const TANK_VOLUME = 2;
export const TANK_INITIAL_PRESSURE = 0.5;
export const TANK_MAX_PRESSURE = 4.0;
export const TANK_MAX_MASS = TANK_VOLUME * TANK_MAX_PRESSURE;

/** 外舱（气闸/货舱外层）容积与到港时初始读数 */
export const OUTER_VOLUME = 4;
export const OUTER_ARRIVAL_PRESSURE = 1.5;

/** 新航程开始时船载气的标准状态（与初始 Session 一致） */
export const DEFAULT_SHIP_GAS: ShipGas = {
  tank: TANK_VOLUME * TANK_INITIAL_PRESSURE, // 1.0 u
  outer: OUTER_VOLUME * OUTER_ARRIVAL_PRESSURE, // 6.0 u
};

export interface PressureBoxSpec {
  cargoId: string;
  name: string;
  code: string;
  color: string;
  volume: number;
  target: number;
  initialPressure: number;
  /** 封箱初始气量 m0 = p0 · V */
  initialMass: number;
  /** 签收目标气量 m* = p* · V */
  targetMass: number;
}

const buildBoxSpecs = (): Record<string, PressureBoxSpec> => {
  const specs: Record<string, PressureBoxSpec> = {};
  for (const item of CARGO) {
    if (!item.pressure) continue;
    specs[item.id] = {
      cargoId: item.id,
      name: item.name,
      code: item.code,
      color: item.color,
      volume: item.pressure.volume,
      target: item.pressure.target,
      initialPressure: item.pressure.initial,
      initialMass: item.pressure.initial * item.pressure.volume,
      targetMass: item.pressure.target * item.pressure.volume,
    };
  }
  return specs;
};

export const PRESSURE_BOXES: Record<string, PressureBoxSpec> = buildBoxSpecs();
export const PRESSURE_BOX_IDS: readonly string[] = PRESSURE_CARGO_IDS;

export const chamberMass = (ledger: { sampleLP: number; sampleHP: number; tank: number; outer: number }, chamber: string): number => {
  if (chamber === 'sampleLP' || chamber === 'sampleHP' || chamber === 'tank' || chamber === 'outer') {
    return ledger[chamber];
  }
  throw new Error('unknown gas chamber: ' + chamber);
};

/** 仍在船上各舱室中的气量合计（不含已累计泄放/进气/交接流量） */
export const chamberTotal = (ledger: { sampleLP: number; sampleHP: number; tank: number; outer: number }) =>
  ledger.sampleLP + ledger.sampleHP + ledger.tank + ledger.outer;

export const gasToTonne = (units: number) => units * GAS_TONNE_PER_UNIT;

/**
 * 给定已装载货单与持久化船载气，估算本航程出发时船上的总气量（u）。
 * 压力样箱按封箱初始读数计，储气罐/外舱取跨航程保留值。
 */
export function onboardGasUnits(ids: readonly string[], shipGas?: ShipGas): number {
  const boxGas = ids.reduce((sum, id) => sum + (PRESSURE_BOXES[id]?.initialMass ?? 0), 0);
  return boxGas + (shipGas?.tank ?? DEFAULT_SHIP_GAS.tank) + (shipGas?.outer ?? DEFAULT_SHIP_GAS.outer);
}
