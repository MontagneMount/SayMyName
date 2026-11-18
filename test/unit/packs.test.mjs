import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';

const { exportPack, importPack, readPack, safeEntryName, LIMITS } = require('../../electron/lib/packs.js');
const { zipSync, strToU8 } = require('fflate');

function sampleDoc(dir) {
  const tts = path.join(dir, 'tts');
  fs.mkdirSync(tts, { recursive: true });
  const media = path.join(dir, 'media', 'd_src');
  fs.mkdirSync(media, { recursive: true });
  const f1 = path.join(tts, 'aaaa1111bbbb2222cccc3333.mp3');
  fs.writeFileSync(f1, Buffer.from('ID3-fake-mp3-one'));
  const f2 = path.join(tts, 'dddd4444eeee5555ffff6666.mp3');
  fs.writeFileSync(f2, Buffer.from('ID3-fake-mp3-two'));
  const pb = path.join(media, 'source.mp3');
  fs.writeFileSync(pb, Buffer.from('original-audio'));
  return {
    id: 'd_src',
    title: 'My Morning',
    sourceType: 'audio',
    sourcePath: 'C:\\Users\\me\\Desktop\\a.mp3',
    playbackPath: pb,
    createdAt: '2026-11-01T00:00:00.000Z',
    duration: 6.5,
    hasTiming: true,
    level: 'A2',
    recordings: [{ wavPath: 'C:\\x.wav' }],
    segments: [
      {
        id: 's1',
        idx: 0,
        text: 'I wake up at seven.',
        zh: '我七点起床。',
        start: 0,
        end: 2.4,
        timed: true,
        ttsKey: 'aaaa1111bbbb2222cccc3333',
        ttsFile: f1,
        ttsDuration: 2.1,
        ttsVoice: 'en-GB-SoniaNeural',
        ttsRate: 1,
        attempts: 3,
        lastRec: { wavPath: '/tmp/r.wav' },
      },
      {
        id: 's2',
        idx: 1,
        text: 'Then I make some tea.',
        zh: '然后我泡茶。',
        start: 2.4,
        end: 6.5,
        timed: true,
        ttsKey: 'dddd4444eeee5555ffff6666',
        ttsFile: f2,
        ttsDuration: 2.6,
        ttsVoice: 'en-GB-SoniaNeural',
        ttsRate: 1,
      },
    ],
  };
}

const KEEP = ['id', 'idx', 'text', 'zh', 'start', 'end', 'timed', 'ttsDuration', 'ttsVoice', 'ttsRate'];

test('往返：句子、译文、时间轴、配音、原声都一致，本机字段被去掉', (t) => {
  const dir = tmpDir(t);
  const doc = sampleDoc(dir);
  const out = path.join(dir, 'out', 'a.mspack');
  const r = exportPack([doc], {
    out,
    withAudio: true,
    withMedia: true,
    meta: { license: 'CC0', source: 'original' },
    app: { name: 'test', version: '1' },
  });
  assert.equal(r.audio, 2);
  assert.ok(fs.existsSync(out));
  const raw = fs.readFileSync(out).toString('latin1');
  assert.ok(!raw.includes('Desktop'), '绝对路径没有进包');

  const dirs = { media: path.join(dir, 'm2'), tts: path.join(dir, 't2') };
  const { manifest, docs } = importPack(out, { dirs });
  assert.equal(manifest.license, 'CC0');
  assert.equal(docs.length, 1);
  const d = docs[0];
  assert.notEqual(d.id, 'd_src');
  assert.equal(d.title, doc.title);
  assert.equal(d.level, 'A2');
  assert.equal(d.duration, 6.5);
  assert.equal(d.hasTiming, true);
  assert.equal(d.sourcePath, null);
  assert.equal(d.recordings, undefined);
  assert.equal(d.pack.id, manifest.id);
  for (let i = 0; i < 2; i++) {
    for (const k of KEEP) assert.deepEqual(d.segments[i][k], doc.segments[i][k], `seg ${i} ${k}`);
    assert.equal(d.segments[i].attempts, undefined);
    assert.equal(d.segments[i].lastRec, undefined);
    assert.deepEqual(fs.readFileSync(d.segments[i].ttsFile), fs.readFileSync(doc.segments[i].ttsFile));
    assert.ok(d.segments[i].ttsFile.startsWith(dirs.tts));
  }
  assert.ok(d.playbackPath.startsWith(path.join(dirs.media, d.id)));
  assert.equal(fs.readFileSync(d.playbackPath, 'utf8'), 'original-audio');
});

