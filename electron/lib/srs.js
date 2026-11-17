/**
 * 间隔重复（规划 2.3.1）：封装 ts-fsrs（MIT），卡片状态存在生词本每个词的 fsrs 字段里。
 * 评级：不认识 → Again(1)；认识但拼错 → Hard(2)；认识且拼对 → Good(3)；太简单 → Easy(4)。
 */
const { fsrs, generatorParameters, createEmptyCard, Rating, State } = require('ts-fsrs');

const RATING = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy };
const STATE_NAME = {
  [State.New]: 'new',
  [State.Learning]: 'learning',
  [State.Review]: 'review',
  [State.Relearning]: 'relearning',
};
/** 稳定度达到 21 天就算“已掌握”（和 Anki 的 mature 卡一致） */
const MASTERED_STABILITY = 21;

function makeScheduler({ retention = 0.9 } = {}) {
  const r = Math.min(0.97, Math.max(0.7, Number(retention) || 0.9));
  return fsrs(generatorParameters({ request_retention: r, enable_fuzz: true, enable_short_term: true }));
}

/** 本地时区的 YYYY-MM-DD（你在 UTC+8，日期分界按本地时间） */
function localDay(d = new Date()) {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
}

function toRating(r) {
  if (typeof r === 'number' && r >= 1 && r <= 4) return r;
  const k = String(r || '').toLowerCase();
  if (!RATING[k]) throw new Error('未知评级：' + r);
  return RATING[k];
}

/** 存盘格式 → ts-fsrs 的 Card（日期字段变回 Date） */
function deserialize(f) {
  if (!f) return null;
  return {
    ...f,
    due: new Date(f.due),
    last_review: f.last_review ? new Date(f.last_review) : undefined,
  };
}

function serialize(card, extra = {}) {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days || 0,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps || 0,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? new Date(card.last_review).toISOString() : null,
    ...extra,
  };
}

/** 老数据（只有 wrong / correct / seen）一律当新卡，但老字段原样保留 */
function cardOf(entry, now = new Date()) {
  return deserialize(entry && entry.fsrs) || createEmptyCard(now);
}

/**
 * 复习一次，返回要写回生词本的字段：{ fsrs, fsrsPrev, log }。
 * fsrsPrev 是这次复习前的状态，用来支持“改判”（拼对后再点“太简单”）。
 */
function review(entry, rating, { now = new Date(), retention } = {}) {
  const sched = makeScheduler({ retention });
  const before = cardOf(entry, now);
  const r = toRating(rating);
  const { card, log } = sched.next(before, now, r);
  const introducedAt = (entry && entry.fsrs && entry.fsrs.introducedAt) || localDay(now);
  return {
    fsrs: serialize(card, { introducedAt }),
    fsrsPrev: entry && entry.fsrs ? entry.fsrs : null,
    log: {
      word: entry && entry.word,
      rating: r,
      state: log.state,
      due: card.due.toISOString(),
      stability: card.stability,
      at: now.toISOString(),
    },
  };
}

/** 改判：用复习前的状态重新按新评级算一次 */
function regrade(entry, rating, opts = {}) {
  const base = { ...entry, fsrs: entry.fsrsPrev || null };
  return review(base, rating, opts);
}

const isNew = (e) => !e.fsrs || e.fsrs.state === State.New;
const dueAt = (e) => (e.fsrs ? Date.parse(e.fsrs.due) : 0);
const isMastered = (e) => !!e.fsrs && e.fsrs.state === State.Review && e.fsrs.stability >= MASTERED_STABILITY;

/** 今天已经开始学的新词数（新词配额用） */
function introducedToday(entries, now = new Date()) {
  const today = localDay(now);
  return entries.filter((e) => e.fsrs && e.fsrs.introducedAt === today).length;
}

/**
 * 今天要背的词：先到期的复习词（按到期时间），再补新词（受每日新词配额限制）。
 * @param {object[]} entries 生词本条目
 * @returns {{ due: object[], fresh: object[], newLeft: number }}
 */
/** Q14：含空格的条目是整句 / 短语表达，和单词分开复习 */
function isPhrase(entry) {
  return /\s/.test(String((entry && entry.word) || '').trim());
}
/** kind：'word'（默认，只单词）| 'phrase'（只表达）| 'all' */
function kindFilter(kind) {
  if (kind === 'phrase') return (e) => isPhrase(e);
  if (kind === 'all') return null;
  return (e) => !isPhrase(e);
}

function dueList(entries, { now = new Date(), limit = 50, newPerDay = 20, filter = null } = {}) {
  const pool = filter ? entries.filter(filter) : entries;
  const t = now.getTime();
  const due = pool
    .filter((e) => !isNew(e) && dueAt(e) <= t)
    .sort((a, b) => dueAt(a) - dueAt(b))
    .slice(0, limit);
  const newLeft = Math.max(0, newPerDay - introducedToday(entries, now));
  const fresh = pool
    .filter(isNew)
    .sort(
      (a, b) => (b.wrong || 0) - (a.wrong || 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')),
    )
    .slice(0, Math.max(0, Math.min(newLeft, limit - due.length)));
  return { due, fresh, newLeft };
}

function stats(entries, { now = new Date(), newPerDay = 20 } = {}) {
  const out = {
    total: entries.length,
    new: 0,
    learning: 0,
    review: 0,
    relearning: 0,
    mastered: 0,
    dueNow: 0,
    dueToday: 0,
  };
  const t = now.getTime();
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  for (const e of entries) {
    const st = e.fsrs ? STATE_NAME[e.fsrs.state] : 'new';
    out[st]++;
    if (isMastered(e)) out.mastered++;
    if (!isNew(e)) {
      if (dueAt(e) <= t) out.dueNow++;
      if (dueAt(e) <= end.getTime()) out.dueToday++;
    }
  }
  out.newLeft = Math.max(0, newPerDay - introducedToday(entries, now));
  return out;
}

module.exports = {
  RATING,
  State,
  MASTERED_STABILITY,
  review,
  regrade,
  dueList,
  isPhrase,
  kindFilter,
  stats,
  isMastered,
  isNew,
  cardOf,
  localDay,
  toRating,
};
