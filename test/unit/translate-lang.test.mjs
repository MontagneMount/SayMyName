import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { translateTexts, llmBatch } = require('../../electron/lib/translate.js');

function stubFetch(handler) {
  const prev = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return handler(String(url));
  };
  return { calls, restore: () => (globalThis.fetch = prev) };
}
const ok = (j) => ({ ok: true, status: 200, json: async () => j });
const bad = (status = 500) => ({ ok: false, status, json: async () => ({}) });

test('审查：日语素材告诉 MyMemory 源语言是 ja', async (t) => {
  const f = stubFetch(() => ok({ responseData: { translatedText: '早上好（测试1）' } }));
  t.after(f.restore);
  const r = await translateTexts(['おはようございます（テスト1）'], { translateProvider: 'mymemory' }, { lang: 'ja' });
  assert.equal(r.texts[0], '早上好（测试1）');
  assert.match(f.calls[0], /langpair=ja\|zh-CN/);
});

test('审查：英语仍是 en，Google 通道也带源语言', async (t) => {
  const f = stubFetch(() => ok([[['你好（测试2）']]]));
  t.after(f.restore);
  const r = await translateTexts(['Hello there (test 2).'], { translateProvider: 'google' }, {});
  assert.equal(r.texts[0], '你好（测试2）');
  assert.match(f.calls[0], /sl=en&/);
  const f2 = stubFetch(() => ok([[['谢谢（测试3）']]]));
  t.after(f2.restore);
  await translateTexts(['ありがとう（テスト3）'], { translateProvider: 'google' }, { lang: 'ja' });
  assert.match(f2.calls[0], /sl=ja&/);
});

test('审查：主通道失败时会换备用通道（之前异常被吞成空值，只发了一次请求）', async (t) => {
  const f = stubFetch((url) => (url.includes('mymemory') ? bad(503) : ok([[['猫在睡觉（测试4）']]])));
  t.after(f.restore);
  const r = await translateTexts(['The cat is sleeping (test 4).'], { translateProvider: 'mymemory' }, {});
  assert.equal(r.texts[0], '猫在睡觉（测试4）');
  assert.equal(r.provider, 'google');
  assert.equal(r.failed, 0);
  assert.ok(f.calls.some((u) => u.includes('mymemory')) && f.calls.some((u) => u.includes('googleapis')));
});

test('审查：两个通道都失败时把错误带回去', async (t) => {
  const f = stubFetch(() => bad(502));
  t.after(f.restore);
  const r = await translateTexts(['Nothing works today (test 5).'], { translateProvider: 'mymemory' }, {});
  assert.equal(r.failed, 1);
  assert.match(r.error, /HTTP 502/);
});

test('审查：大模型提示词按语言写', async () => {
  let sys = '';
  await llmBatch(['こんにちは'], async (m) => ((sys = m[0].content), '{"translations":["你好"]}'), 'ja');
  assert.match(sys, /日文/);
  assert.doesNotMatch(sys, /每一行英文/);
  await llmBatch(['Hi'], async (m) => ((sys = m[0].content), '{"translations":["嗨"]}'));
  assert.match(sys, /每一行英文/);
});

// Q87：大模型 → MyMemory → Google 的备用链，公共备用服务要用户开关
const llmFail = {
  ready: () => true,
  chat: async () => {
    throw new Error('模型挂了');
  },
};

test('Q87：大模型失败、没开「公共翻译备用服务」→ 不请求任何公共服务，并标记 fallbackOff', async (t) => {
  const f = stubFetch(() => ok([[['不应该被调用']]]));
  t.after(f.restore);
  const r = await translateTexts(['The cat is sleeping (test 87a).'], { translateProvider: 'llm' }, { llm: llmFail });
  assert.equal(f.calls.length, 0);
  assert.equal(r.texts[0], null);
  assert.equal(r.failed, 1);
  assert.equal(r.fallbackOff, true);
  assert.match(r.error, /模型挂了/);
});

test('Q87：开了备用：大模型 → MyMemory → Google，两步都试到', async (t) => {
  const f = stubFetch((url) => (url.includes('mymemory') ? bad(503) : ok([[['猫在睡觉（测试87b）']]])));
  t.after(f.restore);
  const r = await translateTexts(
    ['The cat is sleeping (test 87b).'],
    { translateProvider: 'llm', allowPublicTranslateFallback: true },
    { llm: llmFail },
  );
  assert.equal(r.texts[0], '猫在睡觉（测试87b）');
  assert.equal(r.provider, 'google');
  assert.equal(r.fallbackOff, undefined);
  const order = f.calls.map((u) => (u.includes('mymemory') ? 'mymemory' : 'google'));
  assert.deepEqual(order, ['mymemory', 'google']);
});

test('Q87：备用链只试没译成的句子；MyMemory 能译就不再请求 Google', async (t) => {
  const f = stubFetch(() => ok({ responseData: { translatedText: '备用翻译（测试87c）' } }));
  t.after(f.restore);
  const r = await translateTexts(
    ['Fallback line (test 87c).'],
    { translateProvider: 'auto', allowPublicTranslateFallback: true },
    { llm: llmFail },
  );
  assert.equal(r.texts[0], '备用翻译（测试87c）');
  assert.equal(r.provider, 'mymemory');
  assert.equal(f.calls.length, 1);
});

test('Q87：fallbackChain 规则', async () => {
  const { fallbackChain } = require('../../electron/lib/translate.js');
  assert.deepEqual(fallbackChain('llm', {}), []);
  assert.deepEqual(fallbackChain('llm', { allowPublicTranslateFallback: true }), ['mymemory', 'google']);
  assert.deepEqual(fallbackChain('mymemory', {}), ['google']);
  assert.deepEqual(fallbackChain('google', {}), ['mymemory']);
});
