import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStreak, remainingToday, levelOf, ruleFromSettings, addDays } from '../../src/lib/streak.js';

const ok = { minutes: 15 };
const no = { minutes: 2 };
const rule = { minutes: 10, attempts: 20, reviews: 30 };

function seq(start, pattern) {
  const out = {};
  [...pattern].forEach((c, i) => {
    if (c === 'x') out[addDays(start, i)] = ok;
    else if (c === '.') out[addDays(start, i)] = no;
  });
  return out;
}

test('中间断一天就重新计数，最长连续保留', () => {
  const days = seq('2026-11-01', 'xxx.xx');
  const s = computeStreak(days, { today: '2026-11-06', rule });
  assert.equal(s.current, 2);
  assert.equal(s.longest, 3);
  assert.equal(s.checked, 5);
});

test('跨年连续不断', () => {
  const days = seq('2026-12-29', 'xxxxx'); // 12/29 → 1/2
  const s = computeStreak(days, { today: '2027-01-02', rule });
  assert.equal(s.current, 5);
});

test('今天还没达标：不清零，并给出还差多少', () => {
  const days = { ...seq('2026-11-10', 'xxx'), '2026-11-13': { minutes: 4, attempts: 5 } };
  const s = computeStreak(days, { today: '2026-11-13', rule });
  assert.equal(s.current, 3);
  assert.equal(s.todayDone, false);
  assert.deepEqual(s.remaining, [
    { key: 'minutes', left: 6 },
    { key: 'attempts', left: 15 },
    { key: 'reviews', left: 30 },
  ]);
  assert.deepEqual(remainingToday({ reviews: 40 }, rule), []);
});

test('补签卡：每月限量，只在能接上时使用', () => {
  const days = seq('2026-11-01', 'xx.xx.xx'); // 11/03 和 11/06 漏了
  const one = computeStreak(days, { today: '2026-11-08', rule, freezePerMonth: 1 });
  assert.deepEqual(one.frozen, ['2026-11-03']);
  assert.equal(one.current, 2);
  assert.equal(one.longest, 4);
  const two = computeStreak(days, { today: '2026-11-08', rule, freezePerMonth: 2 });
  assert.equal(two.current, 6);
  assert.equal(two.frozen.length, 2);
  // 连漏两天，补一天也接不上 → 不浪费补签卡
  const gap = computeStreak(seq('2026-11-01', 'xx..x'), { today: '2026-11-05', rule, freezePerMonth: 1 });
  assert.deepEqual(gap.frozen, []);
  assert.equal(gap.current, 1);
  // 新的月份重新发卡
  const cross = computeStreak(seq('2026-10-29', 'x.x.x'), { today: '2026-11-02', rule, freezePerMonth: 1 });
  assert.deepEqual(cross.frozen, ['2026-10-30', '2026-11-01']);
  assert.equal(cross.current, 3);
});

test('昨天漏了、今天还没学：补签卡可以先保住连续', () => {
  const days = seq('2026-11-09', 'xxx'); // 9、10、11 打卡，12 漏，13 是今天
  const s = computeStreak(days, { today: '2026-11-13', rule, freezePerMonth: 1 });
  assert.equal(s.current, 3);
  assert.deepEqual(s.frozen, ['2026-11-12']);
  const s0 = computeStreak(days, { today: '2026-11-13', rule, freezePerMonth: 0 });
  assert.equal(s0.current, 0);
});

test('等级与设置', () => {
  assert.equal(levelOf(null, rule), 0);
  assert.equal(levelOf({ minutes: 3 }, rule), 1);
  assert.equal(levelOf({ attempts: 15 }, rule), 2);
  assert.equal(levelOf({ reviews: 30 }, rule), 3);
  assert.equal(levelOf({ minutes: 25 }, rule), 4);
  assert.deepEqual(ruleFromSettings({ checkinMinutes: 0, checkinAttempts: '5' }), {
    minutes: 0,
    attempts: 5,
    reviews: 30,
  });
  assert.equal(levelOf({ minutes: 999 }, { minutes: 0, attempts: 5, reviews: 0 }), 0, '不看的项不算');
});
