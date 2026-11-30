/**
 * 3.2 网页版素材包（Q84）：和桌面端同一个 .mspack 格式（zip：manifest.json + docs/<id>.json），
 * 网页版只有文字和时间轴：导出不带配音 / 原声；导入时包里的配音、原声跳过，只要文字。
 * 校验规则和 electron/lib/packs.js 一致（版本、大小、路径防 zip slip），单元测试两边互导。
 */
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';

export const FORMAT = 'mspack';
export const VERSION = 1;
const LIMITS = {
  packBytes: 512 * 1024 * 1024,
  totalBytes: 1024 * 1024 * 1024,
  entryBytes: 300 * 1024 * 1024,
  jsonBytes: 20 * 1024 * 1024,
  entries: 20000,
  docs: 500,
};
const MEDIA_EXT = ['.mp3', '.m4a', '.aac', '.ogg', '.opus', '.wav', '.flac'];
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
  'pasted',
  'sourceName',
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
  'ttsKey',
  'ttsVoice',
  'ttsStandIn',
  'ttsDuration',
]);
const ABS_PATH = /^([A-Za-z]:[\\/]|\\\\|\/)/;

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

export class PackError extends Error {}

const newId = (prefix = 'w') => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const safeId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s);
const extOf = (name) => {
  const m = /\.[^./]+$/.exec(String(name));
  return m ? m[0].toLowerCase() : '';
};

function scrub(obj, drop) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (drop.has(k)) continue;
    if (typeof v === 'string' && ABS_PATH.test(v)) continue;
    out[k] = v;
  }
  return out;
}

export function safeEntryName(name) {
  if (typeof name !== 'string' || !name || name.length > 300) return false;
  if (name.includes('\\') || name.includes('\0') || /[\x00-\x1f]/.test(name)) return false;
  if (ABS_PATH.test(name) || /^[A-Za-z]:/.test(name)) return false;
  return name.split('/').every((p, i, a) => p !== '..' && p !== '.' && (p !== '' || i === a.length - 1));
}

export function validateManifest(m) {
  const errs = [];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return ['manifest.json 不是对象'];
  if (m.format !== FORMAT) errs.push(`format 应为 "${FORMAT}"`);
  if (!Number.isInteger(m.version) || m.version < 1) errs.push('version 应为正整数');
  else if (m.version > VERSION) errs.push(`素材包版本 ${m.version} 比本软件支持的 ${VERSION} 新，请先升级软件`);
  if ((m.kind || 'docs') !== 'docs') errs.push(`暂不支持的素材包类型：${m.kind}`);
  if (!safeId(m.id)) errs.push('id 只能包含字母、数字、_、-');
  if (typeof m.title !== 'string' || !m.title.trim()) errs.push('缺少 title');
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
    !(typeof doc.media === 'string' && doc.media.startsWith(`media/${id}.`) && MEDIA_EXT.includes(extOf(doc.media)))
  )
    errs.push(`${id}：media 路径不对`);
  return errs;
}

