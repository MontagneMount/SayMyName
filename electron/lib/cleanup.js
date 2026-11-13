/** 删除素材时清理磁盘文件：media/<id>/、recordings/<id>/，以及只被这篇素材用到的 tts 缓存 */
const fs = require('fs');
const path = require('path');

/** 素材 id 只允许安全字符，避免拼出 ../ 之类的路径 */
function safeId(id) {
  const s = String(id || '');
  return /^[A-Za-z0-9_-]+$/.test(s) ? s : null;
}

/** child 必须在 parent 目录里面（不能等于 parent 本身） */
function inside(parent, child) {
  if (!parent || !child) return false;
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function ttsFilesOf(doc) {
  const out = new Set();
  for (const seg of (doc && doc.segments) || []) if (seg && seg.ttsFile) out.add(path.resolve(seg.ttsFile));
  return out;
}

/**
 * 计算要删除的路径（纯函数，方便测试）
 * @param {{media:string, rec:string, tts:string}} dirs
 * @param {object} doc 被删除的素材
 * @param {object[]} otherDocs 其它仍然保留的素材（用于判断 tts 缓存是否共用）
 */
function planRemoval(dirs, doc, otherDocs = []) {
  const id = safeId(doc && doc.id);
  if (!id) return [];
  const targets = [];
  for (const root of [dirs.media, dirs.rec]) {
    if (!root) continue;
    const p = path.join(root, id);
    if (inside(root, p)) targets.push(p);
  }
  if (dirs.tts) {
    const used = new Set();
    for (const d of otherDocs) for (const f of ttsFilesOf(d)) used.add(f);
    for (const f of ttsFilesOf(doc)) if (!used.has(f) && inside(dirs.tts, f)) targets.push(f);
  }
  return targets;
}

async function removeDocFiles(dirs, doc, otherDocs = []) {
  const targets = planRemoval(dirs, doc, otherDocs);
  const removed = [];
  for (const p of targets) {
    try {
      if (!fs.existsSync(p)) continue;
      await fs.promises.rm(p, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      removed.push(p);
    } catch (_) {
      // 文件被占用（比如正在播放）就先留着，不影响删除记录
    }
  }
  return removed;
}

module.exports = { planRemoval, removeDocFiles, safeId, inside };
