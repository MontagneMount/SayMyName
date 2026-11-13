/**
 * 2.4.5 周报 / 月报（第一步）：从每日汇总算出上一周期（上周一–周日 / 上个月）的报告，并和再前一个周期比较。纯函数。
 */
const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 上一个完整周期的起止日期（含两端）；offset=1 表示再往前一个 */
export function periodRange(kind, now = new Date(), offset = 0) {
  if (kind === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1 - offset, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - offset, 0);
    return { from: key(start), to: key(end), label: `${start.getFullYear()} 年 ${start.getMonth() + 1} 月` };
  }
  const dow = (now.getDay() + 6) % 7; // 周一 = 0
  const thisMon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow);
  const start = new Date(thisMon.getFullYear(), thisMon.getMonth(), thisMon.getDate() - 7 * (offset + 1));
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  return {
    from: key(start),
    to: key(end),
    label: `${start.getMonth() + 1}/${start.getDate()}–${end.getMonth() + 1}/${end.getDate()}`,
  };
}

function sumRange(days, from, to) {
  const t = {
    minutes: 0,
    seconds: 0,
    attempts: 0,
    scoreSum: 0,
    reviews: 0,
    newWords: 0,
    dictation: 0,
    dictationOk: 0,
    retells: 0,
    drills: 0,
    activeDays: 0,
  };
  for (const [k, v] of Object.entries(days || {})) {
    if (k < from || k > to) continue;
    for (const f of Object.keys(t)) if (f !== 'activeDays' && f !== 'minutes') t[f] += Number(v[f]) || 0;
    if ((v.seconds || 0) >= 60 || v.attempts || v.reviews || v.dictation || v.retells || v.drills) t.activeDays++;
  }
  t.minutes = Math.round(t.seconds / 60);
  t.avgScore = t.attempts ? Math.round(t.scoreSum / t.attempts) : null;
  t.dictationRate = t.dictation ? Math.round((t.dictationOk / t.dictation) * 100) : null;
  return t;
}

const delta = (a, b) => (a == null || b == null ? null : a - b);

/**
 * @param days stats:days 的结果（日期 → 当日汇总）
 * @param unlocked badges:get 的结果（id → 解锁时间），用来列出本周期新解锁的徽章
 * @param hardWords mywords:list 的结果（按热度），取前 10
 */
export function buildReport({
  kind = 'week',
  days = {},
  now = new Date(),
  unlocked = {},
  badgeDefs = [],
  hardWords = [],
} = {}) {
  const cur = periodRange(kind, now, 0);
  const prev = periodRange(kind, now, 1);
  const a = sumRange(days, cur.from, cur.to);
  const b = sumRange(days, prev.from, prev.to);
  const badges = badgeDefs.filter((d) => {
    const at = unlocked[d.id];
    if (!at) return false;
    const k = key(new Date(at));
    return k >= cur.from && k <= cur.to;
  });
  return {
    kind,
    ...cur,
    totals: a,
    prev: b,
    change: {
      minutes: delta(a.minutes, b.minutes),
      attempts: delta(a.attempts, b.attempts),
      avgScore: delta(a.avgScore, b.avgScore),
      activeDays: delta(a.activeDays, b.activeDays),
    },
    badges,
    hardWords: (hardWords || []).slice(0, 10).map((w) => w.word),
    empty: a.activeDays === 0,
  };
}

/**
 * 2.4.5 自动弹出：每月 1 号弹上月月报（优先），每周一弹上周周报；同一个周期只弹一次。
 * @returns {{ kind: 'week'|'month', id: string } | null}  id 形如 week:2026-11-02 / month:2026-10-01
 */
export function dueReport(now = new Date(), lastShown = '', enabled = true) {
  if (!enabled) return null;
  const pick = now.getDate() === 1 ? 'month' : now.getDay() === 1 ? 'week' : null;
  if (!pick) return null;
  const id = `${pick}:${periodRange(pick, now, 0).from}`;
  return id === lastShown ? null : { kind: pick, id };
}
