/**
 * 2.7.1 合并恢复：把备份合并进当前数据（不覆盖）。规则：
 *   生词本按词合并：取 updatedAt 较新的那条，FSRS 状态取复习次数（reps）多的；
 *   素材按 id 合并（当前已有的保留，备份里多出来的加进来），设置保持当前；
 *   错题本按 kind + 目标合并（次数取大、时间取并集）；我的难词按词合并（次数和热度取大）；
 *   学习记录：事件日志按行去重合并，每日汇总按天逐项取大（同一台机器的旧备份不会重复计算）；
 *   徽章取最早解锁时间；查词缓存、AI 用量：当前没有的键补进来；
 *   录音、媒体、配音缓存：当前没有的文件补进来，已有的不动。
 */
const fs = require('fs');
const path = require('path');
const { strFromU8 } = require('fflate');
const { readBackup, rebaseStoreFile } = require('./backup');

const parse = (u8) => {
  try {
    return JSON.parse(strFromU8(u8));
  } catch (_) {
    return null;
  }
};
const readCur = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
};
const reps = (e) => (e && e.fsrs && Number(e.fsrs.reps)) || 0;
const time = (s) => (s ? Date.parse(s) || 0 : 0);

function mergeVocab(cur, bak) {
  const out = { ...(cur || {}), words: { ...((cur && cur.words) || {}) } };
  for (const [k, b] of Object.entries((bak && bak.words) || {})) {
    const c = out.words[k];
    if (!c) {
      out.words[k] = b;
      continue;
    }
    const base = time(b.updatedAt) > time(c.updatedAt) ? b : c;
    const fsrsFrom = reps(b) > reps(c) ? b : c;
    out.words[k] = { ...base, ...(fsrsFrom.fsrs ? { fsrs: fsrsFrom.fsrs } : {}) };
  }
  return out;
}

function mergeStore(cur, bak) {
  if (!cur) return bak;
  const out = { ...cur, docs: [...(cur.docs || [])] };
  const have = new Set(out.docs.map((d) => d.id));
  for (const d of (bak && bak.docs) || []) if (d && d.id && !have.has(d.id)) out.docs.push(d);
  out.spellingStats = { ...((bak && bak.spellingStats) || {}), ...(cur.spellingStats || {}) };
  return out;
}

function mergeMistakes(cur, bak) {
  const key = (x) =>
    `${x.kind}:${String(x.target || '')
      .toLowerCase()
      .trim()}`;
  const out = { ...(cur || { version: 1, cleared: 0 }), items: [...((cur && cur.items) || [])] };
  const idx = new Map(out.items.map((x, i) => [key(x), i]));
  for (const b of (bak && bak.items) || []) {
    const i = idx.get(key(b));
    if (i == null) {
      idx.set(key(b), out.items.length);
      out.items.push(b);
      continue;
    }
    const c = out.items[i];
    out.items[i] = {
      ...c,
      count: Math.max(c.count || 0, b.count || 0),
      firstAt: time(b.firstAt) && time(b.firstAt) < time(c.firstAt) ? b.firstAt : c.firstAt,
      lastAt: time(b.lastAt) > time(c.lastAt) ? b.lastAt : c.lastAt,
    };
  }
  out.cleared = Math.max((cur && cur.cleared) || 0, (bak && bak.cleared) || 0);
  return out;
}

function mergeMyWords(cur, bak) {
  const out = { ...(cur || { version: 1 }), words: { ...((cur && cur.words) || {}) } };
  for (const [k, b] of Object.entries((bak && bak.words) || {})) {
    const c = out.words[k];
    if (!c) {
      out.words[k] = b;
      continue;
    }
    const sources = { ...(b.sources || {}) };
    for (const [s, n] of Object.entries(c.sources || {})) sources[s] = Math.max(n || 0, sources[s] || 0);
    out.words[k] = {
      ...c,
      count: Math.max(c.count || 0, b.count || 0),
      heat: Math.max(c.heat || 0, b.heat || 0),
      sources,
      firstAt: time(b.firstAt) && time(b.firstAt) < time(c.firstAt) ? b.firstAt : c.firstAt,
      lastAt: time(b.lastAt) > time(c.lastAt) ? b.lastAt : c.lastAt,
    };
  }
  return out;
}

