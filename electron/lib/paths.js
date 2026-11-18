/** 应用数据目录管理：默认放在程序目录下的 userdata/（绿色版可整体拷走） */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

let cached = null;

function programDir() {
  // 打包后：exe 所在目录；开发时：工程根目录
  return app.isPackaged ? path.dirname(app.getPath('exe')) : app.getAppPath();
}

function writable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch (_) { return false; }
}

const BRAND = require('../brand.json');
const { pickBase, legacyDirs, migrateInto, writeInfo } = require('./dataDir');

/**
 * 数据目录（Q1：独立数据目录 + 迁移标记，规则见 dataDir.js）：
 * 程序目录 userdata/ 可写就用它；否则用独立的 %APPDATA%\<brand.dataDirName>（不再和原版共用系统 userData）。
 * 第一次用某个目录时从旧位置只复制、不移动，写 migrated-from.json。
 */
function base() {
  if (cached) return cached;
  // 开发/测试时可以用环境变量把数据放到任意目录，例如 set APP_DATA_DIR=D:\tmp\ms-data
  const picked = pickBase({
    envDir: process.env.APP_DATA_DIR,
    exeBase: path.join(programDir(), 'userdata'),
    appData: app.getPath('appData'),
    brand: BRAND,
    writable,
  });
  cached = picked.dir;
  if (picked.kind !== 'env') {
    // TODO(0.3 待定)：定新名字时把旧的 dataDirName 加进 brand.json 的 legacyDataDirs，这里就会自动只复制一次
    try {
      const r = migrateInto(cached, legacyDirs({ userData: app.getPath('userData'), appData: app.getPath('appData'), brand: BRAND }), {
        version: app.getVersion(),
      });
      if (r.migrated) console.log(`[data] 已从 ${r.from} 复制数据：${r.copied.join(', ')}`);
    } catch (err) {
      console.error('[data] 复制旧数据失败，旧目录保持不动：', err && err.message);
    }
  }
  writeInfo(cached, { brand: BRAND, kind: picked.kind, version: app.getVersion() });
  return cached;
}

const DIRS = () => ({
  base: base(),
  media: path.join(base(), 'media'),
  tts: path.join(base(), 'tts'),
  rec: path.join(base(), 'recordings'),
  export: path.join(base(), 'exports'),
  models: path.join(base(), 'models'),
  tmp: path.join(base(), 'tmp'),
  logs: path.join(base(), 'logs'),
  activity: path.join(base(), 'activity'),
  store: path.join(base(), 'store.json'),
  // 2.2.5：API Key（safeStorage 加密）和 AI 用量
  secrets: path.join(base(), 'secrets.json'),
  llmUsage: path.join(base(), 'llm-usage.json'),
  // 2.2.4：AI 讲解等结果缓存
  aiCache: path.join(base(), 'ai-cache'),
  // 2.7.1：自动备份和恢复前的保险备份
  backups: path.join(base(), 'backups'),
});

function ensureDirs() {
  const d = DIRS();
  for (const k of ['media', 'tts', 'rec', 'export', 'models', 'tmp', 'logs', 'activity']) {
    try { fs.mkdirSync(d[k], { recursive: true }); } catch (_) {}
  }
  return d;
}

module.exports = { DIRS, ensureDirs, base };
