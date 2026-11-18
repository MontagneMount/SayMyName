import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';

const srs = require('../../electron/lib/srs.js');
const { createVocab } = require('../../electron/lib/vocabstore.js');

const T0 = new Date('2026-11-13T09:00:00+08:00');
const days = (n) => new Date(T0.getTime() + n * 86400000);

test('FSRS：新卡评 Good 后 due 晚于现在，状态离开 New，记下 introducedAt', () => {
  const r = srs.review({ word: 'apple' }, 'good', { now: T0 });
  assert.ok(Date.parse(r.fsrs.due) > T0.getTime());
  assert.notEqual(r.fsrs.state, srs.State.New);
  assert.equal(r.fsrs.introducedAt, '2026-11-13');
  assert.equal(r.fsrsPrev, null);
});

test('FSRS：复习卡连续评 Again 后 lapses 增加、进入重新学习', () => {
  let e = { word: 'apple' };
  let now = T0;
  for (const rt of ['good', 'good', 'good']) {
    const r = srs.review(e, rt, { now });
    e = { ...e, fsrs: r.fsrs };
    now = new Date(Date.parse(r.fsrs.due) + 1000);
  }
  assert.equal(e.fsrs.state, srs.State.Review);
  const r = srs.review(e, 'again', { now });
  assert.equal(r.fsrs.lapses, 1);
  assert.equal(r.fsrs.state, srs.State.Relearning);
  const r2 = srs.review({ ...e, fsrs: r.fsrs }, 1, { now: new Date(Date.parse(r.fsrs.due) + 1000) });
  assert.ok(r2.fsrs.lapses >= 1);
});

test('FSRS：Easy 比 Good 排得更远；改判用复习前的状态重算', () => {
  const good = srs.review({ word: 'x' }, 'good', { now: T0 });
  const easy = srs.review({ word: 'x' }, 'easy', { now: T0 });
  assert.ok(Date.parse(easy.fsrs.due) > Date.parse(good.fsrs.due));
  const re = srs.regrade({ word: 'x', fsrs: good.fsrs, fsrsPrev: good.fsrsPrev }, 'easy', { now: T0 });
  assert.equal(re.fsrs.reps, 1, '改判不应该多算一次复习');
});

test('dueList：到期词按到期时间排序、受 limit 限制，新词受每日配额限制', () => {
  const mk = (word, dueDays, extra = {}) => ({
    word,
    fsrs: {
      ...srs.review({ word }, 'good', { now: T0 }).fsrs,
      due: days(dueDays).toISOString(),
      state: srs.State.Review,
      introducedAt: '2026-10-01',
    },
    ...extra,
  });
  const entries = [
    mk('c', -1),
    mk('a', -3),
    mk('b', -2),
    mk('future', 5),
    { word: 'n1', wrong: 2 },
    { word: 'n2' },
    { word: 'n3', wrong: 5 },
  ];
  const r = srs.dueList(entries, { now: T0, limit: 10, newPerDay: 2 });
  assert.deepEqual(
    r.due.map((x) => x.word),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    r.fresh.map((x) => x.word),
    ['n3', 'n1'],
    '新词先背错得多的',
  );
  const r2 = srs.dueList(entries, { now: T0, limit: 2, newPerDay: 2 });
  assert.equal(r2.due.length + r2.fresh.length, 2);
  // 今天已经学了 2 个新词 → 配额用完
  const today = srs.review({ word: 'z' }, 'good', { now: T0 }).fsrs;
  const r3 = srs.dueList([...entries, { word: 'z1', fsrs: today }, { word: 'z2', fsrs: today }], {
    now: T0,
    newPerDay: 2,
  });
  assert.equal(r3.fresh.length, 0);
  assert.equal(r3.newLeft, 0);
});

test('stats / isMastered：稳定度 ≥21 天的复习卡算已掌握', () => {
  const f = { ...srs.review({ word: 'm' }, 'easy', { now: T0 }).fsrs, state: srs.State.Review, stability: 30 };
  const s = srs.stats([{ word: 'm', fsrs: f }, { word: 'n' }], { now: T0 });
  assert.equal(s.mastered, 1);
  assert.equal(s.new, 1);
  assert.equal(s.total, 2);
});

test('迁移：老词条（只有 wrong/correct/seen）当新卡处理，老字段保留', (t) => {
  const v = createVocab(path.join(tmpDir(t), 'vocab.json'));
  v.add('legacy', { wrong: 3, seen: 2, correct: 1 });
  const old = v.get('legacy');
  assert.ok(srs.isNew(old));
  const r = srs.review(old, 'hard', { now: T0 });
  const next = v.update('legacy', { fsrs: r.fsrs });
  assert.equal(next.wrong, 3);
  assert.equal(next.correct, 1);
  assert.ok(next.fsrs && next.fsrs.reps === 1);
});

test('localDay 按本地时区取日期', () => {
  assert.match(srs.localDay(T0), /^\d{4}-\d{2}-\d{2}$/);
  assert.throws(() => srs.toRating('meh'));
});

test('Q14：整句 / 短语表达和单词分开复习（默认只出单词），额度共用', () => {
  const mk = (word, extra = {}) => ({ word, createdAt: '2026-11-10T00:00:00Z', ...extra });
  const entries = [mk('apple'), mk('take it for granted'), mk('banana')];
  assert.equal(srs.isPhrase(entries[1]), true);
  assert.equal(srs.isPhrase(entries[0]), false);
  const words = (kind) =>
    srs
      .dueList(entries, { now: T0, filter: srs.kindFilter(kind) })
      .fresh.map((x) => x.word)
      .sort();
  assert.deepEqual(words(undefined), ['apple', 'banana']);
  assert.deepEqual(words('word'), ['apple', 'banana']);
  assert.deepEqual(words('phrase'), ['take it for granted']);
  assert.deepEqual(words('all'), ['apple', 'banana', 'take it for granted']);
});
