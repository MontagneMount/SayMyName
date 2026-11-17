/**
 * 素材包 .mspack（规划 1.1.6，格式规范见 docs/mspack-spec.md）
 * 容器是 zip（fflate，纯 JS）：
 *   manifest.json
 *   docs/<docId>.json            素材（去掉本机字段和绝对路径）
 *   audio/<docId>/<segId>.mp3    每句配音（可选）
 *   media/<docId>.<ext>          原声音频（可选，注意版权）
 * 导入时校验版本、大小和路径（防 zip slip），每个素材都分配新 id。
 */
const fs = require('fs');
const path = require('path');
const { zipSync, unzipSync, strToU8, strFromU8 } = require('fflate');

const FORMAT = 'mspack';
const VERSION = 1;
const LIMITS = {
  packBytes: 512 * 1024 * 1024, // 包文件本身
  totalBytes: 1024 * 1024 * 1024, // 解压后总大小
  entryBytes: 300 * 1024 * 1024, // 单个文件
  jsonBytes: 20 * 1024 * 1024, // 单个 JSON
  entries: 20000,
  docs: 500,
};
const MEDIA_EXT = ['.mp3', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.flac'];
/** 导出时去掉的本机字段（录音、历史、错误信息、播放进度……） */
const DOC_DROP = new Set([
  'id',
  'sourcePath',
  'playbackPath',
  'docDir',
  'recordings',
  'lastIdx',
  'pinned',
  'ttsDone',
  'pack',
  'importedFrom',
]);
const SEG_DROP = new Set([
  'ttsFile',
  'ttsError',
  'recordings',
  'lastRec',
  'attempts',
  'bestScore',
  'lastScore',
  'audio',
]);
const ABS_PATH = /^([A-Za-z]:[\\/]|\\\\|\/)/;

class PackError extends Error {}

function newId(prefix = 'd_') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** 去掉看起来像本机绝对路径的字符串字段 */
function scrub(obj, drop) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (drop.has(k)) continue;
    if (typeof v === 'string' && ABS_PATH.test(v)) continue;
    out[k] = v;
  }
  return out;
}

// 审查 2026-11-17：再次导出时保留每篇的署名、来源和许可证（之前导出时把 doc.pack 整个丢掉了，三个字段变空）
const attrStr = (v) => (typeof v === 'string' ? v.slice(0, 300) : '');
function attributionOf(src) {
  const p = src && src.pack;
  if (!p || typeof p !== 'object') return null;
  const a = { author: attrStr(p.author), source: attrStr(p.source), license: attrStr(p.license) };
  return a.author || a.source || a.license ? a : null;
}
function attributionFromDoc(doc) {
  const a = doc && doc.attribution;
  if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
  return { author: attrStr(a.author), source: attrStr(a.source), license: attrStr(a.license) };
}
/** 导出的几篇署名都一样时，manifest 上也写这一份 */
function sharedAttribution(list) {
  if (!list.length || list.some((a) => !a)) return null;
  const k = (a) => `${a.author}\u0001${a.source}\u0001${a.license}`;
  return list.every((a) => k(a) === k(list[0])) ? list[0] : null;
}

/** 包内路径必须是简单的相对路径：不能有 ..、绝对路径、反斜杠、盘符或控制字符 */
function safeEntryName(name) {
  if (typeof name !== 'string' || !name || name.length > 300) return false;
  if (name.includes('\\') || name.includes('\0') || /[\x00-\x1f]/.test(name)) return false;
  if (ABS_PATH.test(name) || /^[A-Za-z]:/.test(name)) return false;
  return name.split('/').every((p, i, a) => p !== '..' && p !== '.' && (p !== '' || i === a.length - 1));
}
const safeId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s);

/**
 * 手写的轻量校验（与 docs/mspack.schema.json 一致），返回错误列表，空数组表示通过
 */
