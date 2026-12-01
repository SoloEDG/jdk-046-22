/**
 * UI 渲染冒烟（不依赖浏览器）：用 react-dom/server 把 App 与新舱压面板在
 * “初始停泊 / 顺序陷阱 / 可行计划回放”三种状态下完整渲染一遍，
 * 并断言关键文案与对比结果出现在 HTML 中。
 *   npx esbuild scripts/ssr-smoke.tsx --bundle --platform=node --format=esm --jsx=automatic \
 *     --outfile=node_modules/.cache/ssr-smoke.mjs && node node_modules/.cache/ssr-smoke.mjs
 */
import { renderToString } from 'react-dom/server';
import { writeFileSync } from 'node:fs';
import { App } from '../src/app/App';
import { initialSession, loadCanonicalTrap } from '../src/app/operations';
import { OrdersPanel } from '../src/features/orders/ui/OrdersPanel';
import { CargoPanel } from '../src/features/cargo/ui/CargoPanel';
import { PlanPanel } from '../src/features/maneuvers/ui/PlanPanel';
import { PressurePanel } from '../src/features/pressure/ui/PressurePanel';
import { ReplayPanel } from '../src/features/replay/ui/ReplayPanel';
import { simulateVoyage } from '../src/features/maneuvers';

let failures = 0;
// React 开发态 SSR 会在表达式文本之间插入 <!-- --> 分隔注释，断言前剔除
const visibleText = (html: string) => html.replace(/<!--.*?-->/g, '');
function assertHtml(html: string, needles: string[], label: string) {
  const text = visibleText(html);
  let missing = 0;
  for (const needle of needles) {
    if (!text.includes(needle)) {
      missing += 1;
      failures += 1;
      console.error(`  ❌ [${label}] 渲染结果缺少文案: ${needle}`);
    }
  }
  console.log(`  ${missing === 0 ? '✅' : '❌'} [${label}] 渲染 ${html.length} 字符，关键文案 ${needles.length} 项`);
}

const noop = () => {};
writeFileSync('node_modules/.cache/app.html', renderToString(<App />));

// 1) 初始状态：App 整树渲染（含订单列表里的双压合同与空态压力面板）
const appHtml = renderToString(<App />);
assertHtml(appHtml, [
  '远星邮航',
  '双压样箱专运',
  '舱压调配 · 报价对比',
  '载入顺序陷阱航程（曙光港 → 翡翠站 · 双压样箱）',
], 'App 初始停泊');

// 2) 顺序陷阱状态：接单 + 装齐双箱 + shared/highFirst，预测航程 pressure
const trap = loadCanonicalTrap(initialSession);
if (!trap.order) throw new Error('loadCanonicalTrap 未生成订单');
const trapForecast = simulateVoyage({
  id: 1, order: trap.order, plan: trap.plan, cargoIds: trap.cargoIds,
  time: trap.time, fuel: trap.ship.fuel, shipGas: trap.ship.gas,
});
const trapHtml = renderToString(
  <div>
    <OrdersPanel active={trap.order} port={trap.ship.port} locked={false} last="pressure"
      pressureChoice={trap.plan.pressure} gasRun={trapForecast.gas ?? null}
      onAccept={noop} onCancel={noop} />
    <CargoPanel ids={trap.cargoIds} order={trap.order} locked={false} onToggle={noop} />
    <PlanPanel order={trap.order} plan={trap.plan} forecast={trapForecast} locked={false}
      onPlan={noop} onSuggest={noop} onLaunch={noop} />
    <PressurePanel order={trap.order} cargoIds={trap.cargoIds} plan={trap.plan}
      shipGas={trap.ship.gas} locked={false} onChoice={noop} onLoadTrap={noop} />
  </div>,
);
writeFileSync('node_modules/.cache/trap.html', trapHtml);
assertHtml(trapHtml, [
  '双压样箱专运',
  '需舱压 1.0 bar',
  '需舱压 3.0 bar',
  '边卸边均压',
  '独立等压',
  '先调高压箱 · 顺序陷阱',
  '1/2 箱可签收',
  '总气量与另一顺序完全相同',
  '高压样箱',
  '无法签收',
  '预计 1 箱读数不符 · 无法签收',
  '压力读数不符 · 样箱无法签收',
], '顺序陷阱报价与订单');

// 3) 切换到可行顺序后执行并回放：ReplayPanel 的逐段气账必须渲染
const goodPlan = { ...trap.plan, pressure: { strategy: 'shared' as const, order: 'lowFirst' as const } };
const goodVoyage = simulateVoyage({
  id: 2, order: trap.order, plan: goodPlan, cargoIds: trap.cargoIds,
  time: trap.time, fuel: trap.ship.fuel, shipGas: trap.ship.gas,
});
if (goodVoyage.result !== 'delivered') throw new Error('可行计划应为 delivered，实际 ' + goodVoyage.result);
const replayHtml = renderToString(
  <ReplayPanel voyage={goodVoyage} cursor={null} playing={false} locked={false} onSeek={noop} onPlay={noop} />,
);
assertHtml(replayHtml, [
  '航程回放',
  '逐段气账 · 转移 / 泄放 / 剩余质量',
  '质量守恒',
  '共罐均压 · 储气罐 → 高压样箱',
  '外舱泄放',
  '气闸开启 · 低压样箱签收',
  '舱内剩余',
  'T+',
], '可行航程回放气账');

// 4) 陷阱航程回放：失败事件与拒收文案
const trapReplayHtml = renderToString(
  <ReplayPanel voyage={trapForecast} cursor={null} playing={false} locked={false} onSeek={noop} onPlay={noop} />,
);
assertHtml(trapReplayHtml, [
  '读数不符，无法签收',
  '共罐均压 · 储气罐 → 高压样箱',
  '气闸开启 · 低压样箱签收',
], '陷阱航程回放');

if (failures > 0) {
  console.error(`\n💥 UI 冒烟 ${failures} 项失败`);
  process.exit(1);
}
console.log('\n🎉 UI 渲染冒烟全部通过');
