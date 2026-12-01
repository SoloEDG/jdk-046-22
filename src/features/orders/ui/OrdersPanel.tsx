import { ClipboardList, Gauge } from 'lucide-react';
import type { ActiveOrder, Contract, FlightResult, PortId } from '../../../shared/document';
import type { GasRun, PressureChoice } from '../../../shared/pressure';
import { CONTRACTS } from '../model/contracts';
import { RESULT_LABEL } from '../model/settlement';
import { CurrentOrder, OrderCard } from './OrderCard';

interface Props {
  active: ActiveOrder | null;
  port: PortId;
  locked: boolean;
  last: FlightResult | undefined;
  pressureChoice?: PressureChoice;
  gasRun?: GasRun | null;
  onAccept: (contract: Contract) => void;
  onCancel: () => void;
}

export function OrdersPanel({ active, port, locked, last, pressureChoice, gasRun, onAccept, onCancel }: Props) {
  const pressureOrder = Boolean(active?.cargoIds.some(id => id === 'sampleLP' || id === 'sampleHP'));
  return <section className="panel">
    <div className="panel-head"><h2><ClipboardList size={16} /> 运输订单</h2><span className="meta">{active ? '执行中' : '可接单'}</span></div>
    <div className="panel-body orders-list">
      {active ? <>
        <CurrentOrder order={active} onCancel={locked ? undefined : onCancel} />
        {pressureOrder && pressureChoice && <PressureOrderLine choice={pressureChoice} run={gasRun ?? null} />}
      </> :
        CONTRACTS.filter(item => item.origin === port).map(item =>
          <OrderCard key={item.id} contract={item} onAccept={() => onAccept(item)} />)}
      {last && <div className="last-result">上一航程 <strong>{RESULT_LABEL[last]}</strong></div>}
    </div>
  </section>;
}

function PressureOrderLine({ choice, run }: { choice: PressureChoice; run: GasRun | null }) {
  const strategyLabel = choice.strategy === 'shared'
    ? '边卸边均压（共罐）· ' + (choice.order === 'lowFirst' ? '先调低压箱' : '先调高压箱')
    : '独立等压（关阀）';
  const verdict = run
    ? run.bothSigned
      ? <span className="text-ok">预计双箱读数合格 · 可签收</span>
      : <span className="text-bad">预计 {run.failedIds.length} 箱读数不符 · 无法签收</span>
    : <span className="meta">选择调压方案后生成气账</span>;
  return <div className="order-pressure-line">
    <Gauge size={13} />
    <span><b>{strategyLabel}</b>{verdict}</span>
  </div>;
}
