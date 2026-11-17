import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { zipSync, strToU8 } = require('fflate');
const { restoreBackup, readBackup } = require('../../electron/lib/backup.js');
const { createHistory, sanitizeIndex, isInside } = require('../../electron/lib/history.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'msbs-'));
const info = { format: 'msbackup', version: 1, createdAt: '2026-11-17T00:00:00Z' };

test('审查 2026-11-17：恢复备份时录音索引里的绝对路径被去掉，同名文件改成相对 file', () => {
  const outside = path.join(tmp(), 'victim.txt');
  fs.writeFileSync(outside, 'keep me');
  const idx = {
    schemaVersion: 1,
    docId: 'd1',
    segs: {
      s1: [
        { id: 'r1', at: '2026-11-17T00:00:00Z', wavPath: outside, rawPath: outside },
        { id: 'r2', at: '2026-11-17T00:00:01Z', wavPath: 'C:\\\\old\\\\recordings\\\\d1\\\\r2.wav' },
        { id: 'r3', at: '2026-11-17T00:00:02Z', file: '../../evil.wav' },
        { id: 'r4', at: '2026-11-17T00:00:03Z', file: 'r4.wav' },
      ],
    },
  };
  const dir = tmp();
  const file = path.join(dir, 'b.msbackup');
  fs.writeFileSync(
    file,
    zipSync({
      'backup.json': strToU8(JSON.stringify(info)),
      'recordings/d1/index.json': strToU8(JSON.stringify(idx)),
      'recordings/d1/r2.wav': new Uint8Array([1]),
      'recordings/d1/r4.wav': new Uint8Array([2]),
    }),
  );
  const { files } = readBackup(file);
  const got = JSON.parse(Buffer.from(files['recordings/d1/index.json']).toString('utf8')).segs.s1;
  assert.deepEqual(
    got.map((r) => [r.id, r.file || null, r.wavPath || null, r.rawPath || null]),
    [
      ['r1', null, null, null],
      ['r2', 'r2.wav', null, null],
      ['r3', null, null, null],
      ['r4', 'r4.wav', null, null],
    ],
  );

  // 恢复后清理：录音目录外的文件不会被删
  const base = tmp();
  restoreBackup(base, file);
  const h = createHistory(path.join(base, 'recordings'));
  assert.equal(h.prune('d1', 1), 3);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'keep me');
  assert.equal(fs.existsSync(path.join(base, 'recordings', 'd1', 'r2.wav')), false);
  assert.equal(fs.existsSync(path.join(base, 'recordings', 'd1', 'r4.wav')), true);
});

test('审查 2026-11-17：就算索引被手动改成外部路径，prune / clearSeg 也只删录音目录里的文件', () => {
  const base = tmp();
  const recRoot = path.join(base, 'recordings');
  const outside = path.join(base, 'store.json');
  fs.writeFileSync(outside, '{}');
  fs.mkdirSync(path.join(recRoot, 'd1'), { recursive: true });
  fs.writeFileSync(
    path.join(recRoot, 'd1', 'index.json'),
    JSON.stringify({ segs: { s1: [{ id: 'a', wavPath: outside, rawPath: '/etc/hosts' }, { id: 'b' }] } }),
  );
  const h = createHistory(recRoot);
  h.clearSeg('d1', 's1');
  assert.equal(fs.existsSync(outside), true);
  assert.equal(isInside(recRoot, path.join(recRoot, 'd1', 'x.wav')), true);
  assert.equal(isInside(recRoot, path.join(recRoot, '..', 'store.json')), false);
  assert.equal(isInside(recRoot, recRoot), false);
  assert.equal(sanitizeIndex(null, () => false).data.segs && true, true);
});

const { createBackup, rebasePath } = require('../../electron/lib/backup.js');
const put = (base, rel, data) => {
  const p = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
};

