/**
 * 素材库 IPC（规划 1.1.1）：浏览软件自带的分级素材包，按篇导入
 * library:list   () → [{ id, title, license, source, description, docs: [{ id, title, level, topic, words, sentences, preview, previewZh, suggested, imported }] }]
 * library:import ({ packId, docIds }) → 导入后的 doc 列表
 * 渲染进程只传包 id，不传文件路径；包文件只从内置目录里找。
 */
const fs = require('fs');
const path = require('path');
const packs = require('../lib/packs');
const { levelText } = require('../lib/leveler');
const { wordCount } = require('../lib/text');

function packDirs() {
  const list = [];
  if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'packs'));
  list.push(path.join(__dirname, '..', '..', 'resources', 'packs'));
  if (process.env.APP_PACKS_DIR) list.unshift(process.env.APP_PACKS_DIR);
  return list.filter((d) => fs.existsSync(d));
}

function findPacks() {
  const seen = new Map();
  for (const dir of packDirs()) {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.mspack')) continue;
      const id = path.basename(f, '.mspack');
      if (!seen.has(id)) seen.set(id, path.join(dir, f));
    }
  }
  return seen;
}

function summarize(file, importedKeys) {
  const { manifest, json } = packs.readPack(file);
  const docs = manifest.docs.map((d) => {
    const doc = json(d.file) || { segments: [] };
    const texts = doc.segments.map((s) => s.text);
    const lv = levelText(texts);
    return {
      id: d.id,
      title: doc.title || d.title,
      level: doc.level || d.level || lv.level,
      topic: doc.topic || '',
      genre: doc.genre || '',
      words: texts.reduce((n, t) => n + wordCount(t), 0),
      sentences: texts.length,
      preview: texts[0] || '',
      previewZh: (doc.segments[0] && doc.segments[0].zh) || '',
      suggested: lv.level,
      hardWords: lv.hardWords.slice(0, 5),
      imported: importedKeys.has(`${manifest.id}/${d.id}`),
    };
  });
  return {
    id: manifest.id,
    title: manifest.title,
    license: manifest.license || '',
    source: manifest.source || '',
    description: manifest.description || '',
    author: manifest.author || '',
    docs,
  };
}

function register(ipcMain, ctx) {
  const importedKeys = () =>
    new Set(
      ctx
        .getDocs()
        .filter((d) => d.pack && d.pack.id)
        .map((d) => `${d.pack.id}/${d.pack.docId}`),
    );

  ipcMain.handle('library:list', () => {
    const keys = importedKeys();
    const out = [];
    for (const [id, file] of findPacks()) {
      try {
        out.push(summarize(file, keys));
      } catch (e) {
        out.push({ id, title: id, error: e.message, docs: [] });
      }
    }
    return out;
  });

  ipcMain.handle('library:import', async (e, { packId, docIds } = {}) => {
    const file = findPacks().get(String(packId || ''));
    if (!file) throw new Error('找不到这个素材包');
    const keys = importedKeys();
    const only = (docIds || []).filter((id) => !keys.has(`${packId}/${id}`));
    if (!only.length) return [];
    const { docs } = packs.importPack(file, { dirs: ctx.getDirs(), only });
    for (const doc of docs) ctx.onImported(doc);
    return docs;
  });
}

module.exports = { register, findPacks };
