/**
 * 舱压调配特性的可执行验收脚本（不依赖浏览器）：
 *   npm run verify:pressure
 *
 * 1. 用同一批初始气量比较 边卸边均压(两种调配顺序) 与 独立等压 的具体结果；
 * 2. 固定复现“总气量相同、仅调配顺序不同 → 高压样箱无法签收”的航程；
 * 3. 逐段校验气账守恒，并专门验证“放气后再倒拖（反向转移）不会在舱里多出储气”；
 * 4. 端到端跑 simulateVoyage，确认陷阱方案 result='pressure'、可行方案 result='delivered'。
 *
 * 用 esbuild 打包后由 Node 运行（仓库源码是 Bundler 解析的 TS）。
 */
import { acceptOrder, CONTRACTS } from '../src/features/orders';
import { simulateVoyage } from '../src/features/maneuvers';
import { INITIAL_PLAN } from '../src/features/maneuvers/model/constants';
import {
  GasBook,
  buildGasRun,
  verifyGasRun,
  sampleGasLedger,
  buildQuotes,
  DEFAULT_SHIP_GAS,
  chamberTotal,
  VENT_RATE,
  TRANSFER_RATE,
} from '../src/features/pressure';
import type { GasRun, PressureChoice } from '../src/shared/pressure';

let failures = 0;
function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    console.log('  ✅ ' + name + (detail ? ' — ' + detail : ''));
  } else {
    failures += 1;
    console.error('  ❌ ' + name + (detail ? ' — ' + detail : ''));
  }
}

const pgas = CONTRACTS.find(c => c.id === 'pgas')!;
const cargoIds = ['sampleLP', 'sampleHP'] as const;
const choiceSharedLow: PressureChoice = { strategy: 'shared', order: 'lowFirst' };
const choiceSharedHigh: PressureChoice = { strategy: 'shared', order: 'highFirst' };
const choiceIndependent: PressureChoice = { strategy: 'independent', order: 'lowFirst' };

console.log('\n=== 1. 三种方案的具体结果（曙光港 → 翡翠站，外舱允许 0.80 bar）===');
const runs: Record<string, GasRun> = {
  'shared-low': buildGasRun({ cargoIds: [...cargoIds], choice: choiceSharedLow, portPressure: 0.8, shipGas: DEFAULT_SHIP_GAS }),
  'shared-high': buildGasRun({ cargoIds: [...cargoIds], choice: choiceSharedHigh, portPressure: 0.8, shipGas: DEFAULT_SHIP_GAS }),
  independent: buildGasRun({ cargoIds: [...cargoIds], choice: choiceIndependent, portPressure: 0.8, shipGas: DEFAULT_SHIP_GAS }),
};

for (const [key, run] of Object.entries(runs)) {
  const ledgerCheck = verifyGasRun(run);
  const readings = run.verdicts.map(v => `${v.name} ${v.target.toFixed(2)}→${v.actual.toFixed(3)} bar ${v.ok ? 'OK' : 'FAIL'}`).join('；');
  console.log(
    `\n[${key}] 港停 ${run.dwell.toFixed(2)} | 段数 ${run.segments.length} | ` +
    `转移 ${run.segments.filter(s => s.kind === 'transfer').reduce((a, s) => a + s.amount, 0).toFixed(2)} u | ` +
    `泄放 ${run.end.vented.toFixed(2)} u | 进气 ${run.end.intaked.toFixed(2)} u | 交接 ${run.end.handed.toFixed(2)} u`,
  );
  console.log(`  读数: ${readings}`);
  console.log(`  期初舱内 ${chamberTotal(run.start).toFixed(2)} u → 期末舱内 ${chamberTotal(run.end).toFixed(2)} u；守恒检查: ${ledgerCheck.ok ? 'PASS' : 'FAIL ' + ledgerCheck.errors.join('; ')}`);
  check(`[${key}] 逐段气账守恒`, ledgerCheck.ok, ledgerCheck.errors.join(' | '));
}

console.log('\n=== 2. 总气量相同、调配顺序导致一箱无法签收 ===');
const startTotalLow = chamberTotal(runs['shared-low'].start);
const startTotalHigh = chamberTotal(runs['shared-high'].start);
check('两种顺序的初始总气量完全相同', Math.abs(startTotalLow - startTotalHigh) < 1e-9, `${startTotalLow.toFixed(2)} u`);
check('初始总气量 = 低箱3.2 + 高箱1.0 + 罐1.0 + 外舱6.0 = 11.2 u', Math.abs(startTotalHigh - 11.2) < 1e-9, startTotalHigh.toFixed(2));

const low = runs['shared-low'];
const high = runs['shared-high'];
check('可行顺序(先低压箱)：两箱全部签收', low.bothSigned && low.failedIds.length === 0,
  `signed=[${low.signedIds.join(',')}] failed=[${low.failedIds.join(',')}]`);
