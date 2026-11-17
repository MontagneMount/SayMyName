import test from 'node:test';
import assert from 'node:assert/strict';
import { queueTitle } from '../../src/lib/queueView.js';

test('2.5.4 队列标题去掉和种类重复的前缀', () => {
  assert.equal(queueTitle('配音 · Pause test one'), 'Pause test one');
  assert.equal(queueTitle('翻译 · A · B'), 'A · B');
  assert.equal(queueTitle('a.mp3'), 'a.mp3');
  assert.equal(queueTitle(''), '');
  assert.equal(queueTitle(undefined), '');
});
