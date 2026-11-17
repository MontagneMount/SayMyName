import React, { useEffect, useState } from 'react';
import { useStore } from '../store.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

const api = getPlatform();
const R = 9;
const C = 2 * Math.PI * R;

/** 2.4.3 顶栏今日目标进度环 + 考试倒计时；点一下进学习统计 */
export default function GoalRing() {
  const settings = useStore((s) => s.settings);
  const notify = useStore((s) => s.notify);
  const [p, setP] = useState(null);

  useEffect(() => {
    let alive = true;
    api
      .goalsProgress()
      .then((r) => alive && setP(r))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [settings && JSON.stringify(settings.dailyGoals), settings && settings.examDate, settings && settings.examName]);

  useEffect(
    () =>
      api.onProgress((d) => {
        if (d && d.type === 'reminder-open') return useStore.getState().setView('stats');
        if (!d || d.type !== 'goal-progress') return;
        setP((old) => ({ ...(old || {}), ...d }));
        if (d.reachedNow) notify(tr('今日目标全部达成，继续保持！'), 'success');
      }),
    [],
  );

  if (!p) return null;
  const hasGoals = p.items && p.items.length > 0;
  const pct = Math.round((p.ratio || 0) * 100);
  const tip = hasGoals
    ? tr('今日目标') +
      '\n' +
      p.items.map((x) => `${tr(x.label)} ${x.value}/${x.target} ${tr(x.unit)}${x.done ? ' ✓' : ''}`).join('\n')
    : tr('还没设每日目标（设置 → 一、学习与跟读）');
  return (
    <>
      {p.examDays != null && (
        <span className="exam-countdown" title={tr('考试日期 {a}', { a: settings.examDate })}>
          {tr('距{a}', { a: p.examName || tr('考试') })} <b>{p.examDays}</b> {tr('天')}
        </span>
      )}
      {hasGoals && (
        <button
          className={`goal-ring ${p.done ? 'done' : ''}`}
          title={tip}
          onClick={() => useStore.getState().setView('stats')}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <circle className="goal-ring-bg" cx="12" cy="12" r={R} />
            <circle
              className="goal-ring-fg"
              cx="12"
              cy="12"
              r={R}
              strokeDasharray={C}
              strokeDashoffset={C * (1 - (p.ratio || 0))}
              transform="rotate(-90 12 12)"
            />
          </svg>
          <span className="goal-ring-pct">{pct}%</span>
        </button>
      )}
    </>
  );
}
