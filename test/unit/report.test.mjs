import test from 'node:test';
import assert from 'node:assert/strict';
import { periodRange, buildReport } from '../../src/lib/report.js';

test('periodRange：上周是上周一到周日，上个月是整月；跨年也对', () => {
  const now = new Date(2026, 10, 14); // 周六
  assert.deepEqual([periodRange('week', now).from, periodRange('week', now).to], ['2026-11-02', '2026-11-08']);
  assert.deepEqual([periodRange('week', now, 1).from, periodRange('week', now, 1).to], ['2026-10-26', '2026-11-01']);
  assert.deepEqual([periodRange('month', now).from, periodRange('month', now).to], ['2026-10-01', '2026-10-31']);
  const jan = new Date(2027, 0, 5);
  assert.deepEqual([periodRange('month', jan).from, periodRange('month', jan).to], ['2026-12-01', '2026-12-31']);
  assert.deepEqual([periodRange('month', jan, 1).from, periodRange('month', jan, 1).to], ['2026-11-01', '2026-11-30']);
  const mon = new Date(2026, 10, 9); // 周一
  assert.equal(periodRange('week', mon).from, '2026-11-02');
});

test('buildReport：本周期汇总、和上一周期比较、本期新徽章、难词前 10', () => {
  const days = {
    '2026-11-03': { seconds: 1800, attempts: 20, scoreSum: 1700 },
    '2026-11-05': { seconds: 600, attempts: 10, scoreSum: 900, dictation: 10, dictationOk: 8 },
    '2026-10-28': { seconds: 1200, attempts: 10, scoreSum: 800 },
    '2026-11-10': { seconds: 9999, attempts: 99, scoreSum: 0 },
  };
  const r = buildReport({
    kind: 'week',
    days,
    now: new Date(2026, 10, 14),
    unlocked: { a: '2026-11-04T10:00:00', b: '2026-10-20T10:00:00' },
    badgeDefs: [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ],
    hardWords: Array.from({ length: 12 }, (_, i) => ({ word: 'w' + i })),
  });
  assert.equal(r.totals.minutes, 40);
  assert.equal(r.totals.attempts, 30);
  assert.equal(r.totals.avgScore, 87);
  assert.equal(r.totals.activeDays, 2);
  assert.equal(r.totals.dictationRate, 80);
  assert.equal(r.change.attempts, 20);
  assert.equal(r.change.avgScore, 7);
  assert.equal(r.change.minutes, 20);
  assert.deepEqual(
    r.badges.map((b) => b.id),
    ['a'],
  );
  assert.equal(r.hardWords.length, 10);
  assert.equal(r.empty, false);
  assert.equal(buildReport({ days: {}, now: new Date(2026, 10, 14) }).empty, true);
});
