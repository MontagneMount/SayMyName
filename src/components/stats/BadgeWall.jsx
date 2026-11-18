import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store.js';
import BADGES from '../../../content/badges.json';
import { buildMetrics, evaluateBadges, newlyUnlocked } from '../../lib/badges.js';
import { dayKey } from '../../lib/streak.js';
import { t as tr } from '../../i18n/index.js';
import { getPlatform } from '../../platform/index.js';

const api = getPlatform();
const DEFS = BADGES.badges || [];

async function loadMetrics(settings) {
  const [summary, days] = await Promise.all([api.statsSummary(30), api.statsDays ? api.statsDays() : {}]);
  return buildMetrics({ summary, days, settings, today: dayKey(new Date()) });
}

/** 2.4.4：后台检查新解锁的徽章（启动时、学习进度变化时，最多 20 秒一次），解锁时弹提示 */
export function BadgeWatcher() {
  const notify = useStore((s) => s.notify);
  const settingsRef = useRef(null);
  settingsRef.current = useStore((s) => s.settings);
  useEffect(() => {
    let last = 0;
    let timer = null;
    let alive = true;
    async function check() {
      last = Date.now();
      try {
        const [metrics, unlocked] = await Promise.all([loadMetrics(settingsRef.current || {}), api.badgesGet()]);
        const fresh = newlyUnlocked(DEFS, metrics, unlocked);
        if (!fresh.length || !alive) return;
        await api.badgesUnlock(fresh.map((d) => d.id));
        for (const d of fresh.slice(0, 3))
          notify(tr('解锁徽章 {i} {n}：{d}', { i: d.icon, n: tr(d.name), d: tr(d.desc) }), 'success');
        if (fresh.length > 3) notify(tr('另外还解锁了 {n} 个徽章，去学习统计看看', { n: fresh.length - 3 }), 'success');
        window.dispatchEvent(new CustomEvent('badges-changed'));
      } catch (_) {}
    }
    const soon = () => {
      if (timer) return;
      timer = setTimeout(
        () => {
          timer = null;
          check();
        },
        Math.max(0, 20000 - (Date.now() - last)),
      );
    };
    const t0 = setTimeout(check, 3000);
    const off = api.onProgress((d) => d && d.type === 'goal-progress' && soon());
    return () => {
      alive = false;
      clearTimeout(t0);
      if (timer) clearTimeout(timer);
      off && off();
    };
  }, []);
  return null;
}

/** 徽章墙（学习统计页） */
export default function BadgeWall() {
  const settings = useStore((s) => s.settings) || {};
  const [list, setList] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      Promise.all([loadMetrics(settings), api.badgesGet()])
        .then(([m, u]) => alive && setList(evaluateBadges(DEFS, m, u)))
        .catch(() => {});
    load();
    window.addEventListener('badges-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('badges-changed', load);
    };
  }, []);
  if (!list) return null;
  const got = list.filter((b) => b.unlocked).length;
  return (
    <section className="setting-card badge-wall">
      <div className="badge-head">
        <h3>{tr('成就徽章')}</h3>
        <span className="badge-count">
          {tr('已解锁')} <b>{got}</b> / {list.length}
        </span>
      </div>
      <div className="badge-grid">
        {list.map((b) => (
          <div
            key={b.id}
            className={`badge-item ${b.unlocked ? 'on' : 'off'}`}
            title={
              b.unlocked
                ? `${tr(b.desc)}${b.unlockedAt ? '\n' + tr('解锁于 {d}', { d: b.unlockedAt.slice(0, 10) }) : ''}`
                : `${tr(b.desc)}\n${tr('当前 {a} / {b}', { a: b.current, b: b.rule.value })}`
            }
          >
            <div className="badge-icon">{b.icon}</div>
            <div className="badge-name">{tr(b.name)}</div>
            {!b.unlocked && (
              <div className="badge-bar">
                <i style={{ width: `${Math.round(b.progress * 100)}%` }} />
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