function validateManifest(m) {
  const errs = [];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return ['manifest.json 不是对象'];
  if (m.format !== FORMAT) errs.push(`format 应为 "${FORMAT}"`);
  if (!Number.isInteger(m.version) || m.version < 1) errs.push('version 应为正整数');
  else if (m.version > VERSION) errs.push(`素材包版本 ${m.version} 比本软件支持的 ${VERSION} 新，请先升级软件`);
  if ((m.kind || 'docs') !== 'docs') errs.push(`暂不支持的素材包类型：${m.kind}`);
  if (!safeId(m.id)) errs.push('id 只能包含字母、数字、_、-');
  if (typeof m.title !== 'string' || !m.title.trim()) errs.push('缺少 title');
  for (const k of ['author', 'license', 'source', 'level', 'createdAt', 'description']) {
    if (m[k] != null && typeof m[k] !== 'string') errs.push(`${k} 应为字符串`);
  }
  if (m.tags != null && (!Array.isArray(m.tags) || m.tags.some((t) => typeof t !== 'string')))
    errs.push('tags 应为字符串数组');
  if (!Array.isArray(m.docs) || !m.docs.length) errs.push('docs 不能为空');
  else {
    if (m.docs.length > LIMITS.docs) errs.push(`素材太多（>${LIMITS.docs}）`);
    m.docs.forEach((d, i) => {
      if (!d || !safeId(d.id)) errs.push(`docs[${i}].id 不合法`);
      if (!d || d.file !== `docs/${d.id}.json`) errs.push(`docs[${i}].file 应为 docs/<id>.json`);
    });
  }
  return errs;
}

function validateDoc(doc, id) {
  const errs = [];
  if (!doc || typeof doc !== 'object') return [`${id}：不是对象`];
  if (typeof doc.title !== 'string') errs.push(`${id}：缺少 title`);
  if (!Array.isArray(doc.segments) || !doc.segments.length) errs.push(`${id}：没有句子`);
  else
    doc.segments.forEach((s, i) => {
      if (!s || !safeId(s.id) || typeof s.text !== 'string') errs.push(`${id}：第 ${i + 1} 句格式不对`);
      if (s && s.audio != null && s.audio !== `audio/${id}/${s.id}.mp3`)
        errs.push(`${id}：第 ${i + 1} 句的 audio 路径不对`);
    });
  if (
    doc.media != null &&
    !(
      typeof doc.media === 'string' &&
      doc.media.startsWith(`media/${id}.`) &&
      MEDIA_EXT.includes(path.extname(doc.media).toLowerCase())
    )
  )
    errs.push(`${id}：media 路径不对`);
  return errs;
}

/**
 * 导出素材包
 * @param {object[]} docs  store 里的 doc
 * @param {{ out: string, meta?: object, withAudio?: boolean, withMedia?: boolean, app?: object }} opts
 */
