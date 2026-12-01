import type {
  AllocationOrder,
  GasLedger,
  GasRun,
  GasSegment,
  GasSegmentKind,
  GasSnapshot,
  PressureChoice,
  BoxVerdict,
} from '../../../shared/pressure';
import {
  INTAKE_RATE,
  OUTER_VOLUME,
  PRESSURE_BOXES,
  PRESSURE_TOL,
  TRANSFER_RATE,
  TANK_MAX_MASS,
  UNLOAD_TIME,
  VENT_RATE,
  chamberTotal,
} from '../model/spec';

const EPS = 1e-9;

/**
 * 气账执行器：每一段都先记录 before 快照，按“质量移动”施加精确突变，
 * 再记录 after 快照。转移只在两个舱室间搬家，泄放/进气/交接才改变船内总量。
 */
export class GasBook {
  readonly ledger: GasLedger;
  readonly segments: GasSegment[] = [];
  time = 0;

  constructor(initial: GasLedger) {
    this.ledger = { ...initial };
  }

  snapshot(): GasLedger {
    return { ...this.ledger };
  }

  private push(args: {
    kind: GasSegmentKind;
    label: string;
    amount: number;
    duration: number;
    rate: number;
    from?: GasSegment['from'];
    to?: GasSegment['to'];
    apply: () => void;
  }): GasSegment | null {
    const amount = Math.max(0, args.amount);
    if (amount <= EPS && args.kind !== 'unload') return null;
    const before = this.snapshot();
    args.apply();
    const after = this.snapshot();
    const duration = Math.max(0, args.duration);
    const segment: GasSegment = {
      index: this.segments.length,
      kind: args.kind,
      label: args.label,
      start: this.time,
      end: this.time + duration,
      duration,
      amount,
      rate: args.rate,
      from: args.from,
      to: args.to,
      before,
      after,
    };
    this.time = segment.end;
    this.segments.push(segment);
    return segment;
  }

  /** 舱室间转移：from 减多少、to 就加多少，船内总量不变 */
  transfer(from: GasSegment['from'], to: GasSegment['to'], amount: number, label: string, rate = TRANSFER_RATE): GasSegment | null {
    if (!from || !to || from === to) return null;
    const move = Math.min(amount, this.ledger[from]);
    if (move <= EPS) return null;
    return this.push({
      kind: 'transfer', label, amount: move, duration: move / rate, rate, from, to,
      apply: () => {
        this.ledger[from] -= move;
        this.ledger[to] += move;
      },
    });
  }

  /** 泄放：质量从舱室排出船外，计入 vented */
  vent(chamber: GasSegment['from'], amount: number, label: string, rate = VENT_RATE): GasSegment | null {
    if (!chamber) return null;
    const move = Math.min(amount, this.ledger[chamber]);
    if (move <= EPS) return null;
    return this.push({
      kind: 'vent', label, amount: move, duration: move / rate, rate, from: chamber,
      apply: () => {
        this.ledger[chamber] -= move;
        this.ledger.vented += move;
      },
    });
  }

  /** 进气：港口补入质量，计入 intaked */
  intake(chamber: GasSegment['to'], amount: number, label: string, rate = INTAKE_RATE): GasSegment | null {
    if (!chamber) return null;
    return this.push({
      kind: 'intake', label, amount, duration: amount / rate, rate, to: chamber,
      apply: () => {
        this.ledger[chamber] += amount;
        this.ledger.intaked += amount;
      },
    });
  }

  /** 卸货签收：样箱硬件离船，箱内余气随箱交接（handed），不是泄放 */
  unloadBox(cargoId: string, label: string): GasSegment | null {
    const mass = this.ledger[cargoId as 'sampleLP' | 'sampleHP'];
    if (mass <= EPS) return null;
    return this.push({
      kind: 'unload', label, amount: mass, duration: UNLOAD_TIME, rate: 0, from: cargoId as GasSegment['from'],
      apply: () => {
        this.ledger[cargoId as 'sampleLP' | 'sampleHP'] = 0;
        this.ledger.handed += mass;
      },
    });
  }
}

export interface GasPlanInput {
  cargoIds: readonly string[];
  choice: PressureChoice;
  portPressure: number;
  shipGas?: { tank: number; outer: number };
}

/**
 * 生成一次到港调压的完整逐段计划（时间从 0 起，相对时间）。
 * 同一初始总气量下，shared 模式的调配顺序会改变每只箱子落定的读数。
 */
