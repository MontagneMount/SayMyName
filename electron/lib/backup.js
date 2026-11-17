/**
 * 2.7.1 备份与恢复（第一步：数据清单 → 备份 → 覆盖恢复 → 每日自动备份）
 * 备份文件 .msbackup 是 zip（fflate）：backup.json（说明）+ 数据目录里的相对路径。
 * API Key（secrets.json）永远不进备份：它用本机加密，换电脑也解不开；恢复后保留当前电脑上的 Key。
 */
const fs = require('fs');
const path = require('path');
const { zipSync, unzipSync, strToU8, strFromU8 } = require('fflate');
const { sanitizeIndex } = require('./history');

const FORMAT = 'msbackup';
const VERSION = 1;
const AUTO_PREFIX = 'auto-';

/** 数据清单：新增数据文件只要在这里登记一次。big=true 的默认不带 */
const DATA_MANIFEST = [
  { name: 'store.json', label: '素材列表和设置' },
  { name: 'vocab.json', label: '生词本' },
  { name: 'dict-cache.json', label: '查词缓存' },
  { name: 'mywords.json', label: '我的难词' },
  { name: 'mistakes.json', label: '错题本' },
  { name: 'badges.json', label: '成就徽章' },
  { name: 'llm-usage.json', label: 'AI 用量' },
  { name: 'activity', dir: true, label: '学习记录' },
  { name: 'recordings', dir: true, label: '跟读录音和历史', option: 'recordings' },
  { name: 'media', dir: true, label: '原声媒体', option: 'media', big: true },
  { name: 'tts', dir: true, label: '配音缓存', option: 'media', big: true },
];
const NEVER = new Set(['secrets.json']);
const MAX_BYTES = 1.5 * 1024 * 1024 * 1024; // 整个读进内存打包，超过就让用户别带媒体

function walk(dir, rel, out) {
  let list = [];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch (_) {
    return;
  }
  for (const e of list) {
    const abs = path.join(dir, e.name);
    const r = rel + '/' + e.name;
    if (e.isDirectory()) walk(abs, r, out);
    else if (e.isFile()) out.push({ rel: r, abs });
  }
}

/** 按清单列出要备份的文件；opts.recordings 默认带，opts.media 默认不带 */
function collectFiles(base, { recordings = true, media = false } = {}) {
  const out = [];
  for (const it of DATA_MANIFEST) {
    if (it.option === 'recordings' && !recordings) continue;
    if (it.option === 'media' && !media) continue;
    const abs = path.join(base, it.name);
    if (!fs.existsSync(abs)) continue;
    if (it.dir) walk(abs, it.name, out);
    else out.push({ rel: it.name, abs });
  }
  return out;
}

/** 备份里允许出现的路径：清单里的顶层名字、不能有 .. / 绝对路径 / 盘符 */
function safeRel(rel) {
  const r = String(rel || '').replace(/\\/g, '/');
  if (!r || r.startsWith('/') || /^[A-Za-z]:/.test(r) || r.split('/').some((p) => p === '..' || p === '')) return null;
  const top = r.split('/')[0];
  if (NEVER.has(top)) return null;
  const it = DATA_MANIFEST.find((x) => x.name === top);
  if (!it) return null;
  if (!it.dir && r !== top) return null;
  return r;
}

function createBackup(base, out, opts = {}, meta = {}) {
  const files = collectFiles(base, opts);
  let total = 0;
  const z = {};
  for (const f of files) {
    const st = fs.statSync(f.abs);
    total += st.size;
    if (total > MAX_BYTES) throw new Error('数据太大（超过 1.5 GB），请不勾选「原声媒体和配音缓存」再备份');
    z[f.rel] = [fs.readFileSync(f.abs), { mtime: st.mtime }];
  }
  const info = {
    format: FORMAT,
    version: VERSION,
    createdAt: new Date().toISOString(),
    files: files.length,
    bytes: total,
    options: { recordings: opts.recordings !== false, media: !!opts.media },
    ...meta,
  };
  z['backup.json'] = strToU8(JSON.stringify(info, null, 2));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tmp = out + '.part';
  fs.writeFileSync(tmp, zipSync(z, { level: 6 }));
  fs.renameSync(tmp, out);
  return { file: out, ...info };
}

