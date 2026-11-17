import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';

const { createMyWords, normWord } = require('../../electron/lib/mywords.js');

function book(t, start = '2026-11-14T03:00:00Z') {
  let clock = new Date(start);
  const file = path.join(tmpDir(t), 'mywords.json');
  return {
    m: createMyWords(file, { now: () => clock }),
    file,
    tick: (days) => (clock = new Date(clock.getTime() + days * 86400000)),
  };
}

const score = (subs = [], missing = []) => ({
  issues: { substitutions: subs.map((e) => ({ expected: e, heard: 'x' })), missing },
});

test('难词：三次评分聚合，功能词被过滤，跟读来源至少错 2 次才显示', (t) => {
  const { m, tick } = book(t);
  m.recordScore(score(['weather', 'the'], ['really', 'a']), {
    docId: 'd1',
    segId: 's1',
    text: 'I really weather the plan worked.',
  });
  tick(1);
  m.recordScore(score(['weather'], ['of']), { docId: 'd1', segId: 's1', text: 'I really weather the plan worked.' });
  tick(1);
  m.recordScore(score(['world', 'weather']), { docId: 'd2', segId: 's4', text: 'Hello world, I weather so.' });
  const list = m.list();
  assert.deepEqual(
    list.map((x) => x.word),
    ['weather'],
  ); // really / world 只错过 1 次；the / a / of 是功能词
  assert.equal(list[0].count, 3);
  assert.equal(list[0].sources.shadow, 3);
  assert.equal(list[0].contexts.length, 2); // 同一句只留一条
  assert.equal(list[0].contexts[0].docId, 'd2');
});

test('难词：查词和拼错一次就收录；排序按出错次数 × 时间衰减', (t) => {
  const { m, tick } = book(t);
  for (let i = 0; i < 4; i++) m.record('journey', { source: 'spelling' });
  tick(60); // 两个月前错了 4 次
  m.record('quiet', { source: 'lookup' });
  m.record('quiet', { source: 'lookup' });
  const list = m.list();
  assert.deepEqual(
    list.map((x) => x.word),
    ['quiet', 'journey'],
  );
  assert.ok(list[1].heat < 0.5);
  assert.equal(m.list({ source: 'spelling' }).length, 1);
  assert.equal(m.record('the', { source: 'lookup' }), null);
});

test('难词：回填历史只做一次，按原来的时间算热度；可以移出', (t) => {
  const { m, file } = book(t);
  const recs = [
    {
      docId: 'd1',
      segId: 's1',
      text: 'Practice makes perfect.',
      rec: { at: '2026-11-01T02:00:00Z', result: score(['perfect']) },
    },
    {
      docId: 'd1',
      segId: 's1',
      text: 'Practice makes perfect.',
      rec: { at: '2026-11-10T02:00:00Z', result: score(['perfect']) },
    },
    { docId: 'd1', segId: 's2', text: 'x', rec: { at: 'bad', result: null } },
  ];
  assert.equal(
    m.backfill(function* () {
      yield* recs;
    }),
    2,
  );
  assert.equal(
    m.backfill(function* () {
      yield* recs;
    }),
    0,
  );
  const [x] = m.list();
  assert.equal(x.word, 'perfect');
  assert.equal(x.firstAt, '2026-11-01T02:00:00.000Z');
  assert.equal(x.lastAt, '2026-11-10T02:00:00.000Z');
  assert.equal(createMyWords(file).list().length, 1);
  assert.equal(m.remove('perfect'), true);
  assert.equal(m.list().length, 0);
});

test('难词：词形规范化', () => {
  assert.equal(normWord('World,'), 'world');
  assert.equal(normWord('it’s'), '');
  assert.equal(normWord('x'), '');
  assert.equal(normWord('123'), '');
});

test('Q41：停用词 though / thought 自动不收，手动收藏可以收，马上显示，重复收藏不重复计数', (t) => {
  const { m } = book(t);
  assert.equal(m.record('though', { source: 'lookup' }), null);
  const x = m.favorite('Though');
  assert.equal(x.word, 'though');
  assert.equal(x.sources.manual, 1);
  m.favorite('though');
  m.favorite('thought');
  const list = m.list();
  assert.ok(list.some((w) => w.word === 'though' && w.count === 1));
  assert.ok(list.some((w) => w.word === 'thought'));
  assert.equal(m.favorite('你好'), null);
  assert.equal(m.list({ source: 'manual' }).length, 2);
});