test('不带音频导出：没有 audio 字段，导入后需要重新配音', (t) => {
  const dir = tmpDir(t);
  const out = path.join(dir, 'b.mspack');
  exportPack([sampleDoc(dir)], { out, withAudio: false });
  const { docs } = importPack(out, { dirs: { media: path.join(dir, 'm'), tts: path.join(dir, 't') } });
  assert.equal(docs[0].segments[0].ttsFile, undefined);
  assert.equal(docs[0].playbackPath, null);
  assert.equal(docs[0].ttsDone, 0);
});

function writeZip(file, entries) {
  const files = {};
  for (const [k, v] of Object.entries(entries)) files[k] = typeof v === 'string' ? strToU8(v) : v;
  fs.writeFileSync(file, zipSync(files));
  return file;
}
const goodManifest = (extra = {}) =>
  JSON.stringify({
    format: 'mspack',
    version: 1,
    kind: 'docs',
    id: 'p_x',
    title: 'x',
    docs: [{ id: 'd1', file: 'docs/d1.json' }],
    ...extra,
  });
const goodDoc = JSON.stringify({ title: 't', segments: [{ id: 's1', text: 'Hi.' }] });

test('恶意包都被拒绝：../ 路径、manifest 缺失、版本过新、文件声明不符、不是 zip', (t) => {
  const dir = tmpDir(t);
  const dirs = { media: path.join(dir, 'm'), tts: path.join(dir, 't') };
  const bad = (name, entries) => writeZip(path.join(dir, name), entries);
  assert.throws(
    () =>
      importPack(bad('slip.mspack', { 'manifest.json': goodManifest(), 'docs/d1.json': goodDoc, '../evil.txt': 'x' }), {
        dirs,
      }),
    /不安全的路径/,
  );
  assert.throws(() => importPack(bad('nomani.mspack', { 'docs/d1.json': goodDoc }), { dirs }), /缺少 manifest/);
  assert.throws(
    () =>
      importPack(bad('ver.mspack', { 'manifest.json': goodManifest({ version: 9 }), 'docs/d1.json': goodDoc }), {
        dirs,
      }),
    /升级软件/,
  );
  assert.throws(
    () => importPack(bad('fmt.mspack', { 'manifest.json': goodManifest({ format: 'zip' }) }), { dirs }),
    /format/,
  );
  assert.throws(
    () =>
      importPack(
        bad('file.mspack', {
          'manifest.json': goodManifest({ docs: [{ id: 'd1', file: '../../x.json' }] }),
          'docs/d1.json': goodDoc,
        }),
        { dirs },
      ),
    /docs\/<id>\.json/,
  );
  assert.throws(
    () =>
      importPack(
        bad('audio.mspack', {
          'manifest.json': goodManifest(),
          'docs/d1.json': JSON.stringify({
            title: 't',
            segments: [{ id: 's1', text: 'Hi.', audio: '../../../Windows/x.mp3' }],
          }),
        }),
        { dirs },
      ),
    /audio 路径不对/,
  );
  assert.throws(
    () => importPack(bad('missing.mspack', { 'manifest.json': goodManifest() }), { dirs }),
    /缺少 docs\/d1\.json/,
  );
  fs.writeFileSync(path.join(dir, 'junk.mspack'), 'not a zip at all');
  assert.throws(() => importPack(path.join(dir, 'junk.mspack'), { dirs }), /不是有效的素材包/);
  assert.ok(!fs.existsSync(dirs.media) || fs.readdirSync(dirs.media).length === 0, '失败时什么都没写');
});

test('超大文件被拒绝（按 zip 里声明的解压大小判断，不真的解压）', (t) => {
  const dir = tmpDir(t);
  const old = LIMITS.entryBytes;
  LIMITS.entryBytes = 1000;
  t.after(() => (LIMITS.entryBytes = old));
  const f = writeZip(path.join(dir, 'big.mspack'), {
    'manifest.json': goodManifest(),
    'docs/d1.json': goodDoc,
    'audio/d1/s1.mp3': new Uint8Array(5000),
  });
  assert.throws(() => readPack(f), /太大/);
});

test('safeEntryName', () => {
  for (const ok of ['manifest.json', 'docs/d1.json', 'audio/d1/s1.mp3', 'docs/'])
    assert.equal(safeEntryName(ok), true, ok);
  for (const bad of ['../a', 'a/../../b', '/etc/passwd', 'C:/x', 'C:x', 'a\\b', 'a//b', './a', '', 'a\u0001b'])
    assert.equal(safeEntryName(bad), false, bad);
});
