import React, { useCallback, useEffect, useState } from 'react';
import BarChart from './charts/BarChart.jsx';
import LineChart from './charts/LineChart.jsx';
import Heatmap from './stats/Heatmap.jsx';
import { useStore } from '../store.js';
import { computeStreak, dayKey, ruleFromSettings } from '../lib/streak.js';
import BadgeWall from './stats/BadgeWall.jsx';
import ReportCard from './stats/ReportCard.jsx';
import { t as tr } from '../i18n/index.js';

const RANGES = [7, 30, 90];
const SRS_PARTS = [
  { key: 'new', label: '未学', cls: 'p-new' },
  { key: 'learning', label: '学习中', cls: 'p-learning' },
  { key: 'relearning', label: '重学', cls: 'p-relearning' },
  { key: 'review', label: '复习中', cls: 'p-review' },
];

const shortDay = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} 小时 ${m % 60} 分` : `${m} 分钟`);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

/** 学习统计页（规划 2.4.1）：今天、近 N 天的学习时长 / 跟读分数 / 复习量，以及生词本的记忆状态 */
export default function StatsView() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [allDays, setAllDays] = useState({});
  const settings = useStore((s) => s.settings) || {};

  const load = useCallback(() => {
    if (window.api.statsDays)
      window.api
        .statsDays()
        .then(setAllDays)
        .catch(() => {});
    window.api
      .statsSummary(days)
      .then((d) => {
        setData(d);
        setErr('');
      })
      .catch((e) => setErr(String((e && e.message) || e)));
  }, [days]);

  useEffect(() => {
    load();
    const id = setInterval(load, 60 * 1000);
    return () => clearInterval(id);
  }, [load]);

  if (err)
    return (
      <div className="stats-wrap">
        <div className="card-note">统计加载失败：{err}</div>
      </div>
    );
  if (!data)
    return (
      <div className="stats-wrap">
        <div className="chart-empty">{tr('正在统计…')}</div>
      </div>
    );

  const { today, daily, totals, vocab, activeDays } = data;
  const sumRange = daily.reduce(
    (a, d) => ({
      minutes: a.minutes + d.minutes,
      attempts: a.attempts + d.attempts,
      reviews: a.reviews + d.reviews,
      dictation: a.dictation + d.dictation,
    }),
    { minutes: 0, attempts: 0, reviews: 0, dictation: 0 },
  );
  const srsTotal = vocab ? vocab.total : 0;
  const today_ = dayKey(new Date());
  const rule = ruleFromSettings(settings);
  const streak = computeStreak(allDays, { today: today_, rule, freezePerMonth: settings.streakFreezePerMonth ?? 1 });
  const UNIT = { minutes: '分钟', attempts: '句跟读', reviews: '个单词复习' };

  return (
    <div className="stats-wrap">
      <div className="stats-inner">
        <div className="stats-head">
          <h2>{tr('学习统计')}</h2>
          <div className="mode-switch stats-range" role="group" aria-label={tr('统计范围')}>
            {RANGES.map((r) => (
              <button key={r} className={`mode-btn ${days === r ? 'on' : ''}`} onClick={() => setDays(r)}>
                近 {r} 天
              </button>
            ))}
          </div>
        </div>

        <div className="stat-cards">
          <StatCard
            label={tr('今天学习')}
            value={fmtMin(today.minutes)}
            sub={`近 ${days} 天共 ${fmtMin(sumRange.minutes)}`}
          />
          <StatCard
            label={tr('今天跟读')}
            value={`${today.attempts} 次`}
            sub={today.avgScore != null ? `平均 ${today.avgScore} 分` : '还没跟读'}
          />
          <StatCard
            label={tr('今天复习单词')}
            value={`${today.reviews} 个`}
            sub={`其中新词 ${today.newWords} 个，忘记 ${today.again} 次`}
          />
          <StatCard
            label={tr('今天听写')}
            value={`${today.dictation} 题`}
            sub={today.dictation ? `正确率 ${pct(today.dictationOk, today.dictation)}%` : '还没听写'}
          />
        </div>

        <section className="setting-card streak-card">
          <div className="streak-head">
            <div className="streak-nums">
              <div>
                <div className="stat-label">{tr('当前连续打卡')}</div>
                <div className="stat-value streak-current">{streak.current} 天</div>
              </div>
              <div>
                <div className="stat-label">{tr('最长连续')}</div>
                <div className="stat-value">{streak.longest} 天</div>
              </div>
              <div>
                <div className="stat-label">{tr('累计打卡')}</div>
                <div className="stat-value">{streak.checked} 天</div>
              </div>
            </div>
            <div className={`streak-today ${streak.todayDone ? 'done' : ''}`}>
              {streak.todayDone
                ? '今天已打卡 ✓'
                : `今天还差：${streak.remaining.map((r) => `${r.left} ${UNIT[r.key]}`).join(' 或 ') || '—'}`}
            </div>
          </div>
          <Heatmap days={allDays} today={today_} rule={rule} frozen={streak.frozen} />
          <p className="setting-desc streak-rule">
            {tr('打卡标准：')}
            {[
              rule.minutes && `学习满 ${rule.minutes} 分钟`,
              rule.attempts && `跟读满 ${rule.attempts} 句`,
              rule.reviews && `复习满 ${rule.reviews} 个单词`,
            ]
              .filter(Boolean)
              .join('，或')}
            ；每月 {settings.streakFreezePerMonth ?? 1} 张补签卡，漏一天自动补上。可以在「设置」里改。
          </p>
        </section>

        <ReportCard />

        <BadgeWall />

        <section className="setting-card">
          <h3>{tr('每天学习时长（分钟）')}</h3>
          <p className="setting-desc">{tr('有键盘鼠标操作或正在播放时才计时，离开超过 2 分钟的时间不算。')}</p>
          <BarChart
            data={daily.map((d) => ({ label: shortDay(d.day), value: d.minutes }))}
            unit=" 分钟"
            highlight={daily.length - 1}
            ariaLabel="每天学习时长"
          />
        </section>

        <div className="stats-two">
          <section className="setting-card">
            <h3>{tr('跟读平均分')}</h3>
            <p className="setting-desc">
              近 {days} 天跟读 {sumRange.attempts} 次。
            </p>
            <LineChart
              data={daily.map((d) => ({ label: shortDay(d.day), value: d.avgScore }))}
              unit=" 分"
              ariaLabel="每天跟读平均分"
            />
          </section>
          <section className="setting-card">
            <h3>{tr('每天复习单词')}</h3>
            <p className="setting-desc">
              近 {days} 天复习 {sumRange.reviews} 次，听写 {sumRange.dictation} 题。
            </p>
            <BarChart
              data={daily.map((d) => ({ label: shortDay(d.day), value: d.reviews }))}
              unit=" 个"
              highlight={daily.length - 1}
              ariaLabel="每天复习单词数"
            />
          </section>
        </div>

        <section className="setting-card">
          <h3>{tr('生词本记忆状态')}</h3>
          {srsTotal ? (
            <>
              <div className="srs-bar" role="img" aria-label={tr('生词本记忆状态分布')}>
                {SRS_PARTS.map((p) =>
                  vocab[p.key] ? (
                    <span
                      key={p.key}
                      className={p.cls}
                      style={{ flex: vocab[p.key] }}
                      title={`${p.label} ${vocab[p.key]}`}
                    />
                  ) : null,
                )}
              </div>
              <div className="srs-legend">
                {SRS_PARTS.map((p) => (
                  <span key={p.key}>
                    <i className={p.cls} />
                    {p.label} {vocab[p.key] || 0}
                  </span>
                ))}
                <span className="srs-legend-sep">已掌握 {vocab.mastered}（稳定度 ≥ 21 天）</span>
                <span>今天还要复习 {vocab.dueToday}</span>
              </div>
            </>
          ) : (
            <div className="chart-empty">{tr('生词本还是空的')}</div>
          )}
        </section>

        <div className="stats-foot">
          累计：学习 {fmtMin(totals.minutes)} · 跟读 {totals.attempts} 次 · 复习单词 {totals.reviews} 次 · 听写{' '}
          {totals.dictation} 题 · 导入素材 {totals.imports} 篇{totals.retells ? ` · 复述 ${totals.retells} 次` : ''}
          {totals.drills
            ? ` · 发音对比练习 ${totals.drills} 题（正确 ${Math.round((totals.drillsOk / totals.drills) * 100)}%）`
            : ''}{' '}
          · 有学习记录的天数 {activeDays}
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, sub }) {
  return (
    <div className="stat-card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      <div className="stat-sub">{sub}</div>
    </div>
  );
}
