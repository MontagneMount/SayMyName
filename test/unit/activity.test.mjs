import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';

const { createActivity, backfill, localDay, HEARTBEAT_GAP_MS } = require('../../electron/lib/activity.js');

function clock(start) {
  let t = new Date(start).getTime();
  return { now: () => new Date(t), add: (ms) => (t += ms), set: (d) => (t = new Date(d).getTime()) };
}

test('按本地日期汇总，跨天分开记', (t) => {
  const dir = tmpDir(t);
  const c = clock(new Date(2026, 10, 12, 23, 59, 0));
  const a = createActivity(dir, { now: c.now });
  a.log('shadow.attempt', { score: 80 });
  c.set(new Date(2026, 10, 13, 0, 1, 0));
  a.log('shadow.attempt', { score: 60 });
  a.log('shadow.attempt', { score: 70 });
  const s = a.summary({ days: 7 });
  assert.equal(s.today.day, '2026-11-13');
  assert.equal(s.today.attempts, 2);
  assert.equal(s.today.avgScore, 65);
  assert.equal(s.daily[s.daily.length - 2].attempts, 1);
  assert.equal(s.daily.length, 7);
  assert.equal(s.totals.attempts, 3);
  a.flush();
});

test('跨月写到不同的 jsonl，rebuild 能复原', (t) => {
  const dir = tmpDir(t);
  const c = clock(new Date(2026, 9, 31, 23, 30));
  const a = createActivity(dir, { now: c.now });
  a.log('vocab.review', { rating: 1, isNew: true });
  c.set(new Date(2026, 10, 1, 8, 0));
  a.log('vocab.review', { rating: 3 });
  a.log('vocab.review', { rating: 4, regrade: true });
  a.log('dictation.answer', { ok: true });
  a.flush();
  assert.ok(fs.existsSync(path.join(dir, '2026-10.jsonl')));
  assert.ok(fs.existsSync(path.join(dir, '2026-11.jsonl')));
  const before = JSON.stringify(a.allDays());
  fs.unlinkSync(path.join(dir, 'daily.json'));
  const b = createActivity(dir, { now: c.now });
  b.rebuild();
  assert.equal(JSON.stringify(b.allDays()), before);
  const oct = b.allDays()['2026-10-31'];
  assert.equal(oct.reviews, 1);
  assert.equal(oct.newWords, 1);
  assert.equal(oct.again, 1);
  assert.equal(b.allDays()['2026-11-01'].reviews, 1, '改判不计入复习次数');
});

test('损坏的行被跳过', (t) => {
  const dir = tmpDir(t);
  const c = clock(new Date(2026, 10, 13, 10));
  const a = createActivity(dir, { now: c.now });
  a.log('doc.import', {});
  a.flush();
  fs.appendFileSync(
    path.join(dir, '2026-11.jsonl'),
    '{"t":"2026-11-13T02:00:00.000Z","ty\n不是json\n{"type":"word.lookup"}\n',
  );
  a.log('word.lookup', { word: 'apple' });
  const r = a.rebuild();
  assert.equal(r.bad, 3);
  assert.equal(a.summary().today.imports, 1);
  assert.equal(a.summary().today.lookups, 1);
});

test('心跳：间隔不超过 2 分钟才算学习时长', (t) => {
  const dir = tmpDir(t);
  const c = clock(new Date(2026, 10, 13, 9));
  const a = createActivity(dir, { now: c.now });
  assert.equal(a.heartbeat(), 0, '第一次心跳没有起点');
  c.add(30_000);
  assert.equal(a.heartbeat(), 30);
  c.add(30_000);
  assert.equal(a.heartbeat(), 30);
  c.add(HEARTBEAT_GAP_MS + 1000);
  assert.equal(a.heartbeat(), 0, '离开太久不算');
  c.add(60_000);
  assert.equal(a.heartbeat(), 60);
  assert.equal(a.summary().today.seconds, 120);
  assert.equal(a.summary().today.minutes, 2);
  a.flush();
  const b = createActivity(dir, { now: c.now });
  assert.equal(b.summary().today.seconds, 120, '汇总落盘了');
});

test('回填跟读历史只做一次，并跳过无效时间', (t) => {
  const dir = tmpDir(t);
  const c = clock(new Date(2026, 10, 13, 9));
  const a = createActivity(dir, { now: c.now });
  const src = {
    docs: [{ id: 'd1' }],
    historyAll: () => ({
      s1: [
        { at: new Date(2026, 10, 10, 9).toISOString(), score: 70 },
        { at: 'bad', score: 1 },
      ],
      s2: [{ at: new Date(2026, 10, 13, 8).toISOString(), score: 90 }],
    }),
  };
  assert.equal(backfill(a, src), 2);
  assert.equal(backfill(a, src), 0);
  const b = createActivity(dir, { now: c.now });
  assert.equal(backfill(b, src), 0, '标记已落盘');
  assert.equal(b.allDays()[localDay(new Date(2026, 10, 10))].attempts, 1);
  assert.equal(b.summary().today.avgScore, 90);
});

test('activity：复述和发音对比练习计入每日汇总（2.1.6 / 1.3.2）', (t) => {
  const dir = tmpDir(t);
  const a = createActivity(dir);
  a.log('retell.attempt', { score: 70 });
  a.log('pron.drill', { group: 'th-s', right: true });
  a.log('pron.drill', { group: 'th-s', right: false });
  const s = a.summary({ days: 1 });
  assert.equal(s.today.retells, 1);
  assert.equal(s.today.retellScoreSum, 70);
  assert.equal(s.today.drills, 2);
  assert.equal(s.today.drillsOk, 1);
  assert.equal(s.activeDays, 1);
  a.flush();
});
