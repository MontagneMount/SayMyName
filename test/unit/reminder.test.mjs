import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parseTimes, dueReminder } = require('../../electron/lib/reminder.js');

const at = (h, m) => new Date(2026, 10, 14, h, m);

test('parseTimes：补零、去重、排序、丢掉非法时间', () => {
  assert.deepEqual(parseTimes(['20:30', '8:05', '25:00', 'x', '08:05']), ['08:05', '20:30']);
  assert.deepEqual(parseTimes('21:00，7:30'), ['07:30', '21:00']);
});

test('dueReminder：到点后 10 分钟内提醒，之前和太晚都不提醒', () => {
  const times = ['20:30'];
  assert.equal(dueReminder({ now: at(20, 29), times }), null);
  assert.equal(dueReminder({ now: at(20, 30), times }), '20:30');
  assert.equal(dueReminder({ now: at(20, 39), times }), '20:30');
  assert.equal(dueReminder({ now: at(20, 40), times }), null);
});

test('dueReminder：目标已达成、关闭提醒、当天已提醒过都不提醒', () => {
  const times = ['20:30'];
  assert.equal(dueReminder({ now: at(20, 31), times, goalDone: true }), null);
  assert.equal(dueReminder({ now: at(20, 31), times, enabled: false }), null);
  assert.equal(dueReminder({ now: at(20, 31), times, sent: { '2026-11-14 20:30': true } }), null);
  assert.equal(dueReminder({ now: at(20, 31), times, sent: { '2026-11-13 20:30': true } }), '20:30');
});
