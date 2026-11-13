import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';

const { createMistakes } = require('../../electron/lib/mistakes.js');

function book(t, start = '2026-11-14T03:00:00Z') {
  let clock = new Date(start);
  const file = path.join(tmpDir(t), 'mistakes.json');
  const b = createMistakes(file, { now: () => clock });
  return { b, file, tick: (ms) => (clock = new Date(clock.getTime() + ms)) };
}

test('错题本：记录错误答案、正确答案、出处和时间', (t) => {
  const { b, file } = book(t);
  const r = b.add({
    kind: 'word',
    target: 'though',
    answer: 'tho',
    source: { view: 'spelling', docId: 'd1', segId: 's3', title: 'My Morning' },
  });
  assert.equal(r.isNew, true);
  assert.equal(r.item.count, 1);
  assert.deepEqual(r.item.answers, ['tho']);
  assert.deepEqual(r.item.source, { view: 'spelling', docId: 'd1', segId: 's3', title: 'My Morning' });
  assert.equal(r.item.lastAt, '2026-11-14T03:00:00.000Z');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.items.length, 1);
  assert.throws(() => b.add({ kind: 'word', target: '  ' }), /缺少/);
  assert.throws(() => b.add({ kind: 'bogus', target: 'x' }), /类型/);
});

test('错题本：同一目标再错合并成一条，次数累加，答案去重保留最近 5 个', (t) => {
  const { b, tick } = book(t);
  b.add({ target: 'Though', answer: 'tho' });
  tick(60000);
  const r = b.add({ target: 'though ', answer: 'thogh', zh: '虽然' });
  assert.equal(r.isNew, false);
  assert.equal(r.item.count, 2);
  assert.equal(r.item.zh, '虽然');
  b.add({ target: 'though', answer: 'tho' });
  for (const a of ['a', 'b', 'c', 'd']) b.add({ target: 'though', answer: a });
  const [item] = b.list();
  assert.equal(item.count, 7);
  assert.deepEqual(item.answers, ['d', 'c', 'b', 'a', 'tho']);
  // 同一个词但类型不同（整句）是另一条
  b.add({ kind: 'sentence', target: 'though', answer: '' });
  assert.equal(b.list().length, 2);
});

test('错题本：按来源、类型、时间筛选，最近的在前', (t) => {
  const { b, tick } = book(t);
  b.add({ target: 'old', source: { view: 'vocab' } });
  tick(10 * 86400000);
  b.add({ kind: 'sentence', target: 'I get up early.', answer: 'I got up early.', source: { view: 'spelling' } });
  tick(1000);
  b.add({ target: 'quiet', source: { view: 'quiz' } });
  assert.deepEqual(
    b.list().map((x) => x.target),
    ['quiet', 'I get up early.', 'old'],
  );
  assert.deepEqual(
    b.list({ view: 'vocab' }).map((x) => x.target),
    ['old'],
  );
  assert.deepEqual(
    b.list({ kind: 'sentence' }).map((x) => x.target),
    ['I get up early.'],
  );
  assert.deepEqual(
    b.list({ sinceDays: 7 }).map((x) => x.target),
    ['quiet', 'I get up early.'],
  );
  // 不认识的来源归到听写
  assert.equal(b.add({ target: 'x', source: { view: 'hack' } }).item.source.view, 'spelling');
});

test('错题本：重练连续答对 2 次移出，中间错一次连对清零', (t) => {
  const { b, file } = book(t);
  const { item } = b.add({ target: 'though' });
  assert.equal(b.practice(item.id, { ok: true }).item.streak, 1);
  const wrong = b.practice(item.id, { ok: false, answer: 'thow' });
  assert.equal(wrong.item.streak, 0);
  assert.equal(wrong.item.count, 2);
  assert.equal(wrong.item.answers[0], 'thow');
  assert.equal(b.practice(item.id, { ok: true }).removed, false);
  const r = b.practice(item.id, { ok: true });
  assert.equal(r.removed, true);
  assert.equal(b.list().length, 0);
  assert.equal(b.stats().cleared, 1);
  assert.equal(b.practice(item.id, { ok: true }).missing, true);
  // 重新打开文件也一样
  const again = createMistakes(file);
  assert.equal(again.list().length, 0);
  assert.equal(again.stats().cleared, 1);
});

test('错题本：移出和统计', (t) => {
  const { b } = book(t);
  const a = b.add({ target: 'one' }).item;
  b.add({ kind: 'sentence', target: 'Two words here.' });
  assert.deepEqual(b.stats(), { total: 2, words: 1, sentences: 1, cleared: 0 });
  assert.equal(b.remove(a.id), true);
  assert.equal(b.remove(a.id), false);
  assert.equal(b.stats().total, 1);
});

test('错题本：错题事件计入当天统计', (t) => {
  const { createActivity } = require('../../electron/lib/activity.js');
  const act = createActivity(tmpDir(t));
  act.log('mistake.add', { kind: 'word' });
  act.log('mistake.add', { kind: 'word' });
  act.log('mistake.cleared', { kind: 'word' });
  const s = act.summary({ days: 7 });
  assert.equal(s.today.mistakes, 2);
  assert.equal(s.today.mistakesCleared, 1);
});