/** 导出：返回 { bytes: Uint8Array, name, docs } */
export function exportWebPack(docs, { meta = {}, app = {}, now = () => new Date() } = {}) {
  if (!docs || !docs.length) throw new PackError('没有要导出的素材');
  const files = {};
  const list = [];
  const attrs = [];
  for (const src of docs) {
    const id = safeId(src.id) ? src.id : newId();
    const doc = scrub(src, DOC_DROP);
    const attr = attributionOf(src);
    if (attr) doc.attribution = attr;
    attrs.push(attr);
    doc.segments = (src.segments || []).map((s) => scrub(s, SEG_DROP));
    files[`docs/${id}.json`] = strToU8(JSON.stringify(doc, null, 1));
    list.push({
      id,
      file: `docs/${id}.json`,
      title: doc.title || '',
      level: doc.level || '',
      segments: doc.segments.length,
      hasAudio: false,
      hasMedia: false,
    });
  }
  const createdAt = meta.createdAt || now().toISOString();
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
    level: '',
    tags: [],
    description: '',
    createdAt,
    app: { name: app.name || '', version: app.version || 'web' },
    docs: list,
  };
  const errs = validateManifest(manifest);
  if (errs.length) throw new PackError('导出失败：' + errs.join('；'));
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  const bytes = zipSync(files, { level: 6, mtime: new Date(createdAt) });
  const safeName =
    String(manifest.title)
      .replace(/[\\/:*?"<>|\s]+/g, '_')
      .slice(0, 60) || 'pack';
  return { bytes, name: `${safeName}.${FORMAT}`, docs: list.length, manifest };
}

/** 读包（只解 JSON）+ 校验 manifest，返回 { manifest, json } */
function readWebPack(input) {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (buf.length > LIMITS.packBytes) throw new PackError(`素材包太大（${Math.round(buf.length / 1048576)} MB）`);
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
        // 网页版只解 JSON，音频不解压
        return !f.name.endsWith('/') && f.name.endsWith('.json');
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
  return { manifest, json };
}

/** 包信息（来源、许可证、作者），预览和导入后的 doc.pack 共用 */
const packInfo = (m) => ({
  id: m.id,
  title: m.title,
  version: m.version,
  license: m.license || '',
  source: m.source || '',
  author: m.author || '',
  description: m.description || '',
});

/**
 * 3.2 导入前预览（和桌面版素材库一样逐篇选）：每篇的标题、句数、词数、第一句和译文
 * @returns {{ pack: object, docs: { id, title, level, sentences, words, preview, previewZh, audio }[] }}
 */
export function previewWebPack(input) {
  const { manifest, json } = readWebPack(input);
  const docs = manifest.docs.map((d) => {
    const doc = json(d.file);
    if (doc === undefined) throw new PackError(`素材包缺少 ${d.file}`);
    const e = validateDoc(doc, d.id);
    if (e.length) throw new PackError(e.join('；'));
    const texts = doc.segments.map((s) => s.text);
    const words = texts.reduce(
      (n, t) => n + (String(t).match(/[A-Za-z0-9'’-]+|[\u3040-\u30ff\u4e00-\u9fff]/g) || []).length,
      0,
    );
    return {
      id: d.id,
      title: doc.title || d.title || '',
      level: doc.level || d.level || '',
      lang: doc.lang || 'en',
      sentences: texts.length,
      words,
      preview: texts[0] || '',
      previewZh: (doc.segments[0] && doc.segments[0].zh) || '',
      audio: doc.segments.filter((s) => s.audio).length,
    };
  });
  return { pack: { ...packInfo(manifest), createdAt: manifest.createdAt || '' }, docs };
}

/** 导入：返回 { manifest, docs, skippedAudio }；每篇分配新 id，配音 / 原声跳过；only：只导入这几篇 */
export function importWebPack(input, { now = () => new Date(), only = null } = {}) {
  const { manifest, json } = readWebPack(input);
  const wanted = Array.isArray(only) ? manifest.docs.filter((d) => only.includes(d.id)) : manifest.docs;
  if (!wanted.length) throw new PackError('素材包里没有要导入的素材');
  const items = wanted.map((d) => {
    const doc = json(d.file);
    if (doc === undefined) throw new PackError(`素材包缺少 ${d.file}`);
    const e = validateDoc(doc, d.id);
    if (e.length) throw new PackError(e.join('；'));
    return { d, doc };
  });
  let skippedAudio = 0;
  const at = now().toISOString();
  const docs = items.map(({ d, doc }) => {
    const segments = doc.segments.map((s) => {
      if (s.audio) skippedAudio++;
      return scrub(s, SEG_DROP);
    });
    const clean = scrub(doc, DOC_DROP);
    delete clean.media;
    const da = attributionFromDoc(doc);
    delete clean.attribution;
    return {
      ...clean,
      id: newId(),
      title: doc.title,
      sourceType: doc.sourceType || 'text',
      sourcePath: null,
      createdAt: at,
      segments,
      playbackPath: null,
      duration: Number(doc.duration) || 0,
      hasTiming: !!doc.hasTiming,
      pack: {
        id: manifest.id,
        title: manifest.title,
        version: manifest.version,
        docId: d.id,
        license: (da && da.license) || manifest.license || '',
        source: (da && da.source) || manifest.source || '',
        author: (da && da.author) || manifest.author || '',
      },
    };
  });
  return { manifest, docs, skippedAudio, skippedMedia: items.filter((x) => x.doc.media).length };
}
