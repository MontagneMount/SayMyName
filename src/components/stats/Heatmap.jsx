import React from 'react';
import useWidth from '../charts/useWidth.js';
import { addDays, levelOf, parseDay } from '../../lib/streak.js';
import { t as tr } from '../../i18n/index.js';

const WEEKS = 53;
const WD = ['一', '', '三', '', '五', '', '日'];
const LEVEL_TEXT = ['没学', '学了一点', '快达标', '已打卡', '超额完成'];

/**
 * 近一年打卡热力图（规划 2.4.2）：53 列（周）× 7 行（周一到周日），颜色深浅表示当天的学习量。
 * 纯 SVG，颜色走 CSS 变量（.hm-l0 … .hm-l4），明暗主题自动适配。
 */
export default function Heatmap({ days = {}, today, rule, frozen = [] }) {
  const [boxRef, W] = useWidth(720);
  const left = 22;
  const top = 16;
  const gap = 3;
  const cell = Math.max(6, Math.min(14, Math.floor((W - left) / WEEKS) - gap));
  const step = cell + gap;
  const H = top + step * 7;
  const frozenSet = new Set(frozen);

  // 最后一列是本周（周一开始），往前推 52 周
  const t = parseDay(today);
  const wd = (t.getDay() + 6) % 7; // 周一 = 0
  const start = addDays(today, -wd - (WEEKS - 1) * 7);
  const cells = [];
  const months = [];
  for (let w = 0; w < WEEKS; w++) {
    for (let r = 0; r < 7; r++) {
      const d = addDays(start, w * 7 + r);
      if (d > today) continue;
      if (r === 0 && d.slice(8) <= '07') months.push({ w, label: tr('{m}月', { m: Number(d.slice(5, 7)) }) });
      const v = days[d];
      const lv = levelOf(v, rule);
      cells.push({ d, w, r, lv, frozen: frozenSet.has(d), v });
    }
  }

  return (
    <div ref={boxRef} className="heatmap-box">
      <svg className="heatmap" width={left + step * WEEKS} height={H} role="img" aria-label={tr('近一年打卡热力图')}>
        {months.map((m) => (
          <text key={m.w} className="hm-label" x={left + m.w * step} y={10}>
            {tr(m.label)}
          </text>
        ))}
        {WD.map((l, r) =>
          l ? (
            <text key={r} className="hm-label" x={0} y={top + r * step + cell - 1}>
              {tr(l)}
            </text>
          ) : null,
        )}
        {cells.map((c) => (
          <rect
            key={c.d}
            className={`hm-cell hm-l${c.lv} ${c.frozen ? 'hm-frozen' : ''} ${c.d === today ? 'hm-today' : ''}`}
            x={left + c.w * step}
            y={top + c.r * step}
            width={cell}
            height={cell}
            rx={2}
            data-day={c.d}
          >
            <title>{tip(c)}</title>
          </rect>
        ))}
      </svg>
      <div className="hm-legend">
        <span>{tr('少')}</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <i key={l} className={`hm-l${l}`} title={LEVEL_TEXT[l]} />
        ))}
        <span>{tr('多')}</span>
        <i className="hm-l0 hm-frozen" />
        <span>{tr('补签')}</span>
      </div>
    </div>
  );
}

function tip(c) {
  const d = parseDay(c.d);
  const head = tr('{m}月{d}日', { m: d.getMonth() + 1, d: d.getDate() });
  if (c.frozen) return tr('{h}：用了补签卡', { h: head });
  if (!c.v) return tr('{h}：没有学习记录', { h: head });
  const parts = [];
  if (c.v.minutes) parts.push(tr('学习 {n} 分钟', { n: c.v.minutes }));
  if (c.v.attempts) parts.push(tr('跟读 {n} 次', { n: c.v.attempts }));
  if (c.v.reviews) parts.push(tr('复习 {n} 个词', { n: c.v.reviews }));
  return `${head}: ${parts.join(tr('，')) || tr('没有学习记录')} (${tr(LEVEL_TEXT[c.lv])})`;
}
