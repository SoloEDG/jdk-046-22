import type { FlightPlan } from '../../../shared/document';
import { vec } from '../../../shared/geometry';
import { DEFAULT_PRESSURE_CHOICE } from '../../../shared/pressure';

export const FUEL_CAPACITY = 95;
export const STEP = 2;
export const ARRIVAL_TAIL = 12;

/**
 * 初始方案：等待 10、转移 38、默认共罐均压且先调低压箱（可行顺序）。
 * 顺序陷阱（先高压箱）由压力面板或“载入陷阱航程”按钮切换。
 */
export const INITIAL_PLAN: FlightPlan = {
  wait: 10, coast: 38, correction: vec(0, 0), guidedBrake: true,
  pressure: { ...DEFAULT_PRESSURE_CHOICE },
};
