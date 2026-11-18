/**
 * 2.7.1 磁盘占用和清理：各数据目录大小；找出孤立文件（素材已删但 media/<id>、recordings/<id> 还在，
 * 没有任何素材引用的配音缓存，tmp 里的临时文件），确认后删除。只删这几类，素材和学习记录不动。
 */
const fs = require('fs');
const path = require('path');

const AREAS = [
  { key: 'media', label: '原声媒体' },
  { key: 'recordings', label: '跟读录音' },
  { key: 'tts', label: '配音缓存' },
  { key: 'models', label: '识别模型' },
  { key: 'backups', label: '备份' },
  { key: 'exports', label: '导出文件' },
  { key: 'activity', label: '学习记录' },
  { key: 'ai-cache', label: 'AI 缓存' },
  { key: 'tmp', label: '临时文件' },
  { key: 'logs', label: '日志' },
];

function sizeOf(p) {
  let st;
  try {
    st = fs.lstatSync(p);
  } catch (_) {
    return 0;
  }
  if (st.isFile()) return st.size;
  if (!st.isDirectory()) return 0;
  let n = 0;
  for (const e of fs.readdirSync(p)) n += sizeOf(path.join(p, e));
  return n;
}

function usage(base) {
  const areas = AREAS.map((a) => ({ ...a, bytes: sizeOf(path.join(base, a.key)) }));
  let other = 0;
  try {
    for (const e of fs.readdirSync(base)) if (!AREAS.some((a) => a.key === e)) other += sizeOf(path.join(base, e));
  } catch (_) {}
  areas.push({ key: 'other', label: '数据文件（素材列表、生词本等）', bytes: other });
  return { base, areas, total: areas.reduce((s, a) => s + a.bytes, 0) };
}

/** 列出可以清理的孤立文件（纯计划，不删） */
function planCleanup(base, docs = []) {
  const ids = new Set(docs.map((d) => d && d.id).filter(Boolean));
  const usedTts = new Set();
  const usedMedia = new Set();
  for (const d of docs) {
    for (const s of (d && d.segments) || []) if (s && s.ttsFile) usedTts.add(path.resolve(s.ttsFile));
    for (const p of [d && d.playbackPath, d && d.sourcePath]) if (p) usedMedia.add(path.resolve(p));
  }
  const items = [];
  for (const [dir, label] of [
    ['media', '已删除素材的媒体'],
    ['recordings', '已删除素材的录音'],
  ]) {
    const root = path.join(base, dir);
    let list = [];
    try {
      list = fs.readdirSync(root, { withFileTypes: true });
    } catch (_) {}
    for (const e of list) {
      // 只认素材 id 形式的目录（d_ 开头），misc 之类的共用目录不动
      if (!e.isDirectory() || ids.has(e.name) || !/^d_[A-Za-z0-9_-]+$/.test(e.name)) continue;
      const p = path.join(root, e.name);
      // 媒体目录里有文件仍被别的素材引用（比如截取片段的源文件）就不删
      if (dir === 'media' && [...usedMedia].some((m) => m.startsWith(path.resolve(p) + path.sep))) continue;
      items.push({ kind: dir, label, path: p, bytes: sizeOf(p) });
    }
  }
  const ttsRoot = path.join(base, 'tts');
  let tts = [];
  try {
    tts = fs.readdirSync(ttsRoot, { withFileTypes: true });
  } catch (_) {}
  for (const e of tts) {
    const p = path.join(ttsRoot, e.name);
    if (e.isFile() && !usedTts.has(path.resolve(p)))
      items.push({
        kind: 'tts',
        label: '没有素材在用的配音缓存（单词发音等用到时会重新合成）',
        path: p,
        bytes: sizeOf(p),
      });
  }
  const tmpRoot = path.join(base, 'tmp');
  let tmp = [];
  try {
    tmp = fs.readdirSync(tmpRoot);
  } catch (_) {}
  for (const n of tmp) {
    const p = path.join(tmpRoot, n);
    items.push({ kind: 'tmp', label: '临时文件', path: p, bytes: sizeOf(p) });
  }
  const groups = {};
  for (const it of items) {
    const g = (groups[it.kind] = groups[it.kind] || { kind: it.kind, label: it.label, count: 0, bytes: 0 });
    g.count++;
    g.bytes += it.bytes;
  }
  return { items, groups: Object.values(groups), bytes: items.reduce((s, x) => s + x.bytes, 0) };
}

/** 按 kinds 删除（只删 planCleanup 重新算出来的路径，并且必须在数据目录里） */
function runCleanup(base, docs, kinds = []) {
  const plan = planCleanup(base, docs);
  const want = new Set(kinds);
  const root = path.resolve(base) + path.sep;
  let bytes = 0;
  let count = 0;
  for (const it of plan.items) {
    if (!want.has(it.kind) || !path.resolve(it.path).startsWith(root)) continue;
    try {
      fs.rmSync(it.path, { recursive: true, force: true });
      bytes += it.bytes;
      count++;
    } catch (_) {}
  }
  return { count, bytes };
}

module.exports = { usage, planCleanup, runCleanup, sizeOf };
