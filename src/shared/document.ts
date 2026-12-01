import type { Vec } from './geometry';
import type { GasRun, GasSnapshot, PressureChoice, ShipGas } from './pressure';

export type PortId = 'dawn' | 'jade' | 'ember';

export interface Contract {
  id: string;
  title: string;
  origin: PortId;
  target: PortId;
  cargoIds: readonly string[];
  duration: number;
  reward: number;
}

export interface ActiveOrder extends Contract {
  deadline: number;
}

export interface FlightPlan {
  wait: number;
  coast: number;
  correction: Vec;
  guidedBrake: boolean;
  /** 到港后的舱压调配方案（共罐均压 / 独立等压 + 调配顺序） */
  pressure: PressureChoice;
}

export interface Burn {
  time: number;
  delta: Vec;
  label: string;
}

export interface FlightFrame {
  time: number;
  position: Vec;
  velocity: Vec;
  fuel: number;
  mass: number;
  /** 到港调压阶段的气账快照 */
  gas?: GasSnapshot;
}

export interface FlightEvent {
  time: number;
  kind: 'launch' | 'burn' | 'dock' | 'miss' | 'gas';
  label: string;
}

export type FlightResult = 'delivered' | 'late' | 'missed' | 'outOfFuel' | 'incomplete' | 'pressure';

export interface Voyage {
  id: number;
  origin: PortId;
  order: ActiveOrder;
  frames: readonly FlightFrame[];
  events: readonly FlightEvent[];
  result: FlightResult;
  reward: number;
  /** 到港舱压调配的逐段气账（仅含压力样箱的航程） */
  gas?: GasRun;
}

export interface Ship {
  port: PortId;
  fuel: number;
  /** 储气罐与外舱剩余气量（u），泄放/转移后的余气计入下一次机动载荷 */
  gas?: ShipGas;
}
