import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { require } from './_helpers.mjs';
import { pickQuestion, carrierWord, judgeHeard, summarize } from '../../src/lib/minimalPairs.js';

const g2p = require('../../electron/lib/pron/g2p.js');
const data = JSON.parse(fs.readFileSync('content/phonics/minimal-pairs.json', 'utf8'));
const strip = (ph) => ph.map((p) => p.replace(/\d/, ''));

test('词对数据：至少 30 组、每组 6–10 对，每对确实只差目标那个音', () => {
  assert.ok(data.groups.length >= 30, `只有 ${data.groups.length} 组`);
  const ids = new Set();
  for (const g of data.groups) {
    assert.ok(!ids.has(g.id), `重复的组 ${g.id}`);
    ids.add(g.id);
    assert.ok(g.pairs.length >= 6 && g.pairs.length <= 10, `${g.id} 有 ${g.pairs.length} 对`);
    for (const p of g.pairs) {
      const A = strip(g2p.phonesOf(p.a));
      const B = strip(g2p.phonesOf(p.b));
      if (g.b) {
        assert.equal(A.length, B.length, `${g.id} ${p.a}/${p.b} 音素个数不同`);
        const diff = A.map((x, i) => [x, B[i]]).filter(([x, y]) => x !== y);
        assert.deepEqual(diff, [[g.a, g.b]], `${g.id} ${p.a}/${p.b}`);
      } else {
        assert.deepEqual(A.slice(0, -1), B, `${g.id} ${p.a}/${p.b}`);
        assert.equal(A[A.length - 1], g.a);
      }
    }
  }
});

test('pickQuestion：从组里抽一对、读其中一边，并尽量避开上一题', () => {
  const g = {
    pairs: [
      { a: 'ship', b: 'sheep' },
      { a: 'sit', b: 'seat' },
    ],
  };
  const q = pickQuestion(g, () => 0.1);
  assert.equal(q.word, 'ship');
  assert.equal(q.other, 'sheep');
  const q2 = pickQuestion(g, () => 0.9, g.pairs[0]);
  assert.equal(q2.pair.a, 'sit');
  assert.equal(q2.word, 'seat');
});

test('judgeHeard：载体句里识别成目标词 / 对立词 / 都不是', () => {
  assert.deepEqual(carrierWord('Say ship again.'), ['ship']);
  assert.deepEqual(carrierWord('Sheep.'), ['sheep']);
  assert.equal(judgeHeard('Say ship again.', 'ship', 'sheep'), 'ok');
  assert.equal(judgeHeard('Say sheep again', 'ship', 'sheep'), 'other');
  assert.equal(judgeHeard('Say shop again', 'ship', 'sheep'), 'unclear');
  assert.equal(judgeHeard('', 'ship', 'sheep'), 'unclear');
  assert.equal(judgeHeard('Say Think again!', 'think', 'sink'), 'ok');
});

test('summarize：按组统计正确率，最弱的排前面', () => {
  const s = summarize([
    { group: 'ih-iy', right: true },
    { group: 'ih-iy', right: false },
    { group: 'l-r', right: true },
  ]);
  assert.deepEqual(
    s.map((x) => [x.group, x.rate]),
    [
      ['ih-iy', 50],
      ['l-r', 100],
    ],
  );
});
