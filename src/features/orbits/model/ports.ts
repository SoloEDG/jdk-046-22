import type { PortId } from '../../../shared/document';

export interface Port {
  id: PortId;
  name: string;
  code: string;
  radius: number;
  period: number;
  phase: number;
  captureRadius: number;
  captureSpeed: number;
  /** 打开气闸前外舱必须调到的港口允许压力（bar） */
  airPressure: number;
  color: string;
}

export const PORTS: readonly Port[] = [
  { id: 'dawn', name: '曙光港', code: 'DAWN', radius: 72, period: 104, phase: 2.8, captureRadius: 4.5, captureSpeed: 2.4, airPressure: 1.0, color: '#72c9ed' },
  { id: 'jade', name: '翡翠站', code: 'JADE', radius: 132, period: 162, phase: -1.2, captureRadius: 5, captureSpeed: 2.7, airPressure: 0.8, color: '#88e2b8' },
  { id: 'ember', name: '余烬港', code: 'EMBER', radius: 184, period: 229, phase: .25, captureRadius: 6, captureSpeed: 2.8, airPressure: 1.2, color: '#f49c86' },
];

export const port = (id: PortId) => PORTS.find(item => item.id === id)!;