test('审查 2026-11-17：覆盖恢复写盘失败时当前数据（含媒体）原样保留', () => {
  const src = tmp();
  put(src, 'store.json', JSON.stringify({ docs: [] }));
  put(src, 'media/d1/source.mp3', 'NEW-MEDIA');
  put(src, 'vocab.json', '{"new":1}');
  const file = path.join(tmp(), 'b.msbackup');
  createBackup(src, file, { media: true });

  const base = tmp();
  put(base, 'store.json', '{"docs":[{"id":"cur"}]}');
  put(base, 'media/d0/source.mp3', 'CUR-MEDIA');
  put(base, 'vocab.json', '{"cur":1}');
  // 写到第二个文件时“磁盘满”
  let n = 0;
  const failing = (p, d) => {
    if (++n === 2) throw new Error('ENOSPC');
    fs.writeFileSync(p, d);
  };
  assert.throws(() => restoreBackup(base, file, { writeFile: failing }), /当前数据没有改动/);
  assert.equal(fs.readFileSync(path.join(base, 'media/d0/source.mp3'), 'utf8'), 'CUR-MEDIA');
  assert.equal(fs.readFileSync(path.join(base, 'vocab.json'), 'utf8'), '{"cur":1}');
  // 交换到一半失败：已经换过去的也退回来
  let k = 0;
  const failingRename = (a, b) => {
    if (++k === 3) throw new Error('EBUSY');
    fs.renameSync(a, b);
  };
  assert.throws(() => restoreBackup(base, file, { rename: failingRename }), /已退回原来的数据/);
  assert.equal(fs.readFileSync(path.join(base, 'media/d0/source.mp3'), 'utf8'), 'CUR-MEDIA');
  assert.equal(fs.readFileSync(path.join(base, 'store.json'), 'utf8'), '{"docs":[{"id":"cur"}]}');
  assert.equal(fs.readFileSync(path.join(base, 'vocab.json'), 'utf8'), '{"cur":1}');
  assert.deepEqual(
    fs.readdirSync(base).filter((x) => x.startsWith('.restore')),
    [],
  );
  // 正常恢复
  restoreBackup(base, file);
  assert.equal(fs.readFileSync(path.join(base, 'media/d1/source.mp3'), 'utf8'), 'NEW-MEDIA');
  assert.equal(fs.existsSync(path.join(base, 'media/d0')), false);
});

test('审查 2026-11-17：换盘恢复后素材里的原声、配音、录音路径换到当前数据目录', () => {
  const src = tmp();
  const oldBase = 'D:\\\\old\\\\userdata';
  put(
    src,
    'store.json',
    JSON.stringify({
      docs: [
        {
          id: 'd1',
          playbackPath: `${oldBase}\\\\media\\\\d1\\\\source.mp3`,
          docDir: `${oldBase}\\\\media\\\\d1`,
          sourcePath: 'D:\\\\Music\\\\talk.mp3',
          segments: [
            {
              id: 's1',
              ttsFile: '/mnt/old/userdata/tts/abc.mp3',
              lastRec: { wavPath: `${oldBase}\\\\recordings\\\\d1\\\\r1.wav` },
            },
            { id: 's2', ttsFile: '/mnt/old/userdata/tts/missing.mp3' },
          ],
        },
      ],
    }),
  );
  put(src, 'media/d1/source.mp3', 'm');
  put(src, 'tts/abc.mp3', 't');
  put(src, 'recordings/d1/r1.wav', 'r');
  const file = path.join(tmp(), 'b.msbackup');
  createBackup(src, file, { media: true, recordings: true });
  const base = tmp();
  const r = restoreBackup(base, file);
  assert.equal(r.rebased, 4);
  const d = JSON.parse(fs.readFileSync(path.join(base, 'store.json'), 'utf8')).docs[0];
  assert.equal(d.playbackPath, path.join(base, 'media', 'd1', 'source.mp3'));
  assert.equal(d.docDir, path.join(base, 'media', 'd1'));
  assert.equal(d.sourcePath, 'D:\\\\Music\\\\talk.mp3');
  assert.equal(d.segments[0].ttsFile, path.join(base, 'tts', 'abc.mp3'));
  assert.equal(d.segments[0].lastRec.wavPath, path.join(base, 'recordings', 'd1', 'r1.wav'));
  assert.equal(d.segments[1].ttsFile, '/mnt/old/userdata/tts/missing.mp3');
  assert.equal(rebasePath('/x/media/../../etc/passwd', base), '/x/media/../../etc/passwd');
});
