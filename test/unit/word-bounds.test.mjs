import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordsOf, estimateWordBounds } from '../../src/lib/wordBounds.js';

test('拆词去标点，保留撇号；没有空格的语言不估算', () => {
  assert.deepEqual(wordsOf('Hello, world! It\'s "fine".'), ['Hello', 'world', "It's", 'fine']);
  assert.deepEqual(wordsOf('こんにちは。'), []);
  assert.deepEqual(estimateWordBounds('こんにちは。', 100), []);
  assert.deepEqual(estimateWordBounds('Hello', 100), []);
});

test('按字母数比例分帧：首尾相接、覆盖整段、长词占得多', () => {
  const b = estimateWordBounds('I usually wake up early.', 200);
  assert.equal(b.length, 5);
  assert.equal(b[0].from, 0);
  assert.equal(b[b.length - 1].to, 200);
  for (let i = 1; i < b.length; i++) assert.equal(b[i].from, b[i - 1].to);
  const len = (x) => x.to - x.from;
  assert.ok(len(b[1]) > len(b[0]) * 3, 'usually 比 I 长得多');
});
