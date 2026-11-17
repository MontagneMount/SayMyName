/**
 * 跟读历史（规划 2.1.5 / 基础件 F4）：录音明细从 store.json 挪到 recordings/<docId>/index.json，
 * 和录音文件放在一起；store.json 的句子里只留 attempts / lastScore / bestScore / lastRec。
 */
const fs = require('fs');
const path = require('path');
const { readJson, writeJsonAtomic } = require('./jsonfile');

const SCHEMA = 1;
const safeId = (id) => (/^[A-Za-z0-9_-]+$/.test(String(id || '')) ? String(id) : null);

/** 本地时区的 YYYY-MM-DD */
function localDay(d) {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
}

/** 存盘用的精简录音记录：文件只存文件名（相对 recordings/<docId>/），换电脑或换目录也能找到 */
function slimRecord(rec, docDir) {
  const out = {
    id: rec.id,
    at: rec.at,
    duration: rec.duration || 0,
    score: rec.score || 0,
    result: rec.result || null,
  };
  const abs = rec.wavPath || (rec.file ? path.join(docDir, rec.file) : '');
  if (abs) {
    const rel = path.relative(docDir, abs);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) out.file = rel;
    else out.wavPath = abs;
  }
  return out;
}

/** 句子上只留最近一次的摘要（回放、导出“我的跟读”用） */
function lastRecOf(rec) {
  return rec ? { id: rec.id, at: rec.at, wavPath: rec.wavPath, score: rec.score } : null;
}

function createHistory(recRoot) {
  const dirOf = (docId) => path.join(recRoot, safeId(docId) || 'misc');
  const fileOf = (docId) => path.join(dirOf(docId), 'index.json');
  const cache = new Map();

  function load(docId) {
    if (cache.has(docId)) return cache.get(docId);
    const data = readJson(fileOf(docId), null) || { schemaVersion: SCHEMA, docId, segs: {} };
    data.segs = data.segs || {};
    cache.set(docId, data);
    return data;
  }
  function save(docId) {
    writeJsonAtomic(fileOf(docId), load(docId));
  }
  /** 读出来的时候把相对文件名还原成绝对路径 */
  function expand(docId, rec) {
    return { ...rec, wavPath: rec.wavPath || (rec.file ? path.join(dirOf(docId), rec.file) : '') };
  }

  return {
    dirOf,
    /** 记一次跟读 */
    add(docId, segId, rec, { save: doSave = true } = {}) {
      const data = load(docId);
      const list = (data.segs[segId] = data.segs[segId] || []);
      list.push(slimRecord(rec, dirOf(docId)));
      if (doSave) save(docId);
      return expand(docId, list[list.length - 1]);
    },
    /** 一句的全部录音（旧 → 新） */
    get(docId, segId) {
      return (load(docId).segs[segId] || []).map((r) => expand(docId, r));
    },
    /** 整篇素材：{ segId: [rec...] } */
    all(docId) {
      const out = {};
      for (const [k, v] of Object.entries(load(docId).segs)) out[k] = v.map((r) => expand(docId, r));
      return out;
    },
    count(docId) {
      return Object.values(load(docId).segs).reduce((a, v) => a + v.length, 0);
    },
    /** 拆句 / 合句 / 删句后清掉这一句的历史和录音文件 */
    clearSeg(docId, segId) {
      const data = load(docId);
      const list = data.segs[segId] || [];
      for (const r of list) removeFiles(expand(docId, r), recRoot);
      delete data.segs[segId];
      save(docId);
      return list.length;
    },
    /**
     * 保留策略：每句只留最近 keep 条，删掉更旧的录音文件。
     * @returns {number} 删掉的条数
     */
    prune(docId, keep = 10, segId = null) {
      const data = load(docId);
      const k = Math.max(1, parseInt(keep, 10) || 10);
      let removed = 0;
      for (const sid of segId ? [segId] : Object.keys(data.segs)) {
        const list = data.segs[sid] || [];
        if (list.length <= k) continue;
        const old = list.splice(0, list.length - k);
        for (const r of old) removeFiles(expand(docId, r), recRoot);
        removed += old.length;
      }
      if (removed) save(docId);
      return removed;
    },
    /** 进步曲线：按本地日期统计，每天每句取最好分，再对句子求平均 */
    progress(docId) {
      const byDay = new Map();
      for (const [sid, list] of Object.entries(load(docId).segs)) {
        for (const r of list) {
          if (Number.isNaN(Date.parse(r.at))) continue; // 时间损坏的记录不进曲线
          const day = localDay(r.at);
          if (!byDay.has(day)) byDay.set(day, { best: new Map(), attempts: 0, wpmSum: 0, wpmN: 0 });
          const d = byDay.get(day);
          d.attempts++;
          // 2.1.3 语速趋势：优先用停顿分析的语速（不算首尾静音），老记录退回评分里的整体语速
          const res = r.result || {};
          // 日语按字/分（pace.unit === 'cpm' 或评分里的 stats.cpm），英语按词/分；范围分开（日语每分钟 300 字左右）
          const cpm = (res.pace && res.pace.unit === 'cpm') || (res.stats && res.stats.cpm != null);
          if (cpm) d.cpm = true;
          const wpm = cpm
            ? Number((res.pace && res.pace.unit === 'cpm' && res.pace.wpm) || (res.stats && res.stats.cpm)) || 0
            : Number((res.pace && res.pace.wpm) || (res.stats && res.stats.wpm)) || 0;
          if (wpm > 20 && wpm < (cpm ? 1200 : 400)) {
            d.wpmSum += wpm;
            d.wpmN++;
          }
          d.best.set(sid, Math.max(d.best.get(sid) || 0, r.score || 0));
        }
      }
      return [...byDay.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([day, d]) => {
          const v = [...d.best.values()];
          return {
            day,
            avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length),
            sentences: v.length,
            attempts: d.attempts,
            wpm: d.wpmN ? Math.round(d.wpmSum / d.wpmN) : null,
            ...(d.cpm ? { unit: 'cpm' } : {}),
          };
        });
    },
    /** 把内存里的历史写盘 */
    flush(docId) {
      save(docId);
    },
    /** 测试用 */
    _drop(docId) {
      cache.delete(docId);
    },
  };
}

