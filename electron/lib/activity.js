/**
 * 学习活动日志（规划 2.4.1 / 基础件 F2）
 * - 事件追加写 userdata/activity/YYYY-MM.jsonl（一行一个 {t, type, ...}），崩溃最多丢最后一行
 * - 另存按天汇总 userdata/activity/daily.json，读统计时直接用汇总；汇总丢了可以从 jsonl 重建
 * - 日期一律按本地时区（你在 UTC+8，北京时间 0 点换天）
 */
const fs = require('fs');
const path = require('path');
const { readJson, writeJsonAtomic } = require('./jsonfile');

const SCHEMA = 1;
/** 两次心跳间隔超过 2 分钟就当作中断，不计入学习时长 */
const HEARTBEAT_GAP_MS = 2 * 60 * 1000;
/** 渲染进程可以直接记录的事件类型（白名单，其余由主进程自己埋点） */
const RENDERER_TYPES = new Set(['dictation.answer', 'word.lookup', 'session.start', 'session.end', 'pron.drill']);

const pad = (n) => String(n).padStart(2, '0');
function localDay(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}
function localMonth(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`;
}

const emptyDay = () => ({
  seconds: 0,
  attempts: 0,
  scoreSum: 0,
  reviews: 0,
  newWords: 0,
  again: 0,
  dictation: 0,
  dictationOk: 0,
  lookups: 0,
  imports: 0,
  retells: 0, // 2.1.6 自由复述
  retellScoreSum: 0,
  drills: 0, // 1.3.2 最小对立词对（辨音 + 发音）
  drillsOk: 0,
  mistakes: 0, // 2.3.3 错题本：新记的错题次数 / 重练移出的题数
  mistakesCleared: 0,
});

/** 把一个事件累加进当天的汇总（纯函数，重建和实时写共用） */
function applyEvent(daily, ev) {
  const t = Date.parse(ev.t);
  if (!Number.isFinite(t) || !ev.type) return false;
  const day = localDay(t);
  const d = (daily[day] = { ...emptyDay(), ...(daily[day] || {}) });
  switch (ev.type) {
    case 'study.time':
      d.seconds += Math.max(0, Math.min(HEARTBEAT_GAP_MS / 1000, Number(ev.seconds) || 0));
      break;
    case 'shadow.attempt':
      d.attempts++;
      d.scoreSum += Number(ev.score) || 0;
      break;
    case 'vocab.review':
      if (ev.regrade) break; // 改判不算新的一次复习
      d.reviews++;
      if (ev.isNew) d.newWords++;
      if (ev.rating === 1) d.again++;
      break;
    case 'dictation.answer':
      d.dictation++;
      if (ev.ok) d.dictationOk++;
      break;
    case 'word.lookup':
      d.lookups++;
      break;
    case 'doc.import':
      d.imports++;
      break;
    case 'retell.attempt':
      d.retells++;
      d.retellScoreSum += Number(ev.score) || 0;
      break;
    case 'pron.drill':
      d.drills++;
      if (ev.right) d.drillsOk++;
      break;
    case 'mistake.add':
      d.mistakes++;
      break;
    case 'mistake.cleared':
      d.mistakesCleared++;
      break;
    default:
      break;
  }
  return true;
}

function createActivity(dir, { now = () => new Date() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const dailyFile = path.join(dir, 'daily.json');
  let state = readJson(dailyFile, null);
  if (!state || state.schemaVersion !== SCHEMA) state = { schemaVersion: SCHEMA, days: {}, meta: {} };
  let lastBeat = 0;
  let dirty = false;
  let timer = null;
  const listeners = new Set();
  /** 2.4.3：汇总有变化时通知（目标进度推送用），出错不影响记录 */
  function emit() {
    if (!listeners.size) return;
    const v = { ...emptyDay(), ...(state.days[localDay(now())] || {}) };
    const today = withDerived(localDay(now()), v);
    for (const fn of listeners) {
      try {
        fn(today);
      } catch (_) {}
    }
  }

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (dirty) writeJsonAtomic(dailyFile, state);
    dirty = false;
  }
  /** 汇总文件防抖写（心跳很频繁）；事件本身是同步追加写的，不会丢 */
  function saveSoon() {
    dirty = true;
    if (!timer) timer = setTimeout(flush, 3000);
    if (timer.unref) timer.unref();
  }

  function log(type, data = {}) {
    const ev = { ...data, type, t: (data.t ? new Date(data.t) : now()).toISOString() };
    fs.appendFileSync(path.join(dir, `${localMonth(ev.t)}.jsonl`), JSON.stringify(ev) + '\n', 'utf8');
    if (applyEvent(state.days, ev)) {
      saveSoon();
      emit();
    }
    return ev;
  }

  /** 心跳：距上次心跳不超过 2 分钟才把间隔计入学习时长 */
  function heartbeat() {
    const t = now().getTime();
    const gap = t - lastBeat;
    lastBeat = t;
    if (gap > 0 && gap <= HEARTBEAT_GAP_MS) {
      const seconds = Math.round(gap / 1000);
      // 时长事件不进 jsonl（太多），只进汇总；按跨天拆开
      const day = localDay(t);
      const d = (state.days[day] = { ...emptyDay(), ...(state.days[day] || {}) });
      d.seconds += seconds;
      saveSoon();
      emit();
      return seconds;
    }
    return 0;
  }

  /** 读所有 jsonl 重建汇总（汇总文件损坏或者想核对时用）；损坏的行跳过 */
  function rebuild() {
    const days = {};
    let bad = 0;
    for (const f of fs
      .readdirSync(dir)
      .filter((n) => /^\d{4}-\d{2}\.jsonl$/.test(n))
      .sort()) {
      for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          if (!applyEvent(days, JSON.parse(line))) bad++;
        } catch (_) {
          bad++;
        }
      }
    }
    // 学习时长只在汇总里，重建时保留原值
    for (const [k, v] of Object.entries(state.days))
      if (v.seconds) (days[k] = { ...emptyDay(), ...(days[k] || {}) }).seconds = v.seconds;
    state.days = days;
    dirty = true;
    flush();
    return { days: Object.keys(days).length, bad };
  }

  /**
   * 统计摘要
   * @returns {{ today, totals, daily: object[], from, to }}
   */
  function summary({ days = 30 } = {}) {
    const end = now();
    const list = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
      const key = localDay(d);
      const v = { ...emptyDay(), ...(state.days[key] || {}) };
      list.push(withDerived(key, v));
    }
    const totals = emptyDay();
    for (const v of Object.values(state.days)) for (const k of Object.keys(totals)) totals[k] += v[k] || 0;
    return {
      today: list[list.length - 1],
      daily: list,
      totals: withDerived('all', totals),
      activeDays: Object.values(state.days).filter(isActive).length,
    };
  }

  /** 全部日期的汇总（热力图、连续天数用） */
  function allDays() {
    const out = {};
    for (const [k, v] of Object.entries(state.days)) out[k] = withDerived(k, { ...emptyDay(), ...v });
    return out;
  }

  const touch = () => {
    dirty = true;
  };
  const onUpdate = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  };
  return { log, heartbeat, rebuild, summary, allDays, flush, touch, onUpdate, state: () => state, dir };
}

function withDerived(day, v) {
  return {
    day,
    ...v,
    minutes: Math.round(v.seconds / 60),
    avgScore: v.attempts ? Math.round(v.scoreSum / v.attempts) : null,
  };
}
const isActive = (v) => (v.seconds || 0) >= 60 || v.attempts || v.reviews || v.dictation || v.retells || v.drills;

/**
 * 回填：把已有的跟读历史（带时间戳）转成 shadow.attempt 事件，只做一次。
 * @param {ReturnType<createActivity>} activity
 * @param {{ docs: object[], historyAll: (docId: string) => Record<string, object[]> }} src
 */
function backfill(activity, { docs, historyAll }) {
  const st = activity.state();
  if (st.meta && st.meta.backfilled) return 0;
  let n = 0;
  for (const doc of docs || []) {
    const all = historyAll(doc.id) || {};
    for (const [segId, list] of Object.entries(all)) {
      for (const r of list) {
        if (!r.at || Number.isNaN(Date.parse(r.at))) continue;
        activity.log('shadow.attempt', { t: r.at, docId: doc.id, segId, score: r.score || 0, backfill: true });
        n++;
      }
    }
  }
  st.meta = { ...(st.meta || {}), backfilled: new Date().toISOString(), backfilledCount: n };
  activity.touch();
  activity.flush();
  return n;
}

module.exports = { createActivity, applyEvent, backfill, localDay, RENDERER_TYPES, HEARTBEAT_GAP_MS };
