import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { splitSentencesWeb, splitSentencesCjkWeb, buildWebDoc } from '../../src/platform/webImport.js';
const require = createRequire(import.meta.url);
const { splitSentencesCjk } = require('../../electron/lib/lang.js');
import { createWebPlatform } from '../../src/platform/web.js';
import { createDocStore, createMemoryBackend } from '../../src/platform/webStore.js';

test('3.2 网页版粘贴导入：英语、日语断句，换行是硬断点', () => {
  assert.deepEqual(splitSentencesWeb('I like tea. Do you?\nYes!'), ['I like tea.', 'Do you?', 'Yes!']);
  assert.deepEqual(splitSentencesWeb('今日は晴れです。明日も行きます！', 'ja'), [
    '今日は晴れです。',
    '明日も行きます！',
  ]);
  assert.deepEqual(splitSentencesWeb('   '), []);
});

test('3.2 网页版粘贴导入：素材结构和桌面端一致，时间轴递增，英语不带 lang', () => {
  const d = buildWebDoc('I like tea. Do you like coffee? Yes, I do.', { now: () => new Date('2026-11-17T00:00:00Z') });
  assert.equal(d.sourceType, 'text');
  assert.equal(d.pasted, true);
  assert.equal('lang' in d, false);
  assert.deepEqual(
    d.segments.map((s) => s.id),
    ['s1', 's2', 's3'],
  );
  for (let i = 1; i < d.segments.length; i++) assert.ok(d.segments[i].start >= d.segments[i - 1].end);
  assert.equal(buildWebDoc('今日は晴れです。', { lang: 'ja' }).lang, 'ja');
  assert.throws(() => buildWebDoc('a'), /太短/);
});

test('3.2 网页版平台：粘贴导入后素材列表里能读到（默认语言跟设置）', async () => {
  const p = createWebPlatform({ demo: false, docs: createDocStore(createMemoryBackend()) });
  await p.setSettings({ learnLang: 'ja' });
  const doc = await p.importText({ text: '今日は晴れです。「本当？」と聞いた。' });
  assert.equal(doc.lang, 'ja');
  const docs = await p.getDocs();
  assert.equal(docs.length, 1);
  assert.equal(docs[0].segments.length, 2);
});

test('3.2 网页版日语断句和桌面端算法结果一致', () => {
  const corpus = [
    '今日は晴れです。「本当？」と聞いた。明日も行きます！',
    'えっ！？そうなの…\n\nはい。（笑）次へ。',
    '『彼は「行く」と言った。』そして帰った。',
    '  ',
  ];
  for (const t of corpus) assert.deepEqual(splitSentencesCjkWeb(t), splitSentencesCjk(t), t);
});

const SRT = `1
00:00:01,000 --> 00:00:02,500
I like tea,

2
00:00:02,600 --> 00:00:04,000
<i>but I love coffee.</i>

3
00:00:04,500 --> 00:00:06,000
[music] Do you?
`;
const VTT = `WEBVTT

NOTE comment here

00:01.000 --> 00:02.000
Hello there.

00:02.500 --> 00:03.000 align:start
How are you?
`;
const LRC = '[00:01.00]First line.\n[00:03.50]Second line.\n';

test('3.2 网页版字幕解析和桌面端结果一致（SRT / VTT / LRC）', async () => {
  const { parseSubtitleWeb, parseLrcWeb } = await import('../../src/platform/webImport.js');
  const desk = require('../../electron/lib/import.js');
  for (const raw of [SRT, VTT]) assert.deepEqual(parseSubtitleWeb(raw), desk.parseSubtitle(raw));
  assert.deepEqual(parseLrcWeb(LRC), desk.parseLrc(LRC));
});

test('3.2 网页版文件导入：TXT 按文字断句、字幕拼成整句带真实时间轴、其他格式提示用桌面版', async () => {
  const { buildWebFileDoc } = await import('../../src/platform/webImport.js');
  const t = buildWebFileDoc({ name: 'notes.txt', text: 'I like tea. Do you?' });
  assert.equal(t.title, 'notes');
  assert.equal(t.sourceType, 'text');
  assert.equal(t.segments.length, 2);
  assert.equal('pasted' in t, false);
  const s = buildWebFileDoc({ name: 'movie.srt', text: SRT });
  assert.equal(s.sourceType, 'subtitle');
  assert.equal(s.hasTiming, true);
  assert.deepEqual(
    s.segments.map((x) => [x.text, x.start, x.end, x.timed]),
    [
      ['I like tea, but I love coffee.', 1, 4, true],
      ['Do you?', 4.5, 6, true],
    ],
  );
  assert.equal(s.duration, 6);
  const ja = buildWebFileDoc({ name: 'ja.lrc', text: '[00:01.00]今日は\n[00:02.00]晴れです。\n' }, { lang: 'ja' });
  assert.equal(ja.lang, 'ja');
  assert.deepEqual(
    ja.segments.map((x) => x.text),
    ['今日は晴れです。'],
  );
  assert.throws(() => buildWebFileDoc({ name: 'a.mp3', text: '' }), /桌面版/);
  assert.throws(() => buildWebFileDoc({ name: 'b.srt', text: 'nothing' }), /时间轴/);
});

test('3.2 网页版平台：importFile 收 { name, text } 存进素材列表', async () => {
  const p = createWebPlatform({ demo: false, docs: createDocStore(createMemoryBackend()) });
  const doc = await p.importFile({ name: 'movie.vtt', text: VTT });
  assert.equal(doc.segments.length, 2);
  assert.equal((await p.getDocs())[0].title, 'movie');
});