function mergeBadges(cur, bak) {
  const out = { version: 1, ...(cur || {}), unlocked: { ...((cur && cur.unlocked) || {}) } };
  for (const [id, at] of Object.entries((bak && bak.unlocked) || {}))
    if (!out.unlocked[id] || time(at) < time(out.unlocked[id])) out.unlocked[id] = at;
  return out;
}

function mergeDaily(cur, bak) {
  const out = { ...(cur || {}), days: { ...((cur && cur.days) || {}) } };
  for (const [day, b] of Object.entries((bak && bak.days) || {})) {
    const c = out.days[day] || {};
    const m = { ...b, ...c };
    for (const k of Object.keys(m))
      if (typeof b[k] === 'number' || typeof c[k] === 'number') m[k] = Math.max(Number(c[k]) || 0, Number(b[k]) || 0);
    out.days[day] = m;
  }
  return out;
}

function mergeLines(curText, bakText) {
  const seen = new Set();
  const out = [];
  for (const l of `${curText || ''}\n${bakText || ''}`.split('\n')) {
    if (!l.trim() || seen.has(l)) continue;
    seen.add(l);
    out.push(l);
  }
  // 事件按时间排序（t 字段），解析不了的行放在原位置之后
  const t = (l) => {
    try {
      return Date.parse(JSON.parse(l).t) || 0;
    } catch (_) {
      return 0;
    }
  };
  return out.sort((a, b) => t(a) - t(b)).join('\n') + (out.length ? '\n' : '');
}

const keyUnion = (cur, bak) => ({ ...(bak || {}), ...(cur || {}) });

const JSON_MERGERS = {
  'store.json': mergeStore,
  'vocab.json': mergeVocab,
  'mistakes.json': mergeMistakes,
  'mywords.json': mergeMyWords,
  'badges.json': mergeBadges,
  'dict-cache.json': keyUnion,
  'llm-usage.json': keyUnion,
  'activity/daily.json': mergeDaily,
};

/** 合并恢复；before() 先做保险备份。返回统计 */
function mergeBackup(base, file, { before } = {}) {
  const { info, files } = readBackup(file);
  const safety = before ? before() : null;
  const stats = { merged: [], added: 0, skipped: 0 };
  for (const [rel, data] of Object.entries(files)) {
    const abs = path.join(base, ...rel.split('/'));
    const exists = fs.existsSync(abs);
    let next = null;
    if (JSON_MERGERS[rel]) {
      const bak = parse(data);
      if (!bak) continue;
      next = exists ? JSON.stringify(JSON_MERGERS[rel](readCur(abs), bak), null, 2) : JSON.stringify(bak, null, 2);
      stats.merged.push(rel);
    } else if (/^activity\/\d{4}-\d{2}\.jsonl$/.test(rel)) {
      next = exists ? mergeLines(fs.readFileSync(abs, 'utf8'), strFromU8(data)) : strFromU8(data);
      stats.merged.push(rel);
    } else if (exists) {
      stats.skipped++;
      continue;
    } else {
      stats.added++;
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, data);
      continue;
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const tmp = abs + '.merge-tmp';
    fs.writeFileSync(tmp, next);
    fs.renameSync(tmp, abs);
  }
  // 审查 2026-11-17：合并进来的素材记录里的媒体路径换到当前数据目录
  const rebased = files['store.json'] ? rebaseStoreFile(base) : 0;
  return { info, safety, ...stats, rebased };
}

module.exports = {
  mergeBackup,
  mergeVocab,
  mergeStore,
  mergeMistakes,
  mergeMyWords,
  mergeBadges,
  mergeDaily,
  mergeLines,
};