export function buildGasRun({ cargoIds, choice, portPressure, shipGas }: GasPlanInput): GasRun {
  const boxIds = ['sampleLP', 'sampleHP'].filter(id => cargoIds.includes(id));
  const initial: GasLedger = {
    sampleLP: PRESSURE_BOXES.sampleLP.initialMass,
    sampleHP: PRESSURE_BOXES.sampleHP.initialMass,
    tank: shipGas?.tank ?? 1.0,
    outer: shipGas?.outer ?? OUTER_VOLUME * 1.5,
    vented: 0,
    intaked: 0,
    handed: 0,
  };
  const book = new GasBook(initial);

  if (choice.strategy === 'shared') {
    runShared(book, boxIds, choice.order);
  } else {
    runIndependent(book, boxIds);
  }
  conditionOuter(book, portPressure);

  const verdicts: BoxVerdict[] = boxIds.map(id => {
    const spec = PRESSURE_BOXES[id];
    const actual = book.ledger[id as 'sampleLP' | 'sampleHP'] / spec.volume;
    const error = actual - spec.target;
    return {
      cargoId: id,
      name: spec.name,
      target: spec.target,
      actual,
      error,
      ok: Math.abs(error) <= PRESSURE_TOL,
    };
  });

  // 读数合格的箱子才允许签收卸货；不合格的箱子拒收、继续留在舱里。
  for (const verdict of verdicts) {
    if (verdict.ok) {
      book.unloadBox(verdict.cargoId, `气闸开启 · ${verdict.name}签收（读数 ${verdict.actual.toFixed(2)} bar）`);
    }
  }

  const signedIds = verdicts.filter(v => v.ok).map(v => v.cargoId);
  const failedIds = verdicts.filter(v => !v.ok).map(v => v.cargoId);

  return {
    choice,
    portPressure,
    segments: book.segments,
    start: initial,
    end: book.snapshot(),
    dwell: book.time,
    verdicts,
    signedIds,
    failedIds,
    bothSigned: boxIds.length > 0 && failedIds.length === 0,
  };
}

/**
 * 边卸边均压：两只样箱通过同一储气罐联网，按 order 给定的顺序逐箱调配到目标读数。
 * 共罐阶段只在船内重新分配已有气量（不向港口取气）：先处理富余箱可以给罐补气，
 * 先处理亏气箱时储气罐可能无气可给 —— 总气量完全相同，顺序决定一箱能否签收。
 */
function runShared(book: GasBook, boxIds: readonly string[], order: AllocationOrder): void {
  const sequence = (order === 'lowFirst' ? ['sampleLP', 'sampleHP'] : ['sampleHP', 'sampleLP'])
    .filter(id => boxIds.includes(id));
  for (const id of sequence) {
    const spec = PRESSURE_BOXES[id];
    const chamber = id as 'sampleLP' | 'sampleHP';
    const current = book.ledger[chamber];
    const delta = spec.targetMass - current;
    if (delta > EPS) {
      // 亏气：从储气罐抽取；罐内不足时只移走存量，箱子读数无法达标 → 签收失败
      const move = Math.min(delta, book.ledger.tank);
      if (move > EPS) {
        book.transfer('tank', chamber, move, `共罐均压 · 储气罐 → ${spec.name}（补 ${move.toFixed(1)} u）`);
      }
    } else if (delta < -EPS) {
      // 余气：压入储气罐；罐容不足的部分才泄放
      const surplus = -delta;
      const room = Math.max(0, TANK_MAX_MASS - book.ledger.tank);
      const move = Math.min(surplus, room);
      if (move > EPS) {
        book.transfer(chamber, 'tank', move, `共罐均压 · ${spec.name} → 储气罐（收 ${move.toFixed(1)} u）`);
      }
      if (surplus - move > EPS) {
        book.vent(chamber, surplus - move, `共罐均压 · ${spec.name}罐满余气泄放`);
      }
    }
  }
}

/** 独立等压：关阀隔断共罐，每只箱子直接经港口进/排气调到各自读数 */
function runIndependent(book: GasBook, boxIds: readonly string[]): void {
  for (const id of ['sampleLP', 'sampleHP'].filter(item => boxIds.includes(item))) {
    const spec = PRESSURE_BOXES[id];
    const chamber = id as 'sampleLP' | 'sampleHP';
    const delta = spec.targetMass - book.ledger[chamber];
    if (delta > EPS) {
      book.intake(chamber, delta, `独立等压 · 港口进气 → ${spec.name}（${delta.toFixed(1)} u）`);
    } else if (delta < -EPS) {
      book.vent(chamber, -delta, `独立等压 · ${spec.name}排气至目标读数`);
    }
  }
}

/** 开气闸前把外舱调到港口允许压力（有限速率，占用停港时间） */
function conditionOuter(book: GasBook, portPressure: number): void {
  const targetMass = portPressure * OUTER_VOLUME;
  const delta = targetMass - book.ledger.outer;
  if (delta < -EPS) {
    book.vent('outer', -delta, `外舱泄放 · 调至港口允许 ${portPressure.toFixed(2)} bar`);
  } else if (delta > EPS) {
    book.intake('outer', delta, `外舱进气 · 调至港口允许 ${portPressure.toFixed(2)} bar`);
  }
}

