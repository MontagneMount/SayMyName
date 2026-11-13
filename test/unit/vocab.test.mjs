import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, FIX, tmpDir } from './_helpers.mjs';

const { createVocab } = require('../../electron/lib/vocabstore.js');
const { rankWords, wordFamily, mnemonic } = require('../../electron/lib/vocab.js');
const { extractWords, dedupeWords, parseWordList } = require('../../electron/lib/wordimport.js');
const { readJson, writeJsonAtomic } = require('../../electron/lib/jsonfile.js');

test('生词本：add 会累加错误/查看次数，大小写不敏感', (t) => {
  const v = createVocab(path.join(tmpDir(t), 'vocab.json'));
  v.add('Apple', { wrong: 1 });
  v.add('apple', { wrong: 2, peek: 1 });
  const w = v.get('APPLE');
  assert.equal(w.wrong, 3);
  assert.equal(w.peek, 1);
  assert.equal(v.size(), 1);
  assert.equal(v.add('   '), null);
});

test('生词本：addMany / remove / clear，并且能从磁盘重新读回', (t) => {
  const file = path.join(tmpDir(t), 'sub', 'vocab.json');
  const v = createVocab(file);
  assert.equal(v.addMany(['one', 'Two', '', 'three']), 3);
  v.remove('two');
  const again = createVocab(file);
  assert.deepEqual(Object.keys(again.all()).sort(), ['one', 'three']);
  again.clear();
  assert.equal(createVocab(file).size(), 0);
});

test('原子写：写完不留 .tmp 文件，坏文件读回时用默认值', (t) => {
  const dir = tmpDir(t);
  const file = path.join(dir, 'data.json');
  writeJsonAtomic(file, { a: 1 });
  writeJsonAtomic(file, { a: 2 });
  assert.deepEqual(readJson(file, null), { a: 2 });
  assert.deepEqual(
    fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')),
    [],
  );
  fs.writeFileSync(file, '{ broken');
  assert.deepEqual(readJson(file, { ok: true }), { ok: true });
  assert.equal(readJson(path.join(dir, 'missing.json'), 'fb'), 'fb');
});

test('rankWords：遵守 minLen 和 limit，结果稳定', () => {
  const segments = [
    { id: 's1', text: 'The environment is changing because of pollution and population growth.' },
    { id: 's2', text: 'Pollution affects the environment and our health.', lastScore: 50 },
  ];
  const a = rankWords(segments, { limit: 5 });
  const b = rankWords(segments, { limit: 5 });
  assert.equal(a.length, 5);
  assert.deepEqual(
    a.map((x) => x.word),
    b.map((x) => x.word),
  );
  assert.ok(a.every((x) => x.word.length >= 3));
  const env = rankWords(segments, { limit: 50 }).find((x) => x.word === 'environment');
  assert.equal(env.count, 2);
});

test('wordFamily / mnemonic：输出稳定且类型正确', () => {
  const fam = wordFamily('happy');
  assert.ok(Array.isArray(fam));
  assert.deepEqual(wordFamily('happy'), fam);
  const m = mnemonic('unhappy', '不开心的');
  assert.deepEqual(mnemonic('unhappy', '不开心的'), m);
});

test('单词导入：分隔符、短语、编号和长句', () => {
  const raw = fs.readFileSync(path.join(FIX, 'wordlist.txt'), 'utf8');
  const words = parseWordList([raw]);
  for (const w of ['abandon', 'ability', 'absolute', 'take off', 'look forward to', 'resilient']) {
    assert.ok(words.includes(w), `缺少 ${w}：${words.join(', ')}`);
  }
  assert.ok(words.includes('sentence'), '长句应退回成单个单词');
  assert.ok(!words.some((w) => w.split(' ').length > 4));
  assert.equal(words.filter((w) => w === 'ability').length, 1, '大小写不同的重复词只保留一个');
});

test('单词导入：dedupeWords 去掉结尾句点并保持顺序', () => {
  assert.deepEqual(dedupeWords(['b.', 'a', 'B', 'a..']), ['b', 'a']);
  assert.deepEqual(extractWords(''), []);
});
