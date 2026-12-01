export const HOLD_LIMIT = 9;
export const HULL_MASS = 12;

/** 压力样箱的舱压规格：m = p · V（气量 u），target 为签收必须保住的读数（bar） */
export interface PressureCargoSpec {
  volume: number;
  target: number;
  /** 离港装载后封箱时的初始读数（bar） */
  initial: number;
}

export interface CargoItem {
  id: string;
  name: string;
  mass: number;
  code: string;
  color: string;
  pressure?: PressureCargoSpec;
}

export const CARGO: readonly CargoItem[] = [
  { id: 'medicine', name: '冷链医药', mass: 3.4, code: 'MED', color: 'mint' },
  { id: 'cells', name: '聚变电芯', mass: 4.6, code: 'PWR', color: 'amber' },
  { id: 'samples', name: '矿物样本', mass: 3.1, code: 'GEO', color: 'blue' },
  { id: 'valves', name: '耐压阀组', mass: 5.2, code: 'MEC', color: 'rose' },
  {
    id: 'sampleLP', name: '低压样箱', mass: 1.8, code: 'LPS', color: 'violet',
    pressure: { volume: 2, target: 1.0, initial: 1.6 },
  },
  {
    id: 'sampleHP', name: '高压样箱', mass: 2.4, code: 'HPS', color: 'cyan',
    pressure: { volume: 1, target: 3.0, initial: 1.0 },
  },
] as const;

export const cargo = (id: string) => CARGO.find(item => item.id === id)!;

/** 所有带舱压读数要求的样箱 id */
export const PRESSURE_CARGO_IDS: readonly string[] = CARGO.filter(item => item.pressure).map(item => item.id);
