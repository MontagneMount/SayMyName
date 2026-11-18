import { test } from 'node:test';
import assert from 'node:assert/strict';
import { require } from './_helpers.mjs';

const retell = require('../../electron/lib/retell.js');
const retellIpc = require('../../electron/ipc/retell.js');

const SRC =
  'Tom moved to London last year. He found a small flat near the river and started working at a bakery. Every morning he bakes bread for the neighbours, and on weekends he explores museums.';

test('keywords：去掉停用词和虚词、词形还原、保持原文顺序', () => {
  const kw = retell.keywords(SRC).map((k) => k.word);
  assert.ok(kw.includes('london') && kw.includes('bakery') && kw.includes('bread'));
  assert.ok(!kw.includes('the') && !kw.includes('last') && !kw.includes('every'));
  assert.ok(kw.indexOf('london') < kw.indexOf('bakery'));
  assert.ok(retell.keywords(SRC, { max: 5 }).length === 5);
});

test('coverage：词形变化也算命中；说得太少本地总分打折', () => {
  const kw = retell.keywords(SRC);
  const c = retell.coverage(kw, 'Tom moves to London. He works in a bakery and bakes bread.');
  assert.ok(c.hits.includes('london') && c.hits.includes('bakery') && c.hits.includes('bakes'));
  assert.ok(c.misses.includes('museums'));
  assert.equal(c.rate, Math.round((c.hits.length / kw.length) * 100));
  const words = SRC.split(/\s+/).length;
  assert.ok(retell.localTotal({ rate: 80, words: 3 }, words) < retell.localTotal({ rate: 80, words: 30 }, words));
  assert.equal(retell.coverage([], 'x').rate, 0);
});

test('validate：清洗 AI 输出，坏 JSON 报 BAD_JSON', () => {
  const v = retell.validate({
    points: [{ point: 'Tom moved to London', hit: 'true', evidence: 'Tom moves to London' }, { point: '' }],
    language: { score: 140, comments_zh: '时态不统一' },
    better: [
      { yours: 'works in a bakery', better: 'started working at a bakery', why_zh: '原文是开始工作' },
      {},
      {},
      {},
    ],
    total: '72.4',
  });
  assert.equal(v.points.length, 1);
  assert.equal(v.points[0].hit, true);
  assert.equal(v.language.score, 100);
  assert.equal(v.better.length, 1);
  assert.equal(v.total, 72);
  assert.throws(
    () => retell.validate(null),
    (e) => e.code === 'BAD_JSON',
  );
  assert.throws(
    () => retell.validate({ foo: 1 }),
    (e) => e.code === 'BAD_JSON',
  );
});

test('evaluate：没配模型只给本地结果；配了模型用 AI 总分；AI 出错不影响本地结果', async () => {
  const none = await retell
    .createRetell({ llm: { ready: () => false } })
    .evaluate({ source: SRC, transcript: 'Tom lives in London' });
  assert.equal(none.ai, null);
  assert.equal(none.total, none.local.total);
  const calls = [];
  const llm = {
    ready: () => true,
    chat: async (o) => {
      calls.push(o);
      return { text: JSON.stringify({ points: [{ point: 'p', hit: false }], total: 55 }), model: 'm' };
    },
  };
  const withAi = await retell.createRetell({ llm }).evaluate({ source: SRC, transcript: 'Tom lives in London' });
  assert.equal(withAi.total, 55);
  assert.equal(calls[0].json, true);
  assert.match(calls[0].messages[0].content, /retold it from memory/);
  const bad = await retell
    .createRetell({ llm: { ready: () => true, chat: async () => ({ text: 'oops' }) } })
    .evaluate({ source: SRC, transcript: 'Tom' });
  assert.equal(bad.ai, null);
  assert.match(bad.aiError, /JSON/);
  await assert.rejects(retell.createRetell({}).evaluate({ source: ' ', transcript: '' }), (e) => e.code === 'EMPTY');
});

test('retell:run IPC：识别 → 评价 → 记活动日志；错误带 code', async () => {
  const handlers = {};
  const events = [];
  retellIpc.register(
    { handle: (ch, fn) => (handlers[ch] = fn) },
    {
      speechToText: async () => ({ text: 'Tom moved to London and works at a bakery' }),
      getLlm: () => null,
      aiRunning: new Map(),
      onEvent: (e) => events.push(e),
    },
  );
  const r = await handlers['retell:run']({}, { reqId: 'x', docId: 'd1', source: SRC, bytes: [1, 2, 3], seconds: 20 });
  assert.ok(r.local.rate > 0);
  assert.equal(events[0].type, 'retell.attempt');
  assert.equal(events[0].score, r.total);
  await assert.rejects(handlers['retell:run']({}, { source: SRC }), /^Error: EMPTY\|/);
});
