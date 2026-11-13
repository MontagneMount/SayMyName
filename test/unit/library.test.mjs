import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir, ROOT } from './_helpers.mjs';
import { parseArticle, checkArticle } from '../../scripts/build-packs.mjs';

const { levelText, wordLevel } = require('../../electron/lib/leveler.js');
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

test('示范包源文件全部通过检查，自动定级与标注一致', () => {
  const dir = path.join(ROOT, 'content', 'packs', 'cefr-demo');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  assert.equal(files.length, 9);
  const byLevel = {};
  for (const f of files) {
    const art = parseArticle(fs.readFileSync(path.join(dir, f), 'utf8'));
    const r = checkArticle(art);
    assert.deepEqual(r.errors, [], f);
    assert.equal(r.suggested.level, art.meta.level, f);
    byLevel[art.meta.level] = (byLevel[art.meta.level] || 0) + 1;
  }
  assert.deepEqual(byLevel, { A2: 3, B1: 3, B2: 3 });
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
  const demo = list.find((p) => p.id === 'cefr-demo');
  assert.ok(demo, '找到示范包');
  assert.equal(demo.docs.length, 9);
  assert.ok(demo.docs.every((d) => d.preview && d.previewZh && d.words >= 80));
  const first = demo.docs[0].id;
  const got = await h['library:import']({}, { packId: 'cefr-demo', docIds: [first] });
  assert.equal(got.length, 1);
  assert.equal(got[0].pack.docId, first);
  assert.ok(got[0].segments.every((s) => s.zh));
  assert.equal((await h['library:import']({}, { packId: 'cefr-demo', docIds: [first] })).length, 0, '已导入的跳过');
  assert.ok((await h['library:list']()).find((p) => p.id === 'cefr-demo').docs[0].imported);
  await assert.rejects(() => h['library:import']({}, { packId: '../../etc', docIds: [first] }), /找不到/);
});
