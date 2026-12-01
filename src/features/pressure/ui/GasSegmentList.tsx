import { useMemo } from 'react';
import { ShieldCheck, ShieldAlert } from 'lucide-react';
import type { GasRun, GasSegmentKind } from '../../../shared/pressure';
import { formatTime } from '../../../shared/time';
import { activeGasSegment, verifyGasRun } from '../lib/gasPlan';
import { chamberTotal } from '../model/spec';

const KIND_LABEL: Record<GasSegmentKind, string> = {
  transfer: '转移',
  vent: '泄放',
  intake: '进气',
  unload: '签收',
};

export function GasSegmentList({ run, time, onSeek }: {
  run: GasRun;
  time: number;
  onSeek: (time: number) => void;
}) {
  const check = useMemo(() => verifyGasRun(run), [run]);
  const active = activeGasSegment(run, time);
  return <div className="gas-ledger">
    <div className="gas-ledger-head">
      <span>逐段气账 · 转移 / 泄放 / 剩余质量</span>
      <span className={check.ok ? 'ledger-badge ok' : 'ledger-badge bad'}>
        {check.ok ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
        {check.ok ? '质量守恒' : '账本异常'}
      </span>
    </div>
    <div className="gas-segment-list">
      {run.segments.map(segment => (
        <button
          key={segment.index}
          type="button"
          className={'gas-segment kind-' + segment.kind + (active?.index === segment.index ? ' selected' : '')}
          onClick={() => onSeek(segment.end)}
          title={'跳转到 ' + formatTime(segment.end) + ' · ' + segment.label}
        >
          <span className="gas-seg-top">
            <span className="numeric gas-time">{formatTime(segment.end)}</span>
            <span className="gas-kind">{KIND_LABEL[segment.kind]}</span>
            <span className="gas-label">{segment.label}</span>
            <span className="numeric gas-amount">{segment.amount.toFixed(1)} u</span>
          </span>
          <span className="gas-seg-ledger numeric">
            低箱 {segment.after.sampleLP.toFixed(1)} · 高箱 {segment.after.sampleHP.toFixed(1)} ·
            罐 {segment.after.tank.toFixed(1)} · 外舱 {segment.after.outer.toFixed(1)}
          </span>
        </button>
      ))}
    </div>
    <div className="gas-ledger-total numeric">
      累计泄放 {run.end.vented.toFixed(1)} · 进气 {run.end.intaked.toFixed(1)} ·
      随箱交接 {run.end.handed.toFixed(1)} · 舱内剩余 {chamberTotal(run.end).toFixed(1)} u
    </div>
    {!check.ok && <pre className="ledger-errors">{check.errors.join('\n')}</pre>}
  </div>;
}