check('  低压箱落定 1.00 bar', Math.abs(low.verdicts[0].actual - 1.0) < 1e-6, low.verdicts[0].actual.toFixed(3));
check('  高压箱落定 3.00 bar', Math.abs(low.verdicts[1].actual - 3.0) < 1e-6, low.verdicts[1].actual.toFixed(3));

check('陷阱顺序(先高压箱)：恰好一箱无法签收', !high.bothSigned && high.failedIds.length === 1 && high.failedIds[0] === 'sampleHP',
  `signed=[${high.signedIds.join(',')}] failed=[${high.failedIds.join(',')}]`);
const hpVerdict = high.verdicts.find(v => v.cargoId === 'sampleHP')!;
const lpVerdictHigh = high.verdicts.find(v => v.cargoId === 'sampleLP')!;
check('  高压箱只抽到罐内存量，落定 2.00 bar（要求 3.00）→ 拒收', Math.abs(hpVerdict.actual - 2.0) < 1e-6 && !hpVerdict.ok,
  hpVerdict.actual.toFixed(3));
check('  低压箱随后收到富余气，落定 1.00 bar → 正常签收', Math.abs(lpVerdictHigh.actual - 1.0) < 1e-6 && lpVerdictHigh.ok,
  lpVerdictHigh.actual.toFixed(3));

const ind = runs.independent;
check('独立等压：关阀逐箱调压，两箱全部签收', ind.bothSigned,
  ind.verdicts.map(v => `${v.cargoId}=${v.actual.toFixed(2)}`).join(','));
check('独立方案泄放 低箱余气1.2 + 外舱2.8 = 4.0 u', Math.abs(ind.end.vented - 4.0) < 1e-6, ind.end.vented.toFixed(2));
check('独立方案进气 高压箱补2.0 u', Math.abs(ind.end.intaked - 2.0) < 1e-6, ind.end.intaked.toFixed(2));

console.log('\n=== 3. 放气后再倒拖：实际舱里不得多出储气 ===');
{
  const book = new GasBook({
    sampleLP: 3.2, sampleHP: 1.0, tank: 1.0, outer: 6.0,
    vented: 0, intaked: 0, handed: 0,
  });
  const ventSeg = book.vent('outer', 2.0, '外舱泄放 2.0 u', VENT_RATE);
  const dragSeg = book.transfer('tank', 'outer', 1.0, '放气后倒拖：储气罐反向回灌外舱 1.0 u', TRANSFER_RATE);
  const chainRun = {
    choice: choiceSharedLow, portPressure: 0.8, segments: book.segments,
    start: ventSeg!.before, end: book.snapshot(), dwell: book.time,
    verdicts: [], signedIds: [], failedIds: [], bothSigned: false,
  } as GasRun;
  const chainCheck = verifyGasRun(chainRun);
  check('泄放→倒拖链逐段守恒', chainCheck.ok, chainCheck.errors.join(' | '));
  check('泄放后外舱 6.0-2.0=4.0，倒拖后 4.0+1.0=5.0（无凭空多出）',
    Math.abs(book.ledger.outer - 5.0) < 1e-9, `outer=${book.ledger.outer.toFixed(3)}`);
  check('倒拖只搬家：储气罐 1.0→0.0', Math.abs(book.ledger.tank - 0.0) < 1e-9, `tank=${book.ledger.tank.toFixed(3)}`);
  check('船内总量 11.2 - 泄放2.0 = 9.2，倒拖不改变总量',
    Math.abs(chamberTotal(book.ledger) - 9.2) < 1e-9, `total=${chamberTotal(book.ledger).toFixed(3)}`);
  check('累计泄放恰为 2.0 u', Math.abs(book.ledger.vented - 2.0) < 1e-9, book.ledger.vented.toFixed(2));
}

console.log('\n=== 3b. 随机转移/泄放/进气链的守恒性质（200 条）===');
{
  let seed = 20261201;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  let propertyOk = true;
  let detail = '';
  for (let chain = 0; chain < 200; chain += 1) {
    const initial = { sampleLP: 4, sampleHP: 4, tank: 4, outer: 4, vented: 0, intaked: 0, handed: 0 };
    const book = new GasBook({ ...initial });
    const chambers = ['sampleLP', 'sampleHP', 'tank', 'outer'] as const;
    for (let step = 0; step < 40; step += 1) {
      const kind = Math.floor(rand() * 4);
      const amount = 0.2 + rand() * 2;
      if (kind === 0) {
        const from = chambers[Math.floor(rand() * 4)];
        let to = chambers[Math.floor(rand() * 4)];
        if (to === from) to = chambers[(chambers.indexOf(from) + 1) % 4];
        book.transfer(from, to, amount, '随机转移');
      } else if (kind === 1) {
        book.vent(chambers[Math.floor(rand() * 4)], amount, '随机泄放');
      } else if (kind === 2) {
        book.intake(chambers[Math.floor(rand() * 4)], amount, '随机进气');
      } else {
        book.unloadBox('sampleLP', '随机签收');
      }
    }
    const runLike = {
      choice: choiceSharedLow, portPressure: 1, segments: book.segments,
      start: initial, end: book.snapshot(), dwell: book.time,
      verdicts: [], signedIds: [], failedIds: [], bothSigned: false,
    } as GasRun;
    const c = verifyGasRun(runLike);
    if (!c.ok) { propertyOk = false; detail = `chain ${chain}: ${c.errors.join('; ')}`; break; }
    if (Object.values(book.ledger).some(v => typeof v === 'number' && v < -1e-7)) {
      propertyOk = false; detail = `chain ${chain} 出现负气量`; break;
    }
  }
  check('所有随机链每段满足质量平衡且无负气量', propertyOk, detail);
}

