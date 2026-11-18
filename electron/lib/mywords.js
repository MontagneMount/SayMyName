/**
 * 1.2.4 个人专属词库（「我的难词」）
 * 汇总三类出错：跟读读错（评分里的替换 / 漏读）、双击查词、听写 / 背词拼错，存在 userdata/mywords.json：
 *   words[word] = { word, count, sources:{shadow, lookup, spelling}, firstAt, lastAt, heat, contexts:[{docId, segId, text, at, source}] }
 * 排序用「热度」：每次出错 +1，按 14 天半衰期衰减（越近、越多越靠前）。
 * 只收实词（复用生词提取的停用词表），跟读识别可能听错，所以只有跟读来源的词至少错 2 次才显示。
 * 用户手动收藏的（source: manual）不受停用词限制，马上显示（Q41）。
 */
const { readJson, writeJsonAtomic } = require('./jsonfile');
const { STOP } = require('./vocab');

const HALF_LIFE_DAYS = 14;
const SOURCES = ['shadow', 'lookup', 'spelling', 'manual'];
const MAX_WORDS = 3000;
const MAX_CONTEXTS = 3;

function normWord(w, { allowStop = false } = {}) {
  const k = String(w || '')
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/^[^a-z]+|[^a-z]+$/g, '');
  if (!k || k.length < 2 || !/^[a-z][a-z'-]*$/.test(k)) return '';
  // 审查 2026-11-17（Q41）：自动收录跳过停用词；用户主动收藏的 though、thought 这类词照收
  if (!allowStop && (STOP.has(k) || STOP.has(k.replace(/'s$/, '')))) return '';
  return k;
}

const decay = (days) => Math.pow(0.5, days / HALF_LIFE_DAYS);

function createMyWords(file, { now = () => new Date() } = {}) {
  let state = null;
  const load = () => {
    if (!state) {
      const raw = readJson(file, null);
      state = raw && raw.words && typeof raw.words === 'object' ? raw : { version: 1, words: {}, backfilled: false };
    }
    return state;
  };
  const save = () => writeJsonAtomic(file, state);

  function heatAt(x, t) {
    const days = Math.max(0, (t - Date.parse(x.lastAt)) / 86400000);
    return (x.heat || 0) * decay(days);
  }

  /** 记一次出错；不是实词返回 null。at 给回填用（按原来的时间算热度） */
  function recordOne(word, { source = 'shadow', docId = '', segId = '', text = '', at = null } = {}) {
    const k = normWord(word, { allowStop: source === 'manual' });
    if (!k) return null;
    const src = SOURCES.includes(source) ? source : 'shadow';
    const s = load();
    const when = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : now();
    const iso = when.toISOString();
    let x = s.words[k];
    if (!x) x = s.words[k] = { word: k, count: 0, sources: {}, firstAt: iso, lastAt: iso, heat: 0, contexts: [] };
    // 热度先衰减到这次的时间再 +1（回填时可能比 lastAt 早：按时间差反向折算）
    const dt = (when.getTime() - Date.parse(x.lastAt)) / 86400000;
    if (dt >= 0) {
      x.heat = (x.heat || 0) * decay(dt) + 1;
      x.lastAt = iso;
    } else x.heat = (x.heat || 0) + decay(-dt);
    if (iso < x.firstAt) x.firstAt = iso;
    x.count++;
    x.sources[src] = (x.sources[src] || 0) + 1;
    if (text || docId) {
      const c = {
        source: src,
        at: iso,
        ...(docId ? { docId: String(docId) } : {}),
        ...(segId ? { segId: String(segId) } : {}),
        ...(text ? { text: String(text).slice(0, 300) } : {}),
      };
      x.contexts = [c, ...x.contexts.filter((y) => !(y.docId === c.docId && y.segId === c.segId && y.text === c.text))]
        .sort((a, b) => (a.at < b.at ? 1 : -1))
        .slice(0, MAX_CONTEXTS);
    }
    return x;
  }

  function trim() {
    const s = load();
    const keys = Object.keys(s.words);
    if (keys.length <= MAX_WORDS) return;
    const t = now().getTime();
    keys
      .sort((a, b) => heatAt(s.words[a], t) - heatAt(s.words[b], t))
      .slice(0, keys.length - MAX_WORDS)
      .forEach((k) => delete s.words[k]);
  }

  return {
    record(word, info = {}) {
      const x = recordOne(word, info);
      if (x) {
        trim();
        save();
      }
      return x ? { ...x } : null;
    },

    /** 一次评分结果里的替换和漏读 */
    recordScore(result, { docId = '', segId = '', text = '', at = null } = {}) {
      const issues = (result && result.issues) || {};
      const words = [...(issues.substitutions || []).map((x) => x && x.expected), ...(issues.missing || [])];
      let n = 0;
      for (const w of words) if (recordOne(w, { source: 'shadow', docId, segId, text, at })) n++;
      if (n) {
        trim();
        save();
      }
      return n;
    },

    /** 按热度排序；跟读来源的词至少错 2 次才收录（识别可能听错） */
    list({ limit = 200, source = '' } = {}) {
      const t = now().getTime();
      return Object.values(load().words)
        .filter((x) => {
          if (source && !x.sources[source]) return false;
          const other = (x.sources.lookup || 0) + (x.sources.spelling || 0) + (x.sources.manual || 0);
          return other > 0 || (x.sources.shadow || 0) >= 2;
        })
        .map((x) => ({ ...x, heat: Math.round(heatAt(x, t) * 100) / 100 }))
        .sort((a, b) => b.heat - a.heat || b.count - a.count || (a.word < b.word ? -1 : 1))
        .slice(0, limit);
    },

    /** 用户主动收藏（Q41）：停用词也收，马上显示；已收藏过的不重复计数 */
    favorite(word, { text = '', docId = '', segId = '' } = {}) {
      const k = normWord(word, { allowStop: true });
      if (!k) return null;
      const cur = load().words[k];
      if (cur && cur.sources && cur.sources.manual) return { ...cur };
      const x = recordOne(k, { source: 'manual', text, docId, segId });
      trim();
      save();
      return { ...x };
    },

    remove(word) {
      const k = String(word || '').toLowerCase();
      const s = load();
      if (!s.words[k]) return false;
      delete s.words[k];
      save();
      return true;
    },

    /** 一次性回填：把跟读历史里的评分结果收进来 */
    backfill(iterRecords) {
      const s = load();
      if (s.backfilled) return 0;
      let n = 0;
      for (const { docId, segId, text, rec } of iterRecords()) {
        if (rec && rec.result) n += this.recordScore(rec.result, { docId, segId, text, at: rec.at }) ? 1 : 0;
      }
      s.backfilled = true;
      save();
      return n;
    },
  };
}

module.exports = { createMyWords, normWord, HALF_LIFE_DAYS };
