import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { exportWebPack, importWebPack, previewWebPack, safeEntryName } from '../../src/platform/webPack.js';
import { createWebPlatform } from '../../src/platform/web.js';
import { createDocStore, createMemoryBackend } from '../../src/platform/webStore.js';

const require = createRequire(import.meta.url);
const packs = require('../../electron/lib/packs.js');

const doc = (id = 'w1') => ({
  id,
  title: 'Tea talk',
  sourceType: 'text',
  sourcePath: 'C:\\Users\\me\\tea.txt',
  createdAt: '2026-11-17T00:00:00Z',
  hasTiming: false,
  duration: 6,
  lang: 'ja',
  lastIdx: 1,
  segments: [
    { id: 's0', text: 'I like tea.', start: 0, end: 2, zh: '我喜欢茶。', bestScore: 90, recordings: ['x'] },
    { id: 's1', text: 'Do you?', start: 2, end: 3, ttsFile: '/home/me/a.mp3' },
  ],
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'webpack-'));

test('3.2 网页版素材包：导出只含文字，私有字段和绝对路径去掉，往返后分配新 id', () => {
  const r = exportWebPack([doc()], { meta: { createdAt: '2026-11-17T00:00:00Z' } });
  assert.equal(r.name, 'Tea_talk.mspack');
  const files = unzipSync(r.bytes);
  assert.deepEqual(Object.keys(files).sort(), ['docs/w1.json', 'manifest.json']);
  const m = JSON.parse(strFromU8(files['manifest.json']));
  assert.equal(m.format, 'mspack');
  assert.equal(m.docs[0].hasAudio, false);
  const d = JSON.parse(strFromU8(files['docs/w1.json']));
  assert.equal(d.sourcePath, undefined);
  assert.equal(d.lastIdx, undefined);
  assert.equal(d.segments[0].bestScore, undefined);
  assert.equal(d.segments[0].recordings, undefined);
  assert.equal(d.segments[1].ttsFile, undefined);
  assert.equal(d.segments[0].zh, '我喜欢茶。');
  const back = importWebPack(r.bytes);
  assert.equal(back.docs.length, 1);
  assert.notEqual(back.docs[0].id, 'w1');
  assert.equal(back.docs[0].lang, 'ja');
  assert.equal(back.docs[0].segments[1].text, 'Do you?');
  assert.equal(back.docs[0].pack.docId, 'w1');
  assert.equal(back.skippedAudio, 0);
});

test('3.2 网页版素材包：桌面版能导入网页版导出的包', () => {
  const dir = tmp();
  const file = path.join(dir, 'a.mspack');
  fs.writeFileSync(file, exportWebPack([doc('a'), doc('b')]).bytes);
  const r = packs.importPack(file, { dirs: { media: path.join(dir, 'm'), tts: path.join(dir, 't') } });
  assert.equal(r.docs.length, 2);
  assert.equal(r.manifest.title, 'Tea talk 等 2 篇');
  assert.equal(r.docs[0].segments[0].text, 'I like tea.');
});

test('3.2 网页版素材包：能导入桌面版带配音的包，配音跳过并计数', () => {
  const dir = tmp();
  const mp3 = path.join(dir, 's0.mp3');
  fs.writeFileSync(mp3, Buffer.from([1, 2, 3]));
  const src = doc('d1');
  src.segments[0].ttsFile = mp3;
  const out = path.join(dir, 'd.mspack');
  packs.exportPack([src], { out, withAudio: true });
  const r = importWebPack(fs.readFileSync(out));
  assert.equal(r.docs.length, 1);
  assert.equal(r.skippedAudio, 1);
  assert.equal(r.docs[0].segments[0].audio, undefined);
  assert.equal(r.docs[0].segments[0].ttsFile, undefined);
  assert.equal(r.docs[0].playbackPath, null);
});

test('3.2 网页版素材包：坏包、不安全路径、版本过新都拒绝', () => {
  assert.throws(() => importWebPack(new Uint8Array([1, 2, 3])), /zip 解析失败/);
  assert.throws(() => importWebPack(zipSync({ 'x.json': strToU8('{}') })), /缺少 manifest/);
  const m = {
    format: 'mspack',
    version: 9,
    kind: 'docs',
    id: 'p1',
    title: 't',
    docs: [{ id: 'a', file: 'docs/a.json' }],
  };
  assert.throws(() => importWebPack(zipSync({ 'manifest.json': strToU8(JSON.stringify(m)) })), /版本 9/);
  assert.throws(
    () => importWebPack(zipSync({ 'manifest.json': strToU8('{}'), '../evil.json': strToU8('{}') })),
    /不安全的路径/,
  );
  m.version = 1;
  assert.throws(() => importWebPack(zipSync({ 'manifest.json': strToU8(JSON.stringify(m)) })), /缺少 docs\/a.json/);
  assert.equal(safeEntryName('docs/a.json'), true);
  assert.equal(safeEntryName('/etc/passwd'), false);
  assert.equal(safeEntryName('C:x'), false);
  assert.throws(() => exportWebPack([]), /没有要导出/);
});

