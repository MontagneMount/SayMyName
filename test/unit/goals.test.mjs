import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { goalProgress, markReached, examCountdown } = require('../../electron/lib/goals.js');

test('goalProgress：只算设了目标的项，比例封顶 1', () => {
  const p = goalProgress(
    { day: '2026-11-14', attempts: 30, minutes: 5, reviews: 0 },
    { attempts: 20, minutes: 10, reviews: 0 },
  );
  assert.deepEqual(
    p.items.map((x) => x.key),
    ['attempts', 'minutes'],
  );
  assert.equal(p.items[0].ratio, 1);
  assert.equal(p.items[1].ratio, 0.5);
  assert.equal(p.ratio, 0.75);
  assert.equal(p.done, false);
  assert.equal(goalProgress({}, {}).done, false, '没设目标不算达成');
});

test('markReached：只在当天第一次达成时触发一次，第二天可以再触发', () => {
  const meta = {};
  const goals = { attempts: 2 };
  assert.equal(markReached(meta, goalProgress({ day: 'd1', attempts: 1 }, goals)), false);
  assert.equal(markReached(meta, goalProgress({ day: 'd1', attempts: 2 }, goals)), true);
  assert.equal(markReached(meta, goalProgress({ day: 'd1', attempts: 3 }, goals)), false);
  assert.equal(markReached(meta, goalProgress({ day: 'd2', attempts: 5 }, goals)), true);
});

test('examCountdown：按本地日期算剩余天数', () => {
  const now = new Date(2026, 10, 14, 23, 30);
  assert.equal(examCountdown('2026-11-14', now), 0);
  assert.equal(examCountdown('2026-12-14', now), 30);
  assert.equal(examCountdown('2026-11-13', now), null);
  assert.equal(examCountdown('', now), null);
  assert.equal(examCountdown('bad', now), null);
});