function exportPack(docs, { out, meta = {}, withAudio = true, withMedia = false, app = {} } = {}) {
  if (!docs || !docs.length) throw new PackError('没有要导出的素材');
  const files = {};
  const list = [];
  const attrs = [];
  let audioCount = 0;
  for (const src of docs) {
    const id = safeId(src.id) ? src.id : newId();
    const doc = scrub(src, DOC_DROP);
    const attr = attributionOf(src);
    if (attr) doc.attribution = attr;
    attrs.push(attr);
    doc.segments = (src.segments || []).map((s) => {
      const seg = scrub(s, SEG_DROP);
      if (withAudio && s.ttsFile && fs.existsSync(s.ttsFile) && safeId(s.id)) {
        seg.audio = `audio/${id}/${s.id}.mp3`;
        files[seg.audio] = [new Uint8Array(fs.readFileSync(s.ttsFile)), { level: 0 }]; // mp3 已压缩，不再压
        audioCount++;
      }
      return seg;
    });
    let hasMedia = false;
    if (withMedia && src.playbackPath && fs.existsSync(src.playbackPath)) {
      const ext = path.extname(src.playbackPath).toLowerCase();
      if (MEDIA_EXT.includes(ext)) {
        doc.media = `media/${id}${ext}`;
        files[doc.media] = [new Uint8Array(fs.readFileSync(src.playbackPath)), { level: 0 }];
        hasMedia = true;
      }
    }
    files[`docs/${id}.json`] = strToU8(JSON.stringify(doc, null, 1));
    list.push({
      id,
      file: `docs/${id}.json`,
      title: doc.title || '',
      level: doc.level || '',
      segments: doc.segments.length,
      hasAudio: doc.segments.some((s) => s.audio),
      hasMedia,
    });
  }
  const shared = sharedAttribution(attrs);
  const manifest = {
    format: FORMAT,
    version: VERSION,
    kind: 'docs',
    id: safeId(meta.id) ? meta.id : newId('p_'),
    title: meta.title || (docs.length === 1 ? docs[0].title : `${docs[0].title} 等 ${docs.length} 篇`),
    author: meta.author || (shared && shared.author) || '',
    license: meta.license || (shared && shared.license) || '',
    source: meta.source || (shared && shared.source) || '',
    level: meta.level || '',
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    description: meta.description || '',
    createdAt: meta.createdAt || new Date().toISOString(),
    app: { name: app.name || '', version: app.version || '' },
    docs: list,
  };
  const errs = validateManifest(manifest);
  if (errs.length) throw new PackError('导出失败：' + errs.join('；'));
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  // 给了 createdAt 就用它当 zip 里的文件时间，同样的源文件编译出同样的包（方便 git 比较）
  const zipped = zipSync(files, { level: 6, mtime: meta.createdAt ? new Date(meta.createdAt) : new Date() });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tmp = out + '.tmp';
  fs.writeFileSync(tmp, zipped);
  fs.renameSync(tmp, out);
  return { file: out, bytes: zipped.length, docs: list.length, audio: audioCount, manifest };
}

/** 只读 manifest（素材库预览用），同样做安全检查 */
function readPack(file) {
  const st = fs.statSync(file);
  if (st.size > LIMITS.packBytes) throw new PackError(`素材包太大（${Math.round(st.size / 1048576)} MB）`);
  const buf = new Uint8Array(fs.readFileSync(file));
  let total = 0;
  let count = 0;
  const bad = [];
  let entries;
  try {
    entries = unzipSync(buf, {
      filter: (f) => {
        count++;
        if (!safeEntryName(f.name)) bad.push(f.name);
        total += f.originalSize || 0;
        if (count > LIMITS.entries) throw new PackError('素材包里文件太多');
        if (f.originalSize > LIMITS.entryBytes) throw new PackError(`包内文件太大：${f.name}`);
        if (total > LIMITS.totalBytes) throw new PackError('素材包解压后太大');
        return !f.name.endsWith('/');
      },
    });
  } catch (e) {
    if (e instanceof PackError) throw e;
    throw new PackError('不是有效的素材包（zip 解析失败）');
  }
  if (bad.length) throw new PackError(`素材包里有不安全的路径：${bad.slice(0, 3).join(', ')}`);
  const json = (name) => {
    const u = entries[name];
    if (!u) return undefined;
    if (u.length > LIMITS.jsonBytes) throw new PackError(`${name} 太大`);
    try {
      return JSON.parse(strFromU8(u));
    } catch (_) {
      throw new PackError(`${name} 不是有效的 JSON`);
    }
  };
  const manifest = json('manifest.json');
  if (manifest === undefined) throw new PackError('素材包缺少 manifest.json');
  const errs = validateManifest(manifest);
  if (errs.length) throw new PackError('素材包格式不对：' + errs.join('；'));
  return { manifest, entries, json };
}

/**
 * 导入素材包：每篇素材分配新 id，配音写进 tts 缓存目录，原声写进 media/<newId>/
 * @param {string} file
 * @param {{ dirs: { media: string, tts: string }, only?: string[] }} opts  only：只导入包里这几篇（素材库用）
 * @returns {{ manifest, docs: object[] }}
 */
