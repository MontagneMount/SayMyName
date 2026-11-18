import React from 'react';
import useWidth from './useWidth.js';
import { t as tr } from '../../i18n/index.js';

/**
 * 轻量折线图（纯 SVG，不引第三方库，颜色全部走 CSS 变量，明暗主题自动适配）。
 * data: [{ label: string, value: number }]；value 为 null 的点不画。
 */
export default function LineChart({
  data = [],
  height = 120,
  min = 0,
  max = 100,
  unit = '',
  className = '',
  ariaLabel = '折线图',
}) {
  const [boxRef, W] = useWidth(320);
  const H = height;
  const pad = { l: 26, r: 8, t: 10, b: 18 };
  const pts = data.map((d, i) => ({ ...d, i })).filter((d) => d.value != null && Number.isFinite(d.value));
  if (!pts.length)
    return (
      <div ref={boxRef} className={`chart-empty ${className}`}>
        {tr('还没有数据')}
      </div>
    );
  const n = Math.max(1, data.length - 1);
  const x = (i) => pad.l + (data.length === 1 ? (W - pad.l - pad.r) / 2 : (i / n) * (W - pad.l - pad.r));
  const y = (v) => pad.t + (1 - (Math.min(max, Math.max(min, v)) - min) / (max - min || 1)) * (H - pad.t - pad.b);
  const line = pts.map((p) => `${x(p.i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const area = `${x(pts[0].i).toFixed(1)},${y(min)} ${line} ${x(pts[pts.length - 1].i).toFixed(1)},${y(min)}`;
  const ticks = [min, Math.round((min + max) / 2), max];
  const first = data[0];
  const last = data[data.length - 1];
  return (
    <div ref={boxRef} className="chart-box">
      <svg
        className={`line-chart ${className}`}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={tr(ariaLabel)}
        width={W}
        height={H}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line className="lc-grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text className="lc-tick" x={pad.l - 4} y={y(t) + 3} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {pts.length > 1 ? <polygon className="lc-area" points={area} /> : null}
        {pts.length > 1 ? <polyline className="lc-line" points={line} fill="none" /> : null}
        {pts.map((p) => (
          <circle key={p.i} className="lc-dot" cx={x(p.i)} cy={y(p.value)} r={pts.length > 30 ? 1.6 : 2.6}>
            <title>{`${p.label}：${p.value}${unit}`}</title>
          </circle>
        ))}
        {first ? (
          <text className="lc-tick" x={pad.l} y={H - 4} textAnchor="start">
            {first.label}
          </text>
        ) : null}
        {last && data.length > 1 ? (
          <text className="lc-tick" x={W - pad.r} y={H - 4} textAnchor="end">
            {last.label}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
