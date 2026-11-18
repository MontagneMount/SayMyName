import { test } from 'node:test';
import assert from 'node:assert/strict';
import { require, ROOT } from './_helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';

const { annotate, guessEnds } = require('../../electron/lib/prosody.js');

// 30 句人工标注（标准答案）：L = 和下一个词连读的词，W = 弱读的词（都写词本身，按出现顺序）
const GOLD = [
  ['Pick it up.', 'Pick it', ''],
  ['Turn it off.', 'Turn it', ''],
  ['Come on in.', 'Come on', ''],
  ['Look at all of them.', 'Look at all', 'at of'],
  ['Not at all.', 'Not at', 'at'],
  ['I want a cup of tea.', 'want cup', 'a of'],
  ['She can swim and dive.', 'swim', 'can and'],
  ['We have to go to work.', '', 'have to to'],
  ['He was at the station.', 'was', 'was at the'],
  ['Give it to him.', 'Give', 'to'],
  ['Hold on a minute.', 'Hold on', 'on a'],
  ['Take a seat.', 'Take', 'a'],
  ['Check it out.', 'Check it', ''],
  ['Get up early.', 'Get up', ''],
  ['Some of the boys were late.', 'Some', 'Some of the were'],
  ['I need an apple.', 'need an', 'an'],
  ['Read it again.', 'Read it', ''],
  ['Wake up and eat.', 'Wake up and', 'and'],
  ['Stand up for yourself.', 'Stand', 'for'],
  ['Clean up the room.', 'Clean', 'the'],
  ['Fill in the form.', 'Fill', 'the'],
  ['Think about it.', 'Think about', ''],
  ['Leave it alone.', 'Leave it', ''],
  ['Keep an eye on it.', 'Keep an eye on', 'an'],
  ['Ask him for a pen.', '', 'him for a'],
  ['Find out more.', 'Find', ''],
  ['Fold it in half.', 'Fold it', ''],
  ['Tell us about it.', 'Tell us about', 'us'],
  ['Was it a good idea?', 'Was it good', 'Was a'],
  ['Call us at eight.', 'Call us at', 'us at'],
];

function f1(gold, got) {
  const tp = got.filter((x) => gold.includes(x)).length;
  return { tp, fp: got.length - tp, fn: gold.length - tp };
}

test('规则准确率：30 句人工标注上，连读和弱读的一致率都在 80% 以上', () => {
  const sum = { link: { tp: 0, fp: 0, fn: 0 }, weak: { tp: 0, fp: 0, fn: 0 } };
  for (const [s, L, W] of GOLD) {
    const r = annotate(s);
    const key = (w, i) => `${s}#${i}:${w.core}`;
    const idx = (list, field) => r.words.map((w, i) => (w[field] ? key(w, i) : null)).filter(Boolean);
    const gold = (names) => {
      const want = names.split(' ').filter(Boolean);
      const out = [];
      let from = 0;
      for (const n of want) {
        const i = r.words.findIndex((w, k) => k >= from && w.core === n);
        if (i >= 0) {
          out.push(key(r.words[i], i));
          from = i + 1;
        }
      }
      return out;
    };
    for (const [field, names] of [
      ['link', L],
      ['weak', W],
    ]) {
      const m = f1(gold(names), idx(null, field));
      sum[field].tp += m.tp;
      sum[field].fp += m.fp;
      sum[field].fn += m.fn;
    }
  }
  for (const f of ['link', 'weak']) {
    const { tp, fp, fn } = sum[f];
    const score = (2 * tp) / (2 * tp + fp + fn);
    console.log(`${f} 一致率 ${(score * 100).toFixed(1)}%`);
    assert.ok(score >= 0.8, `${f} 一致率 ${(score * 100).toFixed(1)}%（tp ${tp} fp ${fp} fn ${fn}）`);
  }
});

test('失爆、闪音、重读和语调', () => {
  const g = annotate('Good morning.');
  assert.equal(g.words[0].elide, true);
  assert.equal(g.tone, 'fall');
  assert.equal(annotate('Get it done.').words[0].flap, true);
  assert.equal(annotate('Are you ready?').tone, 'rise');
  assert.equal(annotate('Where do you live?').tone, 'fall');
  const w = annotate('I bought a new phone.').words;
  assert.equal(w.find((x) => x.core === 'phone').stress, true);
  assert.equal(w.find((x) => x.core === 'a').stress, false);
  assert.equal(annotate('Not now').tone, null);
});

test('标点隔开不连读；句末的功能词不弱读；查不到音标时按拼写估计', () => {
  const r = annotate('Yes, I can.');
  assert.equal(r.words[0].link, false);
  assert.equal(r.words[2].weak, false);
  assert.equal(annotate('Good, okay.').words[0].elide, false);
  assert.deepEqual(guessEnds('zorblak'), { first: 'Z', last: 'K' });
  assert.equal(guessEnds('hourly').first[0], 'A');
  const fake = annotate('Zorbak ate', { phonesOf: () => null });
  assert.equal(fake.words[0].link, true);
});

test('专项练习：5 种现象各 10 句，每句都能标出对应现象', () => {
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'phonics', 'connected-speech.json'), 'utf8'));
  assert.deepEqual(
    j.groups.map((g) => g.key),
    ['link', 'weak', 'elide', 'flap', 'tone'],
  );
  for (const g of j.groups) {
    assert.equal(g.sentences.length, 10, g.key);
    for (const s of g.sentences) {
      const r = annotate(s);
      assert.ok(g.key === 'tone' ? !!r.tone : r.words.some((w) => w[g.key]), `${g.key}: ${s}`);
    }
  }
});
