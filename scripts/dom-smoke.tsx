/**
 * 真实 React 应用的 jsdom 点击回放测试：
 *   npm run verify:dom
 *
 * 驱动完整用户路径：接单（双压样箱合同）→ 一键载入顺序陷阱 → 看到
 * “1/2 箱可签收 / 无法签收” → 切换到可行顺序 → 执行航程 → 动画结算 →
 * 回放面板出现逐段气账与守恒标记 → 点击气账段可定位。
 */
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html lang="zh-CN"><body><div id="root"></div></body></html>', {
  url: 'http://localhost:8046/',
  pretendToBeVisual: true,
});

const { window } = dom;
globalThis.window = window as unknown as Window & typeof globalThis;
globalThis.document = window.document;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.HTMLElement = window.HTMLElement;
globalThis.Element = window.Element;
globalThis.Node = window.Node;
globalThis.SVGElement = window.SVGElement;
globalThis.Event = window.Event;
globalThis.MouseEvent = window.MouseEvent;
// jsdom 没有 canvas 实现：OrbitCanvas 自身会在 getContext 返回 null 时跳过绘制
window.HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
// 用 setTimeout 驱动 rAF，保证时间戳与 Node performance 同源
globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
  setTimeout(() => cb(performance.now()), 16) as unknown as number) as typeof requestAnimationFrame;
globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as typeof cancelAnimationFrame;

const errors: string[] = [];
window.addEventListener('error', event => errors.push('window.error: ' + event.message));
process.on('unhandledRejection', reason => errors.push('unhandledRejection: ' + String(reason)));

let failures = 0;
function expect(condition: boolean, name: string, detail = '') {
  if (condition) console.log('  ✅ ' + name + (detail ? ' — ' + detail : ''));
  else { failures += 1; console.error('  ❌ ' + name + (detail ? ' — ' + detail : '')); }
}
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(predicate: () => boolean, timeout = 25000, label = 'condition') {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) return true;
    await sleep(150);
  }
  console.error('  ⏱ 等待超时: ' + label);
  return false;
}
function bodyText() {
  return window.document.body.textContent ?? '';
}
function buttonByText(text: string, scope: ParentNode = window.document): HTMLButtonElement {
  const button = [...scope.querySelectorAll('button')].find(b => (b.textContent ?? '').includes(text)) as HTMLButtonElement | undefined;
  if (!button) throw new Error('未找到按钮: ' + text);
  return button;
}
function clickButton(text: string, scope?: ParentNode) {
  const button = buttonByText(text, scope);
  button.click();
}

async function main() {
  const { createRoot } = await import('react-dom/client');
  const { App } = await import('../src/app/App');
  const root = createRoot(window.document.getElementById('root')!);
  root.render(<App />);
  await sleep(100);

  // 1) 初始订单列表里有“双压样箱专运”，在其卡片内点接单
  const card = [...window.document.querySelectorAll('.order-card')].find(el => (el.textContent ?? '').includes('双压样箱专运'));
  expect(Boolean(card), '订单列表展示双压样箱专运合同');
  card?.querySelector('button')?.click();
  await sleep(50);
  expect(bodyText().includes('双压样箱专运') && Boolean(window.document.querySelector('.active-order')), '接单后进入执行中订单');

  // 2) 一键载入顺序陷阱：装齐两只样箱 + 共罐先高压
  clickButton('一键载入顺序陷阱示例');
  await sleep(80);
  const textAfterTrap = bodyText();
  expect(textAfterTrap.includes('总气量与另一顺序完全相同'), '陷阱方案横幅说明顺序导致失败');
  expect(textAfterTrap.includes('1/2 箱可签收'), '报价行显示陷阱方案仅 1/2 箱可签收');
  expect(textAfterTrap.includes('预计 1 箱读数不符 · 无法签收'), '订单行同步显示预计一箱无法签收');
  expect(textAfterTrap.includes('压力读数不符 · 样箱无法签收'), '机动面板预测结果为压力不符');
  const loadedRows = [...window.document.querySelectorAll('.cargo-row.loaded')].map(el => el.textContent ?? '');
  expect(loadedRows.some(t => t.includes('低压样箱')) && loadedRows.some(t => t.includes('高压样箱')), '两只压力样箱已装载');

  // 3) 切换到可行顺序（先调低压箱）
  clickButton('先调低压箱（富余箱先给罐补气）');
  await sleep(80);
  expect(bodyText().includes('两箱读数均在容差内'), '切换可行顺序后横幅转为双箱合格');
  expect(bodyText().includes('已签收'), '机动面板预测结果转为已签收');

  // 4) 再试独立等压开关，确认报价与订单联动
  clickButton('独立等压（关阀保读数）');
  await sleep(80);
  expect(bodyText().includes('两箱读数均在容差内'), '独立等压方案同样双箱合格');
  clickButton('边卸边均压（接同一储气罐）');
  await sleep(50);
  clickButton('先调低压箱 · 可行顺序');
  await sleep(80);
  expect(bodyText().includes('两箱读数均在容差内'), '切回共罐·先低压仍为合格');

  // 5) 执行航程，等待动画结算与回放归档
  clickButton('执行航程');
  const settled = await waitFor(() => bodyText().includes('逐段气账 · 转移 / 泄放 / 剩余质量'), 30000, '航程结算后回放气账');
  expect(settled, '航程动画结束并生成带气账的回放');
  await sleep(200);
  const finalText = bodyText();
  expect(finalText.includes('1480 CR'), '结算到账 1480 CR', (finalText.match(/(\d+)\s*CR/) ?? [])[0] ?? '');
  expect(finalText.includes('上一航程 已签收'), '订单面板显示上一航程已签收');
  expect(finalText.includes('质量守恒'), '回放气账显示质量守恒徽标');
  expect(finalText.includes('气闸开启 · 低压样箱签收') || finalText.includes('双箱读数合格，已签收'), '回放包含签收段/事件');

  // 6) 点击气账段定位回放游标
  const segmentButtons = [...window.document.querySelectorAll('.gas-segment')] as HTMLButtonElement[];
  expect(segmentButtons.length >= 5, '回放列出全部气账段', `${segmentButtons.length} 段`);
  const transferSegment = segmentButtons.find(b => (b.textContent ?? '').includes('储气罐 → 高压样箱'));
  expect(Boolean(transferSegment), '存在“储气罐 → 高压样箱”转移段');
  transferSegment?.click();
  await sleep(80);
  const range = window.document.querySelector('input[aria-label="回放进度"]') as HTMLInputElement | null;
  expect(Boolean(range) && Number(range?.value) > 0, '点击气账段后回放游标跳到该段时刻', range?.value ?? '');
  expect(Boolean(window.document.querySelector('.gas-segment.selected')), '对应气账段高亮');

  // 7) 点击事件列表里的最终 dock 事件也能定位
  const dockEvent = [...window.document.querySelectorAll('.event')].find(b => (b.textContent ?? '').includes('双箱读数合格')) as HTMLButtonElement | undefined;
  expect(Boolean(dockEvent), '事件列表含最终签收事件');
  dockEvent?.click();
  await sleep(50);

  expect(errors.length === 0, '全程无未捕获运行时错误', errors.join(' | '));

  root.unmount();
  if (failures > 0 || errors.length > 0) {
    console.error(`\n💥 DOM 冒烟失败 ${failures} 项，运行时错误 ${errors.length} 个`);
    process.exit(1);
  }
  console.log('\n🎉 jsdom 点击回放测试全部通过');
  process.exit(0);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
