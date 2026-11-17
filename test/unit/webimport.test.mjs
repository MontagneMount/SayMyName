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
  const p = createWebPlatform({ docs: createDocStore(createMemoryBackend()) });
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