export interface LedgerCheck {
  ok: boolean;
  errors: string[];
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6;

/** 逐段核对：快照衔接、每段质量平衡、全局账本恒等式、无负气量 */
export function verifyGasRun(run: GasRun): LedgerCheck {
  const errors: string[] = [];
  let previousAfter: GasLedger | null = null;
  for (const seg of run.segments) {
    if (previousAfter) {
      const keys = Object.keys(previousAfter) as (keyof GasLedger)[];
      for (const key of keys) {
        if (!close(previousAfter[key], seg.before[key])) {
          errors.push(`段 ${seg.index}(${seg.label}) 前后快照不衔接：${String(key)}`);
        }
      }
    }
    previousAfter = seg.after;

    const cb = chamberTotal(seg.before);
    const ca = chamberTotal(seg.after);
    if (seg.kind === 'transfer') {
      if (!close(cb, ca)) errors.push(`段 ${seg.index} 转移 ${seg.amount} u 后舱内总量变化 ${(ca - cb).toFixed(6)}，转移不应创造/消灭气量`);
      if (!close(seg.before.vented, seg.after.vented) || !close(seg.before.intaked, seg.after.intaked)) {
        errors.push(`段 ${seg.index} 转移段误改流量累计`);
      }
    } else if (seg.kind === 'vent') {
      if (!close(cb - seg.amount, ca)) errors.push(`段 ${seg.index} 泄放后舱内剩余质量不符`);
      if (!close(seg.after.vented - seg.before.vented, seg.amount)) errors.push(`段 ${seg.index} 泄放累计不符`);
    } else if (seg.kind === 'intake') {
      if (!close(cb + seg.amount, ca)) errors.push(`段 ${seg.index} 进气后舱内质量不符`);
      if (!close(seg.after.intaked - seg.before.intaked, seg.amount)) errors.push(`段 ${seg.index} 进气累计不符`);
    } else if (seg.kind === 'unload') {
      if (!close(cb - seg.amount, ca)) errors.push(`段 ${seg.index} 卸货交接后舱内质量不符`);
      if (!close(seg.after.handed - seg.before.handed, seg.amount)) errors.push(`段 ${seg.index} 交接累计不符`);
    }
    for (const key of ['sampleLP', 'sampleHP', 'tank', 'outer'] as const) {
      if (seg.after[key] < -1e-7) errors.push(`段 ${seg.index} 出现负气量 ${key}=${seg.after[key]}`);
    }
  }

  // 全局恒等式：期初舱内 + 累计进气 = 期末舱内 + 累计泄放 + 累计随货交接
  const lhs = chamberTotal(run.start) + run.end.intaked;
  const rhs = chamberTotal(run.end) + run.end.vented + run.end.handed;
  if (!close(lhs, rhs)) {
    errors.push(`全局气账不守恒：期初 ${chamberTotal(run.start).toFixed(3)} + 进气 ${run.end.intaked.toFixed(3)} = ${lhs.toFixed(3)}，`
      + `期末 ${chamberTotal(run.end).toFixed(3)} + 泄放 ${run.end.vented.toFixed(3)} + 交接 ${run.end.handed.toFixed(3)} = ${rhs.toFixed(3)}`);
  }
  return { ok: errors.length === 0, errors };
}

/** 把相对时间的计划锚定到航程时钟上的 dockTime，返回可挂到 Voyage 的运行记录 */
export function anchorGasRun(run: GasRun, dockTime: number): GasRun {
  return {
    ...run,
    segments: run.segments.map(seg => ({
      ...seg,
      start: dockTime + seg.start,
      end: dockTime + seg.end,
    })),
  };
}

export function gasSnapshot(ledger: GasLedger): GasSnapshot {
  return {
    sampleLP: ledger.sampleLP,
    sampleHP: ledger.sampleHP,
    tank: ledger.tank,
    outer: ledger.outer,
    chamberTotal: chamberTotal(ledger),
    vented: ledger.vented,
    intaked: ledger.intaked,
    handed: ledger.handed,
  };
}

/** 回放采样：返回 time 时刻已生效的气账（最新 end <= time 的段后快照） */
export function sampleGasLedger(run: GasRun | null | undefined, time: number): GasLedger | null {
  if (!run) return null;
  let current = run.start;
  for (const seg of run.segments) {
    if (seg.end <= time + 1e-7) current = seg.after;
    else break;
  }
  return current;
}

/** 找到 time 所在或最近的段（用于回放高亮） */
export function activeGasSegment(run: GasRun | null | undefined, time: number): GasSegment | null {
  if (!run || run.segments.length === 0) return null;
  const inside = run.segments.find(seg => time >= seg.start - 1e-7 && time <= seg.end + 1e-7);
  if (inside) return inside;
  return run.segments.reduce((best, seg) => Math.abs(seg.end - time) < Math.abs(best.end - time) ? seg : best, run.segments[0]);
}