test('3.2 网页版素材包：平台 packExport / packImport 走 IndexedDB', async () => {
  const docs = createDocStore(createMemoryBackend());
  const p = createWebPlatform({ demo: false, docs });
  await docs.upsertDoc(doc('w1'));
  await docs.upsertDoc({ ...doc('w2'), title: 'Second' });
  const all = await p.packExport({});
  assert.equal(all.docs, 2);
  assert.equal(all.web, true);
  assert.match(all.file, /^素材备份_\d{4}-\d\d-\d\d\.mspack$/);
  const one = await p.packExport({ docIds: ['w2'] });
  assert.equal(one.file, 'Second.mspack');
  const bytes = exportWebPack([await docs.getDoc('w1')]).bytes;
  const r = await p.packImport({ name: 'x.mspack', bytes, toString: () => 'x.mspack' });
  assert.equal(r.docs.length, 1);
  assert.equal((await docs.getDocs()).length, 3);
  await assert.rejects(() => p.packImport('C:/x.mspack'));
});

test('3.2 网页版素材包逐篇选择：预览带来源和每篇第一句，only 只导入选中的', async () => {
  const dir = tmp();
  const mp3 = path.join(dir, 's0.mp3');
  fs.writeFileSync(mp3, Buffer.from([1, 2, 3]));
  const a = doc('a');
  a.segments[0].ttsFile = mp3;
  const out = path.join(dir, 'p.mspack');
  packs.exportPack([a, { ...doc('b'), title: 'Second' }], {
    out,
    meta: { id: 'graded', title: 'Graded A1', source: 'original', license: 'CC0-1.0', author: 'Team' },
  });
  const bytes = new Uint8Array(fs.readFileSync(out));
  const pv = previewWebPack(bytes);
  assert.equal(pv.pack.title, 'Graded A1');
  assert.equal(pv.pack.license, 'CC0-1.0');
  assert.equal(pv.pack.author, 'Team');
  assert.deepEqual(
    pv.docs.map((d) => [d.id, d.title, d.sentences, d.preview, d.previewZh, d.audio]),
    [
      ['a', 'Tea talk', 2, 'I like tea.', '我喜欢茶。', 1],
      ['b', 'Second', 2, 'I like tea.', '我喜欢茶。', 0],
    ],
  );
  assert.equal(pv.docs[0].words, 5);
  const r = importWebPack(bytes, { only: ['b'] });
  assert.deepEqual(
    r.docs.map((d) => d.title),
    ['Second'],
  );
  assert.equal(r.skippedAudio, 0);
  assert.equal(r.docs[0].pack.source, 'original');
  assert.equal(r.docs[0].pack.author, 'Team');
  assert.throws(() => importWebPack(bytes, { only: ['zzz'] }), /没有要导入/);

  const docs = createDocStore(createMemoryBackend());
  const p = createWebPlatform({ demo: false, docs });
  const file = { name: 'p.mspack', bytes, toString: () => 'p.mspack' };
  await p.packImport(file, { only: ['a'] });
  const again = await p.packPreview(file);
  assert.deepEqual(
    again.docs.map((d) => d.imported),
    [true, false],
  );
});

test('1.1.6 桌面版素材包预览：字段和网页版一致，带配音 / 原声计数', async () => {
  const { filterPackDocs, packLevels } = await import('../../src/lib/packFilter.js');
  const dir = tmp();
  const mp3 = path.join(dir, 's0.mp3');
  fs.writeFileSync(mp3, Buffer.from([1, 2, 3]));
  const a = doc('a');
  a.segments[0].ttsFile = mp3;
  const out = path.join(dir, 'p.mspack');
  packs.exportPack([a, { ...doc('b'), title: 'Second', level: 'B1' }], {
    out,
    meta: { id: 'graded', title: 'Graded', source: 'original', license: 'CC0-1.0', author: 'Team' },
  });
  const desk = packs.previewPack(out);
  const web = previewWebPack(new Uint8Array(fs.readFileSync(out)));
  const pick = (d) => [d.id, d.title, d.level, d.lang, d.sentences, d.words, d.preview, d.previewZh, d.audio];
  assert.deepEqual(desk.docs.map(pick), web.docs.map(pick));
  assert.equal(desk.docs[0].audio, 1);
  assert.equal(desk.docs[0].media, false);
  assert.equal(desk.pack.author, 'Team');
  const r = packs.importPack(out, { dirs: { media: path.join(dir, 'm'), tts: path.join(dir, 't') }, only: ['b'] });
  assert.deepEqual(
    r.docs.map((d) => [d.title, d.pack.author]),
    [['Second', 'Team']],
  );
  // 搜索 + 等级筛选
  const docs = [
    { id: '1', title: 'The Weekend Market', level: 'A2', preview: 'I go.', previewZh: '' },
    { id: '2', title: 'My Family', level: 'B1', preview: 'We buy fish at the market.', previewZh: '' },
    { id: '3', title: 'School', level: 'A2', preview: 'Hi.', previewZh: '学校' },
  ];
  assert.deepEqual(
    filterPackDocs(docs, { q: 'MARKET' }).map((d) => d.id),
    ['1', '2'],
  );
  assert.deepEqual(
    filterPackDocs(docs, { q: 'market', level: 'A2' }).map((d) => d.id),
    ['1'],
  );
  assert.deepEqual(
    filterPackDocs(docs, { q: '学校' }).map((d) => d.id),
    ['3'],
  );
  assert.equal(filterPackDocs(docs, {}).length, 3);
  assert.deepEqual(packLevels([...docs, { level: 'X' }, { level: 'A1' }]), ['A1', 'A2', 'B1', 'X']);
});