/** p 是否在 root 目录里（解析 .. 和符号链接所在的上级目录之后再比） */
function isInside(root, p) {
  if (!root || !p) return false;
  const r = path.resolve(root);
  const a = path.resolve(p);
  const rel = path.relative(r, a);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** 只删录音目录里面的文件：恢复来的索引里就算写了别处的路径也不会去删（审查 2026-11-17） */
function removeFiles(rec, root) {
  for (const p of [rec.wavPath, rec.rawPath]) {
    if (!p || !isInside(root, p)) continue;
    try {
      fs.unlinkSync(p);
    } catch (_) {}
  }
}

/**
 * 恢复备份时整理 recordings/<docId>/index.json：录音只能用相对文件名（file）指向同一目录；
 * 绝对路径 wavPath / rawPath 一律去掉——同名文件在备份的同一目录里就改成 file，否则丢掉这个路径（记录保留）。
 * @param {object} data 解析后的 index.json
 * @param {(name: string) => boolean} hasFile 同目录里有没有这个文件名
 */
function sanitizeIndex(data, hasFile) {
  const out = data && typeof data === 'object' ? data : { segs: {} };
  const segs = out.segs && typeof out.segs === 'object' ? out.segs : {};
  let fixed = 0;
  for (const list of Object.values(segs)) {
    if (!Array.isArray(list)) continue;
    for (const r of list) {
      if (!r || typeof r !== 'object') continue;
      if (r.file != null) {
        const f = String(r.file);
        if (!f || f.includes('/') || f.includes('\\') || f === '..' || f === '.' || /^[A-Za-z]:/.test(f)) {
          delete r.file;
          fixed++;
        }
      }
      for (const k of ['wavPath', 'rawPath']) {
        if (r[k] == null) continue;
        const base = String(r[k]).split(/[\\/]/).pop();
        if (k === 'wavPath' && !r.file && base && hasFile(base)) r.file = base;
        delete r[k];
        fixed++;
      }
    }
  }
  out.segs = segs;
  return { data: out, fixed };
}

/**
 * 一次性迁移：把 store.json 里每句的 recordings[] 挪进 history，句子上换成 attempts / lastRec。
 * 迁移前把 store.json 复制成 store.json.bak-<版本>，可以手动回退。
 * @param {object} state store 的完整状态（会被原地修改）
 * @returns {{ migrated: number, docs: number, backup: string|null }}
 */
function migrateStore(state, history, { storePath = null, version = 'v1' } = {}) {
  if (!state || (state.schemaVersion || 1) >= 2) return { migrated: 0, docs: 0, backup: null };
  let migrated = 0;
  let docs = 0;
  let backup = null;
  const needs = (state.docs || []).some((d) =>
    (d.segments || []).some((s) => Array.isArray(s.recordings) && s.recordings.length),
  );
  if (needs && storePath && fs.existsSync(storePath)) {
    backup = `${storePath}.bak-${version}`;
    if (!fs.existsSync(backup)) fs.copyFileSync(storePath, backup);
  }
  for (const doc of state.docs || []) {
    let touched = false;
    for (const seg of doc.segments || []) {
      const recs = Array.isArray(seg.recordings) ? seg.recordings : [];
      if (recs.length) {
        for (const r of recs) history.add(doc.id, seg.id, r, { save: false });
        migrated += recs.length;
        touched = true;
      }
      if ('recordings' in seg || seg.attempts == null) {
        seg.attempts = (seg.attempts || 0) + recs.length;
        if (recs.length) seg.lastRec = lastRecOf(recs[recs.length - 1]);
        delete seg.recordings;
      }
    }
    if (touched) {
      history.flush(doc.id);
      docs++;
    }
  }
  state.schemaVersion = 2;
  return { migrated, docs, backup };
}

/**
 * 界面保存句子列表时同步历史：删掉的句子、被拆/合并（界面会传 recordings: [] 表示“清空”）的句子，
 * 历史和录音文件一起清掉；句子上的 recordings 字段一律去掉（明细只存在 history 里）。
 * @returns {number} 清掉的录音条数
 */
function reconcileSegments(docId, oldSegs, newSegs, history) {
  if (!Array.isArray(newSegs)) return 0;
  const keep = new Set(newSegs.map((x) => x && x.id));
  let removed = 0;
  for (const o of oldSegs || []) if (o && !keep.has(o.id)) removed += history.clearSeg(docId, o.id);
  for (const seg of newSegs) {
    if (!seg) continue;
    if (Array.isArray(seg.recordings) && seg.recordings.length === 0) {
      removed += history.clearSeg(docId, seg.id);
      seg.attempts = 0;
      seg.lastRec = null;
    }
    delete seg.recordings;
  }
  return removed;
}

module.exports = {
  createHistory,
  migrateStore,
  reconcileSegments,
  lastRecOf,
  localDay,
  slimRecord,
  sanitizeIndex,
  isInside,
};
