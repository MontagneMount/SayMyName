import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store.js';
import BADGES from '../../../content/badges.json';
import { buildReport } from '../../lib/report.js';
import { t as tr } from '../../i18n/index.js';
import { getPlatform } from '../../platform/index.js';

const api = getPlatform();

function Change({ v, unit = '' }) {
  if (v == null || v === 0) return <span className="report-change flat">{tr('与上期持平')}</span>;
  return (
    <span className={`report-change ${v > 0 ? 'up' : 'down'}`}>
      {v > 0 ? '↑' : '↓'} {Math.abs(v)}
      {unit}
    </span>
  );
}

/** 2.4.5 周报 / 月报：上一个完整周期的学习情况，可导出 PNG 长图 */
export default function ReportCard({ initialKind = 'week', onLoaded } = {}) {
  const notify = useStore((s) => s.notify);
  const [kind, setKind] = useState(initialKind);
  const [r, setR] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    let alive = true;
    Promise.all([
      api.statsDays ? api.statsDays() : {},
      api.badgesGet().catch(() => ({})),
      api.mywordsList({ limit: 10 }).catch(() => []),
    ])
      .then(([days, unlocked, hard]) => {
        if (!alive) return;
        const rep = buildReport({ kind, days, unlocked, badgeDefs: BADGES.badges || [], hardWords: hard });
        setR(rep);
        if (onLoaded) onLoaded(rep);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [kind]);

  async function exportPng(format = 'png') {
    const el = ref.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    try {
      const f = await api.reportPng({
        rect: { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) },
        name: `${kind === 'week' ? tr('周报') : tr('月报')}-${r.from}`,
        format,
      });
      if (f) notify((format === 'pdf' ? tr('已导出 PDF：') : tr('已导出图片：')) + f, 'success');
    } catch (e) {
      notify(e.message || tr('导出失败'), 'error');
    }
  }

  if (!r) return null;
  const t = r.totals;
  return (
    <section className="setting-card report-card" ref={ref}>
      <div className="report-head">
        <h3>
          {kind === 'week' ? tr('上周') : tr('上月')}学习报告 <span className="report-range">{tr(r.label)}</span>
        </h3>
        <div className="seg-tabs">
          <button className={`seg-tab report-week ${kind === 'week' ? 'active' : ''}`} onClick={() => setKind('week')}>
            {tr('周报')}
          </button>
          <button
            className={`seg-tab report-month ${kind === 'month' ? 'active' : ''}`}
            onClick={() => setKind('month')}
          >
            {tr('月报')}
          </button>
        </div>
        <button
          className="btn sm report-png"
          onClick={() => exportPng('png')}
          title={tr('把这张报告存成 PNG 图片（适合分享）')}
        >
          {tr('导出图片')}
        </button>
        <button className="btn sm report-pdf" onClick={() => exportPng('pdf')} title={tr('把这张报告存成 PDF')}>
          {tr('导出 PDF')}
        </button>
      </div>
      {r.empty ? (
        <div className="report-empty">{tr('这个周期没有学习记录。')}</div>
      ) : (
        <>
          <div className="report-grid">
            <div className="report-cell">
              <div className="report-label">{tr('学习时长')}</div>
              <div className="report-value">{tr('{n} 分钟', { n: t.minutes })}</div>
              <Change v={r.change.minutes} unit={tr(' 分钟')} />
            </div>
            <div className="report-cell">
              <div className="report-label">{tr('跟读')}</div>
              <div className="report-value">{tr('{n} 句', { n: t.attempts })}</div>
              <Change v={r.change.attempts} unit={tr(' 句')} />
            </div>
            <div className="report-cell">
              <div className="report-label">{tr('平均分')}</div>
              <div className="report-value">{t.avgScore ?? '—'}</div>
              <Change v={r.change.avgScore} unit={tr(' 分')} />
            </div>
            <div className="report-cell">
              <div className="report-label">{tr('学习天数')}</div>
              <div className="report-value">{tr('{n} 天', { n: t.activeDays })}</div>
              <Change v={r.change.activeDays} unit={tr(' 天')} />
            </div>
            <div className="report-cell">
              <div className="report-label">{tr('背词 / 新词')}</div>
              <div className="report-value">
                {t.reviews} / {t.newWords}
              </div>
            </div>
            <div className="report-cell">
              <div className="report-label">{tr('听写正确率')}</div>
              <div className="report-value">{t.dictationRate == null ? '—' : t.dictationRate + '%'}</div>
            </div>
          </div>
          {r.badges.length > 0 && (
            <div className="report-line report-badges">
              {tr('新解锁徽章：')}
              {r.badges.map((b) => (
                <span key={b.id} className="report-badge">
                  {b.icon} {tr(b.name)}
                </span>
              ))}
            </div>
          )}
          {r.hardWords.length > 0 && (
            <div className="report-line report-hard">
              {tr('当前难词前 10：')}
              {r.hardWords.join(tr('、'))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
