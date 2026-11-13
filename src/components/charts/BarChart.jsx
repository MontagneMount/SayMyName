import React from 'react';
import useWidth from './useWidth.js';
import { t as tr } from '../../i18n/index.js';

/**
 * 轻量柱状图（纯 SVG，颜色走 CSS 变量）。
 * data: [{ label, value }]；highlight 为要加重显示的下标（一般是今天）。
 */
export default function BarChart({
  data = [],
  height = 140,
  unit = '',
  highlight = -1,
  ariaLabel = '柱状图',
  className = '',
}) {
  const [boxRef, W] = useWidth(320);
  const H = height;
  const pad = { l: 26, r: 6, t: 10, b: 18 };
  const maxV = Math.max(1, ...data.map((d) => d.value || 0));
  const nice = niceMax(maxV);
  const bw = (W - pad.l - pad.r) / Math.max(1, data.length);
  const y = (v) => pad.t + (1 - v / nice) * (H - pad.t - pad.b);
  const ticks = [0, Math.round(nice / 2), nice];
  if (!data.some((d) => d.value))
    return (
      <div ref={boxRef} className={`chart-empty ${className}`}>
        {tr('还没有数据')}
      </div>
    );
  return (
    <div ref={boxRef} className="chart-box">
      <svg
        className={`bar-chart ${className}`}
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
        {data.map((d, i) =>
          d.value ? (
            <rect
              key={i}
              className={`bc-bar ${i === highlight ? 'on' : ''}`}
              x={pad.l + i * bw + bw * 0.15}
              width={bw * 0.7}
              y={y(d.value)}
              height={Math.max(0.5, y(0) - y(d.value))}
              rx={Math.min(2, bw * 0.2)}
            >
              <title>{`${d.label}：${d.value}${unit}`}</title>
            </rect>
          ) : null,
        )}
        {data.length ? (
          <>
            <text className="lc-tick" x={pad.l} y={H - 4} textAnchor="start">
              {data[0].label}
            </text>
            <text className="lc-tick" x={W - pad.r} y={H - 4} textAnchor="end">
              {data[data.length - 1].label}
            </text>
          </>
        ) : null}
      </svg>
    </div>
  );
}

function niceMax(v) {
  if (v <= 5) return 5;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
