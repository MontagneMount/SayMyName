// 真实 DeepSeek 接口测试（可选，要你自己的 Key，会产生极少量调用费用，由 DeepSeek 向 Key 的主人收取）。
// 用法：DEEPSEEK_API_KEY=sk-... npm run test:deepseek
//       （可选）DEEPSEEK_BASE_URL、DEEPSEEK_MODEL 覆盖默认的 https://api.deepseek.com/v1 和 deepseek-chat
// 没设 DEEPSEEK_API_KEY 时整组跳过、退出码 0。Key 只从环境变量读，不写进任何文件，日志里也不打印。
// 不在 npm test 里跑（test/live 不在 test/unit 下）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const llmLib = require('../../electron/lib/llm.js');

const KEY = (process.env.DEEPSEEK_API_KEY || '').trim();
const skip = KEY ? false : '没设 DEEPSEEK_API_KEY，跳过真实 DeepSeek 测试';
const pre = llmLib.presetOf('deepseek');
const baseUrl = process.env.DEEPSEEK_BASE_URL || pre.baseUrl;
const model = process.env.DEEPSEEK_MODEL || pre.model;

function makeLlm() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-live-'));
  const secrets = { get: (id) => (id === 'ds' ? KEY : ''), set() {}, remove() {}, encrypted: () => false };
  return llmLib.createLlm({
    getSettings: () => ({
      llmProviders: [{ id: 'ds', preset: 'deepseek', name: 'DeepSeek', baseUrl, model, needsKey: true }],
      llmRoutes: {},
    }),
    secrets,
    usageFile: path.join(dir, 'llm-usage.json'),
  });
}

test('DeepSeek 真实接口：连通测试（llm.test）', { skip, timeout: 60000 }, async () => {
  const r = await makeLlm().test('ds');
  assert.equal(r.ok, true);
  assert.ok(r.text.length > 0);
  console.log(`  ok: ${r.model}，${r.ms} ms，回复 ${JSON.stringify(r.text)}`);
});

test('DeepSeek 真实接口：流式 + 最后一块带用量', { skip, timeout: 60000 }, async () => {
  const deltas = [];
  const r = await makeLlm().chat({
    messages: [{ role: 'user', content: 'Count from 1 to 5, separated by spaces.' }],
    stream: true,
    maxTokens: 30,
    temperature: 0,
    onDelta: (d) => deltas.push(d),
  });
  assert.ok(deltas.length >= 1);
  assert.match(r.text, /1.*5/s);
  assert.equal(r.estimated, false, 'DeepSeek 流式应返回 usage');
  console.log(`  ok: ${deltas.length} 段，用量 ${JSON.stringify(r.usage)}`);
});

test('DeepSeek 真实接口：JSON 模式', { skip, timeout: 60000 }, async () => {
  const r = await makeLlm().chat({
    messages: [{ role: 'user', content: 'Return a json object with key "word" set to "hello". Output json only.' }],
    json: true,
    maxTokens: 40,
    temperature: 0,
  });
  const j = llmLib.extractJson(r.text);
  assert.equal(j && j.word, 'hello');
});

test('DeepSeek 真实接口：错 Key 给出中文的 Key 无效提示', { skip, timeout: 60000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-live-'));
  const llm = llmLib.createLlm({
    getSettings: () => ({
      llmProviders: [{ id: 'bad', preset: 'deepseek', name: 'DeepSeek', baseUrl, model, needsKey: true }],
      llmRoutes: {},
    }),
    secrets: { get: () => 'sk-invalid-for-test', set() {}, remove() {}, encrypted: () => false },
    usageFile: path.join(dir, 'u.json'),
  });
  await assert.rejects(llm.chat({ messages: [{ role: 'user', content: 'x' }], retries: 0 }), /API Key 无效|HTTP 40/);
});
