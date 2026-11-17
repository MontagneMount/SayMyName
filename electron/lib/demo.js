/**
 * Q5 / Q60：第一次启动自动导入一篇带配音的示范素材（resources/demo/demo.mspack），新手引导里就能马上播放、跟读。
 * 只导入一次（settings.demoSeeded）；已经有素材的老用户不导入，只记一笔。删掉示范素材后不会再自动出现。
 */
const fs = require('fs');
const path = require('path');
const packs = require('./packs');

const DEMO_PACK_ID = 'ms-demo';

function demoPackFile({ resourcesPath = process.resourcesPath, appRoot = path.join(__dirname, '..', '..') } = {}) {
  const list = [];
  if (resourcesPath) list.push(path.join(resourcesPath, 'demo', 'demo.mspack'));
  list.push(path.join(appRoot, 'resources', 'demo', 'demo.mspack'));
  return list.find((f) => fs.existsSync(f)) || null;
}

/**
 * @param {{ getSettings, setSettings, getDocs, onImported, dirs, file?, force? }} ctx
 * @returns {{ seeded: boolean, reason?: string, doc?: object }}
 */
function seedDemo({ getSettings, setSettings, getDocs, onImported, dirs, file = demoPackFile(), force = false }) {
  const s = getSettings() || {};
  if (s.demoSeeded && !force) return { seeded: false, reason: 'done' };
  if ((getDocs() || []).length && !force) {
    setSettings({ demoSeeded: true });
    return { seeded: false, reason: 'has-docs' };
  }
  if (!file || !fs.existsSync(file)) return { seeded: false, reason: 'missing' };
  const { docs } = packs.importPack(file, { dirs });
  for (const doc of docs) onImported(doc);
  setSettings({ demoSeeded: true });
  return { seeded: true, doc: docs[0] };
}

module.exports = { DEMO_PACK_ID, demoPackFile, seedDemo };
