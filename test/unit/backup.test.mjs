import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { zipSync, strToU8 } = require('fflate');
const {
  createBackup,
  restoreBackup,
  readBackup,
  autoBackup,
  safeRel,
  collectFiles,
} = require('../../electron/lib/backup.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'msb-'));
const put = (base, rel, data) => {
  const p = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
};
const hashes = (base, files) =>
  Object.fromEntries(
    files.map((r) => [
      r,
      crypto
        .createHash('sha1')
        .update(fs.readFileSync(path.join(base, ...r.split('/'))))
        .digest('hex'),
    ]),
  );

function seed(base) {
  put(base, 'store.json', '{"docs":[1]}');
  put(base, 'vocab.json', '{"journey":{}}');
  put(base, 'activity/2026-11.jsonl', '{"type":"x"}\n');
  put(base, 'activity/daily.json', '{}');
  put(base, 'recordings/d1/history.json', '[]');
  put(base, 'recordings/d1/a.wav', Buffer.from([1, 2, 3, 4]));
  put(base, 'media/d1/audio.wav', Buffer.alloc(100, 7));
  put(base, 'secrets.json', '{"k":"enc"}');
}

test('备份往返：清空后恢复，逐个文件哈希一致；secrets.json 不进备份', () => {
  const a = tmp();
  seed(a);
  const rels = [
    'store.json',
    'vocab.json',
    'activity/2026-11.jsonl',
    'activity/daily.json',
    'recordings/d1/history.json',
    'recordings/d1/a.wav',
    'media/d1/audio.wav',
  ];
  const before = hashes(a, rels);
  const out = path.join(tmp(), 'x.msbackup');
  const info = createBackup(a, out, { recordings: true, media: true });
  assert.equal(info.files, rels.length);
  const { files } = readBackup(out);
  assert.equal(files['secrets.json'], undefined);
  const b = tmp();
  put(b, 'secrets.json', '{"k":"mine"}');
  put(b, 'store.json', '{"old":true}');
  let called = 0;
  const r = restoreBackup(b, out, { before: () => ++called });
  assert.equal(called, 1, '恢复前先自动备份');
  assert.equal(r.restored, rels.length);
  assert.deepEqual(hashes(b, rels), before);
  assert.equal(fs.readFileSync(path.join(b, 'secrets.json'), 'utf8'), '{"k":"mine"}', '本机 Key 保留');
});

test('轻量备份不带媒体；恢复时备份里没有的目录保持不动', () => {
  const a = tmp();
  seed(a);
  assert.ok(!collectFiles(a).some((f) => f.rel.startsWith('media/')));
  const out = path.join(tmp(), 'light.msbackup');
  createBackup(a, out, { recordings: false });
  const b = tmp();
  put(b, 'media/keep/audio.wav', 'x');
  put(b, 'recordings/old/history.json', 'old');
  restoreBackup(b, out);
  assert.ok(fs.existsSync(path.join(b, 'media/keep/audio.wav')));
  assert.ok(fs.existsSync(path.join(b, 'recordings/old/history.json')));
  assert.ok(fs.existsSync(path.join(b, 'store.json')));
});

test('恶意备份：路径穿越、绝对路径、清单外文件、secrets 都被拒绝', () => {
  assert.equal(safeRel('../evil'), null);
  assert.equal(safeRel('activity/../../evil'), null);
  assert.equal(safeRel('/etc/passwd'), null);
  assert.equal(safeRel('C:/x'), null);
  assert.equal(safeRel('secrets.json'), null);
  assert.equal(safeRel('random.exe'), null);
  assert.equal(safeRel('store.json/x'), null);
  assert.equal(safeRel('activity/daily.json'), 'activity/daily.json');
  const bad = path.join(tmp(), 'bad.msbackup');
  fs.writeFileSync(
    bad,
    zipSync({ 'backup.json': strToU8('{"format":"msbackup","version":1}'), 'activity/../../evil.txt': strToU8('x') }),
  );
  const b = tmp();
  assert.throws(() => restoreBackup(b, bad), /不安全/);
  assert.ok(!fs.existsSync(path.join(b, 'store.json')));
  const notOurs = path.join(tmp(), 'n.msbackup');
  fs.writeFileSync(notOurs, zipSync({ 'a.txt': strToU8('x') }));
  assert.throws(() => readBackup(notOurs), /backup\.json/);
});

test('自动备份：每天一份，只留最近 7 份', () => {
  const a = tmp();
  seed(a);
  const dir = path.join(tmp(), 'backups');
  for (let d = 1; d <= 9; d++) autoBackup(a, dir, { now: new Date(2026, 10, d) });
  const again = autoBackup(a, dir, { now: new Date(2026, 10, 9) });
  assert.equal(again.made, null, '同一天不重复');
  const names = fs.readdirSync(dir).sort();
  assert.equal(names.length, 7);
  assert.equal(names[0], 'auto-2026-11-03.msbackup');
  const { files } = readBackup(path.join(dir, names[6]));
  assert.ok(!Object.keys(files).some((r) => r.startsWith('recordings/') || r.startsWith('media/')));
});
