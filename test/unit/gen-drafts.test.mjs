import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDraft, stepDraft, MAX_DRAFTS } from '../../src/lib/genDrafts.js';

test('新草稿放在末尾并成为当前版；超过上限丢最旧的', () => {
  let s = { list: [], index: 0 };
  for (let i = 1; i <= MAX_DRAFTS + 2; i++) s = addDraft(s.list, { title: 'v' + i });
  assert.equal(s.list.length, MAX_DRAFTS);
  assert.equal(s.list[0].title, 'v3');
  assert.equal(s.list[s.index].title, 'v' + (MAX_DRAFTS + 2));
});

test('翻页不越界', () => {
  assert.equal(stepDraft(0, -1, 3), 0);
  assert.equal(stepDraft(2, 1, 3), 2);
  assert.equal(stepDraft(1, 1, 3), 2);
  assert.equal(stepDraft(1, -1, 3), 0);
  assert.equal(stepDraft(0, 1, 0), 0);
});
