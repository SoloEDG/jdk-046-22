/**
 * 舱压 / 气账领域类型。
 *
 * 气账采用“质量账本”模型：每个刚性舱室的气量质量为 m = p · V
 * （压力 p 单位 bar，舱容 V 为游戏容积单位，气量 m 记为 u）。
 * 所有转移都是舱室之间的质量移动；泄放把质量送出船外；进气从港口补入；
 * 卸货时样箱连同箱内余气一并签收/拒收。任何段落后都必须满足
 *   初始舱内总量 + 累计进气 = 当前舱内总量 + 累计泄放 + 累计随货交接
 */

export type PressureStrategy = 'shared' | 'independent';

/** shared（边卸边均压）模式下先调配哪一只样箱 */
export type AllocationOrder = 'lowFirst' | 'highFirst';

export interface PressureChoice {
  /** shared：样箱接到同一储气罐，按调配顺序逐箱均压；independent：关阀，逐箱独立等压 */
  strategy: PressureStrategy;
  order: AllocationOrder;
}

export type GasChamber = 'sampleLP' | 'sampleHP' | 'tank' | 'outer';

export type GasSegmentKind = 'transfer' | 'vent' | 'intake' | 'unload';

/** 某一时刻的完整气账快照（质量单位 u） */
export interface GasLedger {
  sampleLP: number;
  sampleHP: number;
  tank: number;
  outer: number;
  /** 累计泄放（排出船外） */
  vented: number;
  /** 累计港口进气 */
  intaked: number;
  /** 累计随签收样箱交接离船的气 */
  handed: number;
}

export interface GasSegment {
  index: number;
  kind: GasSegmentKind;
  label: string;
  /** 相对调压阶段起点的起止时间（锚定到航程时钟后为绝对时间） */
  start: number;
  end: number;
  duration: number;
  /** 本段实际移动的气量（u） */
  amount: number;
  /** 执行速率（u/时间单位），卸货段为 0 并使用固定时长 */
  rate: number;
  from?: GasChamber;
  to?: GasChamber;
  before: GasLedger;
  after: GasLedger;
}

export interface BoxVerdict {
  cargoId: string;
  name: string;
  /** 要求保住的读数（bar） */
  target: number;
  /** 调配结束时的实际读数（bar） */
  actual: number;
  error: number;
  ok: boolean;
}

export interface GasRun {
  choice: PressureChoice;
  /** 目标港口允许的外舱压力（bar） */
  portPressure: number;
  segments: readonly GasSegment[];
  start: GasLedger;
  end: GasLedger;
  /** 调压 + 开闸卸货占用的停港时间 */
  dwell: number;
  verdicts: readonly BoxVerdict[];
  /** 读数合格、可以签收的样箱 */
  signedIds: readonly string[];
  /** 读数不合格、无法签收的样箱 */
  failedIds: readonly string[];
  /** 订单要求的压力样箱是否全部合格 */
  bothSigned: boolean;
}

/** 飞船本身保留的船载气（储气罐 + 外舱），跨航程持久化 */
export interface ShipGas {
  tank: number;
  outer: number;
}

/** 挂到 FlightFrame 上供回放/遥测使用的气账快照 */
export interface GasSnapshot {
  sampleLP: number;
  sampleHP: number;
  tank: number;
  outer: number;
  chamberTotal: number;
  vented: number;
  intaked: number;
  handed: number;
}

export const DEFAULT_PRESSURE_CHOICE: PressureChoice = {
  strategy: 'shared',
  order: 'lowFirst',
};
