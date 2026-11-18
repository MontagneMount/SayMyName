import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dd = require('../../electron/lib/dataDir.js');
const BRAND = require('../../electron/brand.json');
const { PROTOCOL } = require('../../electron/lib/protocol.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ms-datadir-'));
const write = (f, s) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, s);
};

test('品牌占位不变：名字、.mspack、mshadow:// 都照旧，数据目录名独立于原版', () => {
  assert.equal(BRAND.name, 'M-shadow Studio');
  assert.equal(BRAND.packExt, 'mspack');
  assert.equal(PROTOCOL, 'mshadow');
  assert.ok(
    BRAND.dataDirName && BRAND.dataDirName !== BRAND.upstream.name,
    '数据目录不能和原版的 %APPDATA%\\M-shadow Studio 同名',
  );
  assert.ok(Array.isArray(BRAND.legacyDataDirs));
  assert.equal(dd.dataDirName({ name: 'A/B' }), 'A_B');
});

test('选目录：环境变量 > 程序目录 userdata/ > %APPDATA%\\<dataDirName>（不再用系统 userData）', () => {
  const ok = () => true;
  const no = () => false;
  const appData = path.join(os.tmpdir(), 'AppData');
  assert.deepEqual(dd.pickBase({ envDir: '/x/env', exeBase: '/x/userdata', appData, brand: BRAND, writable: ok }), {
    dir: path.resolve('/x/env'),
    kind: 'env',
  });
  assert.deepEqual(dd.pickBase({ exeBase: '/x/userdata', appData, brand: BRAND, writable: ok }), {
    dir: '/x/userdata',
    kind: 'portable',
  });
  assert.deepEqual(dd.pickBase({ exeBase: '/x/userdata', appData, brand: BRAND, writable: no }), {
    dir: path.join(appData, BRAND.dataDirName),
    kind: 'appdata',
  });
});

test('第一次用新目录：从旧目录只复制、不移动，不带 secrets.json，路径改到新目录，写迁移标记；第二次不再复制', () => {
  const root = tmp();
  const oldDir = path.join(root, 'M-shadow Studio');
  const newDir = path.join(root, 'M-shadow Studio Data');
  const tts = path.join(oldDir, 'tts', 'k1.mp3');
  write(tts, 'mp3');
  write(
    path.join(oldDir, 'store.json'),
    JSON.stringify({ docs: [{ id: 'd1', segments: [{ id: 's1', ttsFile: tts }] }] }),
  );
  write(path.join(oldDir, 'vocab.json'), '{"words":[]}');
  write(path.join(oldDir, 'secrets.json'), '{"k":"enc"}');
  write(path.join(oldDir, 'Local Storage', 'leveldb', 'x'), 'chromium');
  const r = dd.migrateInto(newDir, [path.join(root, 'empty'), oldDir], { version: '9.9.9', now: () => 'T' });
  assert.equal(r.migrated, true);
  assert.equal(r.from, path.resolve(oldDir));
  assert.ok(r.copied.includes('store.json') && r.copied.includes('vocab.json') && r.copied.includes('tts'));
  assert.ok(!fs.existsSync(path.join(newDir, 'secrets.json')), 'API Key 不复制');
  assert.ok(!fs.existsSync(path.join(newDir, 'Local Storage')), '浏览器缓存不复制');
  assert.ok(fs.existsSync(path.join(oldDir, 'store.json')) && fs.existsSync(tts), '旧目录原样保留');
  const st = JSON.parse(fs.readFileSync(path.join(newDir, 'store.json'), 'utf8'));
  assert.equal(st.docs[0].segments[0].ttsFile, path.join(newDir, 'tts', 'k1.mp3'));
  const mark = JSON.parse(fs.readFileSync(path.join(newDir, dd.MARKER), 'utf8'));
  assert.equal(mark.from, path.resolve(oldDir));
  assert.equal(mark.mode, 'copy');
  assert.equal(mark.appVersion, '9.9.9');
  assert.deepEqual(mark.skipped, ['secrets.json']);
  // 标记过就不再复制（旧目录后来又有了新数据也不管）
  write(path.join(oldDir, 'mywords.json'), '{}');
  assert.deepEqual(dd.migrateInto(newDir, [oldDir]), { migrated: false, reason: 'marked' });
  assert.ok(!fs.existsSync(path.join(newDir, 'mywords.json')));
  fs.rmSync(root, { recursive: true, force: true });
});

test('新目录已经有数据（老的绿色版用户）或者没有旧数据：不复制、不写标记', () => {
  const root = tmp();
  const oldDir = path.join(root, 'old');
  const newDir = path.join(root, 'new');
  write(path.join(oldDir, 'store.json'), '{"docs":[]}');
  write(path.join(newDir, 'store.json'), '{"docs":[{"id":"mine"}]}');
  assert.deepEqual(dd.migrateInto(newDir, [oldDir]), { migrated: false, reason: 'has-data' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(newDir, 'store.json'), 'utf8')).docs[0].id, 'mine');
  assert.deepEqual(dd.migrateInto(path.join(root, 'fresh'), [path.join(root, 'none')]), {
    migrated: false,
    reason: 'no-source',
  });
  assert.ok(!fs.existsSync(path.join(newDir, dd.MARKER)));
  fs.rmSync(root, { recursive: true, force: true });
});

test('旧目录候选：系统 userData + brand.legacyDataDirs（以后改名时加旧名字），去重', () => {
  const appData = path.resolve('/AppData');
  const list = dd.legacyDirs({
    userData: path.join(appData, 'M-shadow Studio'),
    appData,
    brand: { legacyDataDirs: ['M-shadow Studio', 'Old Name'] },
  });
  assert.deepEqual(list, [path.join(appData, 'M-shadow Studio'), path.join(appData, 'Old Name')]);
});

test('data-dir.json 记录品牌和目录格式，内容不变时不重写', () => {
  const root = tmp();
  const a = dd.writeInfo(root, { brand: BRAND, kind: 'portable', version: '1.0.0', now: () => 'T1' });
  assert.equal(a.format, dd.DATA_DIR_FORMAT);
  assert.equal(a.brand, BRAND.name);
  assert.equal(a.dataDirName, BRAND.dataDirName);
  const b = dd.writeInfo(root, { brand: BRAND, kind: 'portable', version: '2.0.0', now: () => 'T2' });
  assert.equal(b.createdAt, 'T1');
  assert.equal(b.createdBy, '1.0.0');
  const c = dd.writeInfo(root, { brand: { ...BRAND, name: 'New' }, kind: 'portable', now: () => 'T3' });
  assert.equal(c.brand, 'New');
  assert.equal(c.createdAt, 'T1');
  fs.rmSync(root, { recursive: true, force: true });
});

test('迁移标记和 data-dir.json 不进备份；secrets.json 永远不复制', () => {
  const { DATA_MANIFEST } = require('../../electron/lib/backup.js');
  const names = DATA_MANIFEST.map((x) => x.name);
  assert.ok(!names.includes(dd.MARKER) && !names.includes(dd.INFO));
  assert.ok(!dd.COPY_LIST.includes('secrets.json'));
});
