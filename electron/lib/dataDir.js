/**
 * 品牌 0.2 / 0.3（Q1）：独立数据目录 + 迁移标记（纯函数，单元测试覆盖；electron 相关的路径由 paths.js 传进来）
 * - 程序目录下的 userdata/ 可写就用它（绿色版，和以前一样）；
 * - 不可写时不再用系统 userData（%APPDATA%\M-shadow Studio，和原版共用），改用独立的 %APPDATA%\<brand.dataDirName>；
 * - 第一次用新目录时，从旧目录（系统 userData、brand.legacyDataDirs）里第一个有 store.json 的「只复制、不移动」，
 *   写 migrated-from.json 标记，之后不再复制；secrets.json（本机加密的 API Key）不复制，和备份的规则一样。
 * - 每个数据目录都有 data-dir.json：记录品牌名、目录名和格式版本，以后改名（0.3）时据此判断要不要迁移。
 * 素材包扩展名 .mspack 和 mshadow:// 协议不受影响。
 */
const fs = require('fs');
const path = require('path');
const { DATA_MANIFEST, rebaseStoreFile } = require('./backup');

const DATA_DIR_FORMAT = 1;
const MARKER = 'migrated-from.json';
const INFO = 'data-dir.json';
/** 迁移时复制的数据：备份清单里的全部 + 下载队列 + 导出的文件 */
const COPY_LIST = [...DATA_MANIFEST.map((x) => x.name), 'queue.json', 'exports'];
const NEVER_COPY = ['secrets.json'];

function writableDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch (_) {
    return false;
  }
}

function hasData(dir) {
  return !!dir && fs.existsSync(path.join(dir, 'store.json'));
}

/** 选数据目录：环境变量 > 程序目录 userdata/ > %APPDATA%\<dataDirName> */
function pickBase({ envDir, exeBase, appData, brand, writable = writableDir }) {
  if (envDir && writable(envDir)) return { dir: path.resolve(envDir), kind: 'env' };
  if (exeBase && writable(exeBase)) return { dir: exeBase, kind: 'portable' };
  return { dir: path.join(appData, dataDirName(brand)), kind: 'appdata' };
}

function dataDirName(brand) {
  const n = String((brand && (brand.dataDirName || brand.name)) || 'M-shadow Studio').replace(/[\\/:*?"<>|]/g, '_');
  return n.trim() || 'M-shadow Studio';
}

/** 旧目录候选：系统 userData（原版位置）+ brand.legacyDataDirs（以后改名时把旧名字加进去） */
function legacyDirs({ userData, appData, brand }) {
  const list = [userData, ...((brand && brand.legacyDataDirs) || []).map((n) => path.join(appData, n))];
  return [...new Set(list.filter(Boolean).map((d) => path.resolve(d)))];
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
}

/**
 * 第一次使用 newDir 时从旧目录复制数据（只复制、不移动、不覆盖）。
 * 返回 { migrated: false, reason } 或 { migrated: true, from, copied }
 */
function migrateInto(newDir, candidates, { version = '', now = () => new Date().toISOString() } = {}) {
  const target = path.resolve(newDir);
  if (fs.existsSync(path.join(target, MARKER))) return { migrated: false, reason: 'marked' };
  if (hasData(target)) return { migrated: false, reason: 'has-data' };
  const from = candidates.map((d) => path.resolve(d)).find((d) => d !== target && hasData(d));
  if (!from) return { migrated: false, reason: 'no-source' };
  fs.mkdirSync(target, { recursive: true });
  const copied = [];
  for (const name of COPY_LIST) {
    if (NEVER_COPY.includes(name)) continue;
    const src = path.join(from, name);
    const dst = path.join(target, name);
    if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
    try {
      fs.cpSync(src, dst, { recursive: true, errorOnExist: false, force: false });
      copied.push(name);
    } catch (_) {}
  }
  // store.json 里的媒体 / 配音路径指向旧目录：改成新目录里复制过来的那份（旧目录原样保留）
  let rebased = 0;
  try {
    rebased = rebaseStoreFile(target);
  } catch (_) {}
  const mark = { from, at: now(), appVersion: version, copied, rebased, skipped: NEVER_COPY, mode: 'copy' };
  fs.writeFileSync(path.join(target, MARKER), JSON.stringify(mark, null, 2));
  return { migrated: true, from, copied, rebased };
}

/** 读迁移标记：{ from, at } 或 null（设置页「数据目录」下显示） */
function readMarker(dir) {
  const m = readJson(path.join(dir, MARKER));
  return m && typeof m.from === 'string' ? { from: m.from, at: String(m.at || '') } : null;
}

/** 写 / 更新 data-dir.json（品牌名、目录名、格式版本）；已有且一致就不动 */
function writeInfo(dir, { brand, kind, version = '', now = () => new Date().toISOString() }) {
  const file = path.join(dir, INFO);
  const old = readJson(file);
  const next = {
    format: DATA_DIR_FORMAT,
    brand: (brand && brand.name) || '',
    dataDirName: dataDirName(brand),
    kind,
    createdAt: (old && old.createdAt) || now(),
    createdBy: (old && old.createdBy) || version,
  };
  if (old && ['format', 'brand', 'dataDirName', 'kind'].every((k) => old[k] === next[k])) return old;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(next, null, 2));
  } catch (_) {}
  return next;
}

module.exports = {
  DATA_DIR_FORMAT,
  MARKER,
  INFO,
  COPY_LIST,
  NEVER_COPY,
  pickBase,
  dataDirName,
  legacyDirs,
  migrateInto,
  writeInfo,
  readMarker,
  hasData,
};