console.log('\n=== 4. 端到端航程回放（simulateVoyage）===');
const order = acceptOrder(pgas, 0);
function launchWith(choice: PressureChoice) {
  const plan = { ...INITIAL_PLAN, pressure: choice };
  return simulateVoyage({
    id: 900 + Math.floor(Math.random() * 100), order, plan,
    cargoIds: [...cargoIds], time: 0, fuel: 95, shipGas: DEFAULT_SHIP_GAS,
  });
}
const trapVoyage = launchWith(choiceSharedHigh);
const goodVoyage = launchWith(choiceSharedLow);
const indVoyage = launchWith(choiceIndependent);

check('陷阱顺序航程结果 = pressure（一箱无法签收，运费 0）', trapVoyage.result === 'pressure' && trapVoyage.reward === 0,
  `result=${trapVoyage.result} reward=${trapVoyage.reward} events=${trapVoyage.events.length}`);
check('可行顺序航程结果 = delivered（运费 1480）', goodVoyage.result === 'delivered' && goodVoyage.reward === pgas.reward,
  `result=${goodVoyage.result} reward=${goodVoyage.reward}`);
check('独立等压航程结果 = delivered', indVoyage.result === 'delivered', `result=${indVoyage.result}`);

for (const [name, voyage] of [['陷阱', trapVoyage], ['可行', goodVoyage], ['独立', indVoyage]] as const) {
  const anchored = voyage.gas!;
  const c = verifyGasRun(anchored);
  check(`${name}航程回放气账守恒（绝对时间锚定后）`, c.ok, c.errors.join(' | '));
  check(`${name}航程包含 gas 段事件与最终 dock 事件`,
    voyage.events.some(e => e.kind === 'gas') && voyage.events.filter(e => e.kind === 'dock').length >= 2,
    `gas事件 ${voyage.events.filter(e => e.kind === 'gas').length} 条`);
  const lastFrame = voyage.frames.at(-1)!;
  check(`${name}航程末帧携带气账且船重为正`, Boolean(lastFrame.gas) && lastFrame.mass > 0,
    `mass=${lastFrame.mass.toFixed(2)} t, gasTotal=${lastFrame.gas?.chamberTotal.toFixed(2)}`);
  const dockTime = voyage.events.find(e => e.label.includes('气闸接管'))!.time;
  const atDock = sampleGasLedger(anchored, dockTime + 1e-6);
  const lastSegment = anchored.segments.at(-1)!;
  const atEnd = sampleGasLedger(anchored, lastSegment.end);
  check(`${name}回放采样：对接时是期初账（高箱1.0/罐1.0）、段末是期末账`,
    Boolean(atDock) && Math.abs(atDock!.sampleHP - 1.0) < 1e-9 && Math.abs(atDock!.tank - 1.0) < 1e-9 && Boolean(atEnd),
    `dock HP=${atDock?.sampleHP.toFixed(2)} tank=${atDock?.tank.toFixed(2)} endTotal=${atEnd ? chamberTotal(atEnd).toFixed(2) : '?'}`);
}

// 报价聚合表也应给出同样的三行结论
const quotes = buildQuotes(pgas, [...cargoIds], DEFAULT_SHIP_GAS);
check('报价对比同时返回 3 个具体方案', quotes.length === 3, quotes.map(q => `${q.key}:${q.allSigned ? '可签收' : '失败'}`).join(' | '));
const trapQuote = quotes.find(q => q.key === 'shared-high')!;
check('报价行标出陷阱方案 1/2 箱可签收、下航次船重已按余气计算',
  trapQuote.signedCount === 1 && trapQuote.failedCount === 1 && trapQuote.nextMassT > 0,
  `signed=${trapQuote.signedCount} nextMass=${trapQuote.nextMassT.toFixed(2)}t dwell=${trapQuote.dwell.toFixed(2)}`);

console.log('\n=== 结论 ===');
if (failures === 0) {
  console.log('🎉 全部验收通过：同一总气量 11.2u 的双压样箱航程，共罐·先高压顺序使高压箱停在 2.00 bar（要求 3.00）而无法签收；');
  console.log('   共罐·先低压与独立等压均可双箱签收；所有转移/泄放/进气/交接段满足质量守恒，放气后倒拖不产生多余储气。');
  process.exit(0);
} else {
  console.error(`\n💥 ${failures} 项验收失败`);
  process.exit(1);
}