function importPack(file, { dirs, only = null }) {
  const { manifest, entries, json } = readPack(file);
  const wanted = only ? manifest.docs.filter((d) => only.includes(d.id)) : manifest.docs;
  if (!wanted.length) throw new PackError('素材包里没有要导入的素材');
  // 先全部校验，再写盘，避免导入一半
  const items = wanted.map((d) => {
    const doc = json(d.file);
    if (doc === undefined) throw new PackError(`素材包缺少 ${d.file}`);
    const errs = validateDoc(doc, d.id);
    if (errs.length) throw new PackError(errs.join('；'));
    for (const s of doc.segments) if (s.audio && !entries[s.audio]) throw new PackError(`素材包缺少 ${s.audio}`);
    if (doc.media && !entries[doc.media]) throw new PackError(`素材包缺少 ${doc.media}`);
    return { d, doc };
  });

  const out = [];
  const now = new Date().toISOString();
  for (const { d, doc } of items) {
    const id = newId();
    const docDir = path.join(dirs.media, id);
    fs.mkdirSync(docDir, { recursive: true });
    const segments = doc.segments.map((s) => {
      const seg = scrub(s, SEG_DROP);
      if (s.audio) {
        // 不复用包里声明的缓存 key：防止恶意包冒充别的句子的配音缓存
        const key = `pack_${id}_${s.id}`;
        const target = path.join(dirs.tts, `${key}.mp3`);
        fs.mkdirSync(dirs.tts, { recursive: true });
        fs.writeFileSync(target, entries[s.audio]);
        seg.ttsKey = key;
        seg.ttsFile = target;
      }
      return seg;
    });
    let playbackPath = null;
    if (doc.media) {
      playbackPath = path.join(docDir, 'source' + path.extname(doc.media).toLowerCase());
      fs.writeFileSync(playbackPath, entries[doc.media]);
    }
    const clean = scrub(doc, DOC_DROP);
    delete clean.media;
    const da = attributionFromDoc(doc);
    delete clean.attribution;
    out.push({
      ...clean,
      id,
      title: doc.title,
      sourceType: doc.sourceType || 'text',
      sourcePath: null,
      createdAt: now,
      segments,
      playbackPath,
      duration: Number(doc.duration) || 0,
      hasTiming: !!doc.hasTiming,
      ttsDone: segments.filter((s) => s.ttsFile).length,
      pack: {
        id: manifest.id,
        title: manifest.title,
        version: manifest.version,
        docId: d.id,
        license: (da && da.license) || manifest.license || '',
        source: (da && da.source) || manifest.source || '',
        author: (da && da.author) || manifest.author || '',
      },
    });
  }
  return { manifest, docs: out };
}

/**
 * 打开素材包时逐篇预览（和网页版 previewWebPack 字段一致）：标题、等级、语言、句数、词数、第一句、译文、带配音句数、有无原声
 */
function previewPack(file) {
  const { manifest, entries, json } = readPack(file);
  const docs = manifest.docs.map((d) => {
    const doc = json(d.file);
    if (doc === undefined) throw new PackError(`素材包缺少 ${d.file}`);
    const errs = validateDoc(doc, d.id);
    if (errs.length) throw new PackError(errs.join('；'));
    const texts = doc.segments.map((s) => s.text);
    return {
      id: d.id,
      title: doc.title || d.title || '',
      level: doc.level || d.level || '',
      lang: doc.lang || 'en',
      sentences: texts.length,
      words: texts.reduce(
        (n, t) => n + (String(t).match(/[A-Za-z0-9'’-]+|[\u3040-\u30ff\u4e00-\u9fff]/g) || []).length,
        0,
      ),
      preview: texts[0] || '',
      previewZh: (doc.segments[0] && doc.segments[0].zh) || '',
      audio: doc.segments.filter((s) => s.audio && entries[s.audio]).length,
      media: !!(doc.media && entries[doc.media]),
    };
  });
  return {
    pack: {
      id: manifest.id,
      title: manifest.title,
      version: manifest.version,
      license: manifest.license || '',
      source: manifest.source || '',
      author: manifest.author || '',
      description: manifest.description || '',
      createdAt: manifest.createdAt || '',
    },
    docs,
  };
}

module.exports = {
  previewPack,
  exportPack,
  importPack,
  readPack,
  validateManifest,
  validateDoc,
  safeEntryName,
  PackError,
  FORMAT,
  VERSION,
  LIMITS,
};
