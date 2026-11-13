/**
 * 2.3.3 错题本：听写（单词 / 整句）、背词拼写、背词选择题的错误统一记在 userdata/mistakes.json。
 *   { id, kind:'word'|'sentence', target, answers:[最近 5 个错误答案], zh, source:{view, docId, segId, title},
 *     firstAt, lastAt, count, streak }
 * 同一个目标（不分大小写、同一 kind）还在错题本里时再错只累加次数、清零连对；
 * 重练连续答对 2 次自动移出。
 */
const crypto = require('crypto');
const { readJson, writeJsonAtomic } = require('./jsonfile');

const KINDS = new Set(['word', 'sentence']);
const VIEWS = new Set(['spelling', 'vocab', 'quiz']);
const CLEAR_STREAK = 2;
const MAX_ITEMS = 2000;

const norm = (s) =>
  String(s || '')
    .replace(/[’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
const keyOf = (kind, target) => `${kind}:${norm(target).toLowerCase()}`;
const clip = (s, n) => norm(s).slice(0, n);

function createMistakes(file, { now = () => new Date() } = {}) {
  let state = null;
  const load = () => {
    if (!state) {
      const raw = readJson(file, null);
      state = raw && Array.isArray(raw.items) ? raw : { version: 1, items: [], cleared: 0 };
    }
    return state;
  };
  const save = () => writeJsonAtomic(file, state);

  return {
    /** 记一次错误；返回 { item, isNew } */
    add({ kind = 'word', target, answer = '', zh = '', source = {} } = {}) {
      if (!KINDS.has(kind)) throw new Error('错题类型不对');
      const t = clip(target, 500);
      if (!t) throw new Error('缺少正确答案');
      const s = load();
      const at = now().toISOString();
      const k = keyOf(kind, t);
      let item = s.items.find((x) => keyOf(x.kind, x.target) === k);
      const isNew = !item;
      if (!item) {
        item = {
          id: 'm' + crypto.randomBytes(5).toString('hex'),
          kind,
          target: t,
          answers: [],
          zh: '',
          source: {},
          firstAt: at,
          lastAt: at,
          count: 0,
          streak: 0,
        };
        s.items.push(item);
      }
      const a = clip(answer, 500);
      if (a) item.answers = [a, ...item.answers.filter((x) => x !== a)].slice(0, 5);
      if (zh) item.zh = clip(zh, 200);
      const view = VIEWS.has(source.view) ? source.view : 'spelling';
      item.source = {
        view,
        ...(source.docId ? { docId: String(source.docId) } : {}),
        ...(source.segId ? { segId: String(source.segId) } : {}),
        ...(source.title ? { title: clip(source.title, 120) } : {}),
      };
      item.count++;
      item.streak = 0;
      item.lastAt = at;
      if (s.items.length > MAX_ITEMS) s.items.splice(0, s.items.length - MAX_ITEMS);
      save();
      return { item: { ...item }, isNew };
    },

    /** 筛选：kind / view / sinceDays；最近出错的在前 */
    list({ kind = '', view = '', sinceDays = 0 } = {}) {
      const since = sinceDays > 0 ? now().getTime() - sinceDays * 86400000 : 0;
      return load()
        .items.filter(
          (x) =>
            (!kind || x.kind === kind) &&
            (!view || x.source.view === view) &&
            (!since || Date.parse(x.lastAt) >= since),
        )
        .sort((a, b) => (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0))
        .map((x) => ({ ...x }));
    },

    /** 重练一题：对了连对 +1，满 2 次移出；错了连对清零、次数 +1 */
    practice(id, { ok, answer = '' } = {}) {
      const s = load();
      const i = s.items.findIndex((x) => x.id === id);
      if (i < 0) return { removed: false, missing: true };
      const item = s.items[i];
      if (ok) {
        item.streak++;
        if (item.streak >= CLEAR_STREAK) {
          s.items.splice(i, 1);
          s.cleared = (s.cleared || 0) + 1;
          save();
          return { removed: true, item: { ...item } };
        }
      } else {
        item.streak = 0;
        item.count++;
        item.lastAt = now().toISOString();
        const a = clip(answer, 500);
        if (a) item.answers = [a, ...item.answers.filter((x) => x !== a)].slice(0, 5);
      }
      save();
      return { removed: false, item: { ...item } };
    },

    remove(id) {
      const s = load();
      const n = s.items.length;
      s.items = s.items.filter((x) => x.id !== id);
      if (s.items.length !== n) save();
      return s.items.length !== n;
    },

    stats() {
      const s = load();
      return {
        total: s.items.length,
        words: s.items.filter((x) => x.kind === 'word').length,
        sentences: s.items.filter((x) => x.kind === 'sentence').length,
        cleared: s.cleared || 0,
      };
    },
  };
}

module.exports = { createMistakes, CLEAR_STREAK };
