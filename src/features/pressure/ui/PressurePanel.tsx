import { useMemo } from 'react';
import { ArrowLeftRight, Check, FlaskConical, Gauge, Lock, Wind, X } from 'lucide-react';
import type { ActiveOrder, FlightPlan } from '../../../shared/document';
import type { PressureChoice, ShipGas } from '../../../shared/pressure';
import { round } from '../../../shared/geometry';
import { port } from '../../orbits';
import { PRESSURE_BOXES, OUTER_VOLUME, TANK_VOLUME, chamberTotal } from '../model/spec';
import { buildQuotes, quoteForChoice } from '../model/quote';

interface Props {
  order: ActiveOrder | null;
  cargoIds: readonly string[];
  plan: FlightPlan;
  shipGas?: ShipGas;
  locked: boolean;
  onChoice: (choice: PressureChoice) => void;
  onLoadTrap: () => void;
}

const STRATEGY_TITLE: Record<PressureChoice['strategy'], string> = {
  shared: '边卸边均压',
  independent: '独立等压',
};

export function PressurePanel({ order, cargoIds, plan, shipGas, locked, onChoice, onLoadTrap }: Props) {
  const pressureIds = useMemo(
    () => order?.cargoIds.filter(id => Boolean(PRESSURE_BOXES[id])) ?? [],
    [order],
  );
  const quotes = useMemo(
    () => (order && pressureIds.length > 0 ? buildQuotes(order, cargoIds, shipGas) : []),
    [order, pressureIds, cargoIds, shipGas],
  );
  const selected = quotes.length > 0 ? quoteForChoice(quotes, plan.pressure) : null;
  const loadedAll = pressureIds.every(id => cargoIds.includes(id));
  const portPressure = order ? port(order.target).airPressure : 1;
  const failedNames = selected?.run.verdicts.filter(v => !v.ok).map(v => v.name).join('、') ?? '';

  return <section className="panel pressure-panel">
    <div className="panel-head">
      <h2><Gauge size={16} /> 舱压调配 · 报价对比</h2>
      <span className="meta">GAS LOOP</span>
    </div>
    <div className="panel-body">
      {!order || pressureIds.length === 0 ? <>
        <p className="empty">承运需要不同舱压读数的样箱订单后，这里会同时列出「边卸边均压（共罐）」与「独立等压（关阀）」的港停、气量与签收结果。</p>
        <button className="trap-button" disabled={locked} onClick={onLoadTrap}>
          <FlaskConical size={15} /> 载入顺序陷阱航程（曙光港 → 翡翠站 · 双压样箱）
        </button>
      </> : <>
        <div className="chamber-grid">
          {pressureIds.map(id => {
            const spec = PRESSURE_BOXES[id];
            const verdict = selected?.run.verdicts.find(v => v.cargoId === id);
            const loaded = cargoIds.includes(id);
            return <div key={id} className={'chamber-card ' + (verdict?.ok ? 'pass' : verdict ? 'fail' : '')}>
              <div className="chamber-title">
                <span className={'cargo-icon ' + spec.color}><Wind size={13} /></span>
                <strong>{spec.name}</strong>
                <span className="numeric chamber-code">{spec.code}</span>
              </div>
              <div className="chamber-readings numeric">
                <span>要求 <b>{spec.target.toFixed(2)}</b> bar</span>
                <span>封箱 {spec.initialPressure.toFixed(2)}</span>
                <span className={verdict?.ok ? 'text-ok' : 'text-bad'}>
                  调配后 {verdict ? verdict.actual.toFixed(2) : '—'}
                  {verdict && (verdict.ok ? <Check size={12} /> : <X size={12} />)} bar
                </span>
              </div>
              {!loaded && <div className="chamber-warn">货舱未装载该样箱</div>}
            </div>;
          })}
          <div className="chamber-card">
            <div className="chamber-title">
              <span className="cargo-icon mint"><ArrowLeftRight size={13} /></span>
              <strong>共用储气罐</strong>
              <span className="numeric chamber-code">TANK {TANK_VOLUME}u</span>
            </div>
            <div className="chamber-readings numeric">
              <span>末气量 <b>{selected ? selected.run.end.tank.toFixed(1) : '—'}</b> u</span>
              <span>末压 {selected ? (selected.run.end.tank / TANK_VOLUME).toFixed(2) : '—'} bar</span>
            </div>
          </div>
          <div className="chamber-card">
            <div className="chamber-title">
              <span className="cargo-icon blue"><Gauge size={13} /></span>
              <strong>外舱 / 气闸</strong>
              <span className="numeric chamber-code">OUT {OUTER_VOLUME}u</span>
            </div>
            <div className="chamber-readings numeric">
              <span>港口允许 <b>{portPressure.toFixed(2)}</b> bar</span>
              <span>末压 {selected ? (selected.run.end.outer / OUTER_VOLUME).toFixed(2) : '—'} bar</span>
            </div>
          </div>
        </div>

        <div className="strategy-switch" role="group" aria-label="调压策略">
          <button type="button" className={plan.pressure.strategy === 'shared' ? 'active' : ''}
            disabled={locked} onClick={() => onChoice({ ...plan.pressure, strategy: 'shared' })}>
            <ArrowLeftRight size={14} /> 边卸边均压（接同一储气罐）
          </button>
          <button type="button" className={plan.pressure.strategy === 'independent' ? 'active' : ''}
            disabled={locked} onClick={() => onChoice({ ...plan.pressure, strategy: 'independent' })}>
            <Lock size={14} /> 独立等压（关阀保读数）
          </button>
        </div>
        {plan.pressure.strategy === 'shared' && <div className="order-switch" role="group" aria-label="共罐调配顺序">
          <span>调配顺序</span>
          <button type="button" className={plan.pressure.order === 'lowFirst' ? 'active' : ''} disabled={locked}
            onClick={() => onChoice({ ...plan.pressure, order: 'lowFirst' })}>先调低压箱 · 可行顺序</button>
          <button type="button" className={plan.pressure.order === 'highFirst' ? 'active trap' : ''} disabled={locked}
            onClick={() => onChoice({ ...plan.pressure, order: 'highFirst' })}>先调高压箱 · 顺序陷阱</button>
        </div>}

        <div className="quote-list" aria-label="两种策略报价对比">
          {quotes.map(quote => {
            const active = plan.pressure.strategy === quote.choice.strategy && plan.pressure.order === quote.choice.order;
            return <button key={quote.key} type="button"
              className={'quote-row ' + (active ? 'selected' : '') + (quote.allSigned ? ' quote-ok' : ' quote-fail')}
              disabled={locked}
              onClick={() => onChoice({ ...quote.choice })}
              aria-pressed={active}>
              <span className="quote-head">
                <span className="quote-name">{quote.title}<small>{quote.detail}</small></span>
                <span className={'quote-sign ' + (quote.allSigned ? 'ok' : 'bad')}>
                  {quote.allSigned ? <Check size={13} /> : <X size={13} />}
                  {quote.signedCount}/{pressureIds.length} 箱可签收
                </span>
              </span>
              <span className="quote-metrics numeric">
                <span><i>港停时长</i><b>{round(quote.dwell)}</b></span>
                <span><i>转移</i><b>{round(quote.transferred)}u</b></span>
                <span><i>泄放</i><b className={quote.vented > 0 ? 'text-bad' : ''}>{round(quote.vented)}u</b></span>
                <span><i>进气</i><b className={quote.intaked > 0 ? 'text-ok' : ''}>{round(quote.intaked)}u</b></span>
                <span><i>余气</i><b>{round(quote.remainingGasU)}u</b></span>
                <span><i>下航次船重</i><b>{round(quote.nextMassT)}t</b></span>
              </span>
            </button>;
          })}
        </div>

        {selected && <div className={'verdict-banner ' + (selected.allSigned ? 'ok' : 'bad')} aria-live="polite">
          {selected.allSigned
            ? <><Check size={15} /> 当前方案「{STRATEGY_TITLE[plan.pressure.strategy]}{plan.pressure.strategy === 'shared' ? (plan.pressure.order === 'lowFirst' ? '·先低压' : '·先高压') : ''}」两箱读数均在容差内，外舱达标后可开闸签收；泄放余气已计入下一次机动载荷。</>
            : <><X size={15} /> 总气量与另一顺序完全相同，但「{failedNames}」在调配后读数超出容差，开闸卸货时该箱无法签收（航程结果：压力不符，运费为 0）。切换为可行顺序或独立等压即可双箱签收。</>}
        </div>}
        {!loadedAll && <div className="verdict-banner warn">请先在右侧「货舱」装载 {pressureIds.filter(id => !cargoIds.includes(id)).map(id => PRESSURE_BOXES[id].name).join('、')}，否则到港将按货件不齐处理。</div>}
        <button className="trap-button ghost" disabled={locked} onClick={onLoadTrap}>
          <FlaskConical size={14} /> 一键载入顺序陷阱示例
        </button>
        <p className="quote-foot">气账恒等式：期初舱内气量 + 累计进气 = 期末舱内气量 + 累计泄放 + 随箱交接（共 {selected ? round(chamberTotal(selected.run.start)) : '—'} u 起步）。</p>
      </>}
    </div>
  </section>;
}
