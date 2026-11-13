import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir, ROOT } from './_helpers.mjs';
import { parseArticle, checkArticle } from '../../scripts/build-packs.mjs';

const { baseOf, levelText, wordLevel } = require('../../electron/lib/leveler.js');
const libraryIpc = require('../../electron/ipc/library.js');

const A2 =
  'I get up at seven. I have bread and milk for breakfast. Then I walk to school with my sister. We like our teacher.';
const C1 =
  'The proliferation of ubiquitous surveillance technologies has precipitated unprecedented dilemmas regarding autonomy, consent and the legitimacy of institutional authority. Scholars contend that such paradigms necessitate a comprehensive reconsideration of privacy in contemporary democracies.';

test('leveler：已知 A2 文本比 C1 文本等级低', () => {
  const a = levelText(A2);
  const c = levelText(C1);
  assert.ok(a.levelIndex < c.levelIndex, `${a.level} vs ${c.level}`);
  assert.ok(a.levelIndex <= 1, a.level);
  assert.ok(c.levelIndex >= 4, c.level);
  assert.ok(c.hardWords.includes('ubiquitous'));
});

test('leveler：变形词按原形算，be 动词不算难词', () => {
  assert.equal(wordLevel('was'), 0);
  assert.equal(wordLevel('houses'), wordLevel('house'));
  assert.equal(wordLevel('qwertyzx'), null);
});

test('分级包源文件全部通过检查：每个包只放一个等级，自动定级与标注一致，标题不重复', () => {
  const titles = new Set();
  for (const lv of ['a2', 'b1', 'b2']) {
    const dir = path.join(ROOT, 'content', 'packs', `cefr-${lv}`);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
    assert.ok(files.length >= 3, lv);
    for (const f of files) {
      assert.ok(f.startsWith(lv + '-'), f);
      const art = parseArticle(fs.readFileSync(path.join(dir, f), 'utf8'));
      const r = checkArticle(art);
      assert.deepEqual(r.errors, [], f);
      assert.equal(art.meta.level, lv.toUpperCase(), f);
      assert.equal(r.suggested.level, art.meta.level, f);
      assert.ok(!titles.has(art.meta.title), `标题重复：${art.meta.title}`);
      titles.add(art.meta.title);
    }
  }
});

test('build-packs --check 能发现缺字段、缺译文、词数不对', () => {
  const art = parseArticle('---\ntitle: x\nlevel: Z9\n---\nHello there. | 你好。\nNo translation here.\n');
  const r = checkArticle(art);
  assert.ok(r.errors.some((e) => e.includes('license')));
  assert.ok(r.errors.some((e) => e.includes('level 应为')));
  assert.ok(r.errors.some((e) => e.includes('第 2 句没有译文')));
  assert.ok(r.errors.some((e) => e.includes('词数')));
  assert.throws(() => parseArticle('no front matter'), /front-matter/);
});

test('library IPC：列出内置包、按篇导入、不重复导入', async (t) => {
  const dir = tmpDir(t);
  const h = {};
  const docs = [];
  const ctx = {
    getDocs: () => docs,
    getDirs: () => ({ media: path.join(dir, 'media'), tts: path.join(dir, 'tts') }),
    onImported: (d) => docs.push(d),
  };
  libraryIpc.register({ handle: (n, fn) => (h[n] = fn) }, ctx);
  const list = await h['library:list']();
  const demo = list.find((p) => p.id === 'cefr-a2');
  assert.ok(demo, '找到 A2 包');
  assert.ok(['cefr-b1', 'cefr-b2'].every((id) => list.some((p) => p.id === id)));
  assert.ok(demo.docs.length >= 3 && demo.docs.every((d) => d.level === 'A2'));
  assert.ok(demo.docs.every((d) => d.preview && d.previewZh && d.words >= 70)); // A2 下限 70 词（对话体不计名字）;
  const first = demo.docs[0].id;
  const got = await h['library:import']({}, { packId: 'cefr-a2', docIds: [first] });
  assert.equal(got.length, 1);
  assert.equal(got[0].pack.docId, first);
  assert.ok(got[0].segments.every((s) => s.zh));
  assert.equal((await h['library:import']({}, { packId: 'cefr-a2', docIds: [first] })).length, 0, '已导入的跳过');
  assert.ok((await h['library:list']()).find((p) => p.id === 'cefr-a2').docs[0].imported);
  await assert.rejects(() => h['library:import']({}, { packId: '../../etc', docIds: [first] }), /找不到/);
});

test('leveler：缩写和所有格还原成原词，不再被当成难词', () => {
  assert.deepEqual(["don't", "can't", "won't", "isn't", "o'clock", "Jack's", "I'm"].map(baseOf), [
    'do',
    'can',
    'will',
    'is',
    'clock',
    'Jack',
    'I',
  ]);
  const r = levelText(["I don't know. It's six o'clock, and we can't wait."]);
  assert.deepEqual(r.hardWords, []);
});

test('leveler：英式拼写按美式词条定级', () => {
  for (const [gb, us] of [
    ['colourful', 'colorful'],
    ['centre', 'center'],
    ['organised', 'organized'],
  ]) {
    assert.equal(wordLevel(gb), wordLevel(us), gb);
  }
});

test('leveler：带重音的词（café）不会被拆成两个词', () => {
  const r = levelText(['We met at a small café near the station.']);
  assert.equal(r.words, 9);
  assert.ok(!r.hardWords.some((w) => w.word === 's' || w === 's'));
});

test('leveler：词元误判（number → numb）时按本词定级；数字后缀不算词', () => {
  assert.equal(wordLevel('number'), 0);
  const r = levelText(['In the 1990s, a number of people moved here.']);
  assert.equal(r.words, 8);
});