/** 读取并校验备份；路径不安全的条目直接拒绝整个文件 */
function readBackup(file) {
  let entries;
  try {
    entries = unzipSync(new Uint8Array(fs.readFileSync(file)));
  } catch (_) {
    throw new Error('不是有效的备份文件（zip 读不出来）');
  }
  if (!entries['backup.json']) throw new Error('不是本程序的备份文件（缺 backup.json）');
  let info;
  try {
    info = JSON.parse(strFromU8(entries['backup.json']));
  } catch (_) {
    throw new Error('备份说明 backup.json 损坏');
  }
  if (info.format !== FORMAT) throw new Error('不是本程序的备份文件');
  if (info.version > VERSION) throw new Error('这个备份来自更新版本的程序，请先升级');
  const files = {};
  for (const [k, v] of Object.entries(entries)) {
    if (k === 'backup.json' || k.endsWith('/')) continue;
    const r = safeRel(k);
    if (!r) throw new Error('备份文件里有不安全的路径，已拒绝：' + k);
    files[r] = v;
  }
  // 录音索引里的路径只能是同目录的相对文件名：绝对路径（可能指向数据目录外）在这里就改掉，清理录音时也不会越界
  for (const r of Object.keys(files)) {
    const m = /^recordings\/([^/]+)\/index\.json$/.exec(r);
    if (!m) continue;
    let data;
    try {
      data = JSON.parse(strFromU8(files[r]));
    } catch (_) {
      delete files[r]; // 坏的索引不恢复（录音文件还在，只是没有历史）
      continue;
    }
    const dir = `recordings/${m[1]}/`;
    const fixed = sanitizeIndex(data, (name) => !!files[dir + name]);
    files[r] = strToU8(JSON.stringify(fixed.data));
  }
  return { info, files };
}

/**
 * 覆盖恢复：备份里出现的每个顶层项（文件或目录）整体替换；备份里没有的保持不动（比如没带媒体时，当前媒体保留）。
 * before(): 恢复前调用，用来先自动备份当前数据（必须成功才继续）
 */
function restoreBackup(base, file, { before } = {}) {
  const { info, files } = readBackup(file);
  const tops = new Set(Object.keys(files).map((r) => r.split('/')[0]));
  const safety = before ? before() : null;
  for (const top of tops) {
    const abs = path.join(base, top);
    fs.rmSync(abs, { recursive: true, force: true });
  }
  for (const [r, data] of Object.entries(files)) {
    const abs = path.join(base, ...r.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, data);
  }
  return { info, restored: Object.keys(files).length, items: [...tops], safety };
}

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 每天第一次启动做一份轻量备份（不带录音和媒体），只留最近 keep 份 */
function autoBackup(base, backupsDir, { now = new Date(), keep = 7, meta = {} } = {}) {
  fs.mkdirSync(backupsDir, { recursive: true });
  const name = `${AUTO_PREFIX}${dayKey(now)}.msbackup`;
  const out = path.join(backupsDir, name);
  let made = null;
  if (!fs.existsSync(out)) made = createBackup(base, out, { recordings: false, media: false }, { auto: true, ...meta });
  const autos = fs
    .readdirSync(backupsDir)
    .filter((n) => n.startsWith(AUTO_PREFIX) && n.endsWith('.msbackup'))
    .sort();
  const removed = [];
  while (autos.length > keep) {
    const n = autos.shift();
    fs.rmSync(path.join(backupsDir, n), { force: true });
    removed.push(n);
  }
  return { made, removed };
}

function listBackups(backupsDir) {
  try {
    return fs
      .readdirSync(backupsDir)
      .filter((n) => n.endsWith('.msbackup'))
      .map((n) => {
        const st = fs.statSync(path.join(backupsDir, n));
        return {
          name: n,
          file: path.join(backupsDir, n),
          bytes: st.size,
          mtime: st.mtime.toISOString(),
          auto: n.startsWith(AUTO_PREFIX),
        };
      })
      .sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
  } catch (_) {
    return [];
  }
}

module.exports = {
  DATA_MANIFEST,
  collectFiles,
  safeRel,
  createBackup,
  readBackup,
  restoreBackup,
  autoBackup,
  listBackups,
};
