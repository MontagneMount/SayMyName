// 2026-11-23 用户决定：DeepSeek 是主用服务、唯一测试的服务。这里用假服务按 DeepSeek 的接口形状测：
// 预设排第一且标推荐；流式带 keep-alive 注释行、首块 role、reasoning_content（deepseek-reasoner）、最后一块带 usage；
// 只对 DeepSeek 加 stream_options.include_usage；错误体 { error: { message } } 和 402 余额不足给出中文提示。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';

const llmLib = require('../../electron/lib/llm.js');
const { createSecrets } = require('../../electron/lib/secrets.js');

const fakeSafe = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('ENC:' + Buffer.from(s).toString('hex')),
  decryptString: (b) => Buffer.from(String(b).slice(4), 'hex').toString(),
};

async function fakeDeepSeek(t, handler) {
  const calls = [];
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ url: req.url, auth: req.headers.authorization, body });
      handler(req, body, res);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => srv.close(r)));
  return { base: `http://127.0.0.1:${srv.address().port}/v1`, calls };
}

function setup(t, base, preset = 'deepseek', model = 'deepseek-chat') {
  const dir = tmpDir(t);
  const secrets = createSecrets(path.join(dir, 'secrets.json'), { safeStorage: fakeSafe });
  const settings = {
    llmProviders: [{ id: 'ds', preset, name: 'DeepSeek', baseUrl: base, model, needsKey: true }],
    llmRoutes: {},
  };
  secrets.set('ds', 'sk-fake-deepseek');
  return createLlm(settings, secrets, dir);
}
function createLlm(settings, secrets, dir) {
  return llmLib.createLlm({
    getSettings: () => settings,
    secrets,
    usageFile: path.join(dir, 'llm-usage.json'),
    sleep: () => Promise.resolve(),
    now: () => new Date(2026, 10, 23, 10, 0, 0),
  });
}
const chunk = (choices, extra = {}) =>
  `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', created: 1763700000, model: 'deepseek-chat', system_fingerprint: 'fp_x', choices, ...extra })}\n\n`;

test('预设：DeepSeek 排第一、是主用（primary）且标为测试对象；其它预设都不测试', () => {
  const { PRESETS, PRIMARY_PRESET } = llmLib;
  assert.equal(PRIMARY_PRESET, 'deepseek');
  assert.equal(PRESETS[0].preset, 'deepseek');
  assert.equal(PRESETS[0].primary, true);
  assert.equal(PRESETS[0].tested, true);
  assert.equal(PRESETS[0].baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(PRESETS[0].model, 'deepseek-chat');
  for (const p of PRESETS.slice(1)) {
    assert.equal(!!p.primary, false, p.preset);
    assert.equal(p.tested, false, p.preset);
  }
  // 2026-11-23 只有 DeepSeek 用真实 Key 测过；别家都不能标 verified
  assert.equal(PRESETS[0].verified, true);
  assert.equal(PRESETS[0].verifiedOn, '2026-11-23');
  assert.ok(PRESETS.slice(1).every((p) => p.verified === false));
});

test('DeepSeek 非流式：完整的 chat.completion 形状，usage 带缓存命中字段也能读', async (t) => {
  const s = await fakeDeepSeek(t, (req, body, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'c0',
        object: 'chat.completion',
        created: 1763700000,
        model: 'deepseek-chat',
        choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, logprobs: null, finish_reason: 'stop' }],
        usage: {
          prompt_tokens: 11,
          completion_tokens: 1,
          total_tokens: 12,
          prompt_cache_hit_tokens: 8,
          prompt_cache_miss_tokens: 3,
        },
        system_fingerprint: 'fp_x',
      }),
    );
  });
  const llm = setup(t, s.base);
  const r = await llm.chat({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(r.text, 'OK');
  assert.deepEqual(r.usage, { prompt: 11, completion: 1 });
  assert.equal(r.estimated, false);
  assert.equal(s.calls[0].url, '/v1/chat/completions');
  assert.equal(s.calls[0].auth, 'Bearer sk-fake-deepseek');
  assert.equal(s.calls[0].body.stream_options, undefined, '非流式不加 stream_options');
});

test('DeepSeek 流式：keep-alive 注释行、首块 role、reasoning_content 不进正文、最后一块 usage', async (t) => {
  const s = await fakeDeepSeek(t, (req, body, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(': keep-alive\n\n');
    res.write(
      chunk([{ index: 0, delta: { role: 'assistant', content: null, reasoning_content: '' }, finish_reason: null }]),
    );
    res.write(chunk([{ index: 0, delta: { content: null, reasoning_content: '先想一想' }, finish_reason: null }]));
    res.write(chunk([{ index: 0, delta: { content: 'Hel' }, finish_reason: null }]));
    res.write(': keep-alive\n\n');
    res.write(chunk([{ index: 0, delta: { content: 'lo' }, finish_reason: null }]));
    res.write(chunk([{ index: 0, delta: { content: '' }, finish_reason: 'stop' }]));
    res.write(chunk([], { usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } }));
    res.end('data: [DONE]\n\n');
  });
  const llm = setup(t, s.base, 'deepseek', 'deepseek-reasoner');
  const deltas = [];
  const r = await llm.chat({
    messages: [{ role: 'user', content: 'x' }],
    stream: true,
    onDelta: (d) => deltas.push(d),
  });
  assert.equal(r.text, 'Hello');
  assert.deepEqual(deltas, ['Hel', 'lo']);
  assert.deepEqual(r.usage, { prompt: 5, completion: 2 });
  assert.equal(r.estimated, false);
  assert.deepEqual(s.calls[0].body.stream_options, { include_usage: true });
});

test('别家预设流式时不加 stream_options（不一定认这个参数）', async (t) => {
  const s = await fakeDeepSeek(t, (req, body, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(chunk([{ index: 0, delta: { content: 'x' } }]) + 'data: [DONE]\n\n');
  });
  const llm = setup(t, s.base, 'kimi', 'moonshot-v1-8k');
  await llm.chat({ messages: [{ role: 'user', content: 'x' }], stream: true });
  assert.equal(s.calls[0].body.stream_options, undefined);
});

test('DeepSeek 错误体：401 Key 无效不重试；402 余额不足给中文提示并带上服务商原话', async (t) => {
  let status = 401;
  const s = await fakeDeepSeek(t, (req, body, res) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    const message = status === 402 ? 'Insufficient Balance' : 'Authentication Fails (no such user)';
    res.end(
      JSON.stringify({
        error: {
          message,
          type: status === 402 ? 'unknown_error' : 'authentication_error',
          param: null,
          code: 'invalid_request_error',
        },
      }),
    );
  });
  const llm = setup(t, s.base);
  await assert.rejects(llm.chat({ messages: [{ role: 'user', content: 'x' }] }), /API Key 无效/);
  assert.equal(s.calls.length, 1, '401 不重试');
  status = 402;
  await assert.rejects(llm.chat({ messages: [{ role: 'user', content: 'x' }] }), (e) => {
    assert.match(e.message, /余额不足（HTTP 402）/);
    assert.match(e.message, /Insufficient Balance/);
    assert.ok(!/"error"/.test(e.message), '只显示 message，不贴整段 JSON');
    return true;
  });
});

test('JSON 模式：DeepSeek 支持 response_format json_object，请求里带上', async (t) => {
  const s = await fakeDeepSeek(t, (req, body, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        choices: [{ index: 0, message: { role: 'assistant', content: '{"a":1}' }, finish_reason: 'stop' }],
      }),
    );
  });
  const llm = setup(t, s.base);
  const r = await llm.chat({ messages: [{ role: 'user', content: 'Reply in json' }], json: true });
  assert.equal(r.text, '{"a":1}');
  assert.deepEqual(s.calls[0].body.response_format, { type: 'json_object' });
});

test('默认路由：配了 DeepSeek 时没指定的用途走 DeepSeek；没有 DeepSeek 用第一个添加的；用户指定的路由和 off 不被覆盖', async (t) => {
  const s = await fakeDeepSeek(t, (req, body, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        choices: [{ index: 0, message: { role: 'assistant', content: body.model }, finish_reason: 'stop' }],
      }),
    );
  });
  const dir = tmpDir(t);
  const secrets = createSecrets(path.join(dir, 'secrets.json'), { safeStorage: fakeSafe });
  for (const id of ['kimi1', 'ds1', 'ds2']) secrets.set(id, 'sk-' + id);
  const kimi = { id: 'kimi1', preset: 'kimi', name: 'Kimi', baseUrl: s.base, model: 'moonshot', needsKey: true };
  const ds1 = {
    id: 'ds1',
    preset: 'deepseek',
    name: 'DeepSeek',
    baseUrl: s.base,
    model: 'deepseek-chat',
    needsKey: true,
  };
  const ds2 = {
    id: 'ds2',
    preset: 'deepseek',
    name: 'DeepSeek 2',
    baseUrl: s.base,
    model: 'deepseek-reasoner',
    needsKey: true,
  };
  const olla = { id: 'o1', preset: 'ollama', name: 'Ollama', baseUrl: s.base, model: 'qwen', needsKey: false };
  let settings = { llmProviders: [kimi, olla], llmRoutes: {} };
  const make = () =>
    llmLib.createLlm({
      getSettings: () => settings,
      secrets,
      usageFile: path.join(dir, 'u.json'),
      sleep: () => Promise.resolve(),
    });
  const ask = (route) =>
    make()
      .chat({ route, messages: [{ role: 'user', content: 'x' }] })
      .then((r) => r.text);

  // 没有 DeepSeek：用第一个添加的
  assert.equal(await ask('explain'), 'moonshot');
  // 后加的 DeepSeek 也成为默认（第一个 DeepSeek）
  settings = { llmProviders: [kimi, olla, ds1, ds2], llmRoutes: {} };
  for (const r of ['translate', 'explain', 'chat', 'generate']) assert.equal(await ask(r), 'deepseek-chat', r);
  assert.equal(llmLib.defaultProvider(settings.llmProviders).id, 'ds1');
  // 用户明确指定的不覆盖：chat → Ollama、generate 关掉、default → Kimi 时没指定的用途走 Kimi
  settings = { llmProviders: [kimi, olla, ds1], llmRoutes: { chat: 'o1', generate: 'off' } };
  assert.equal(await ask('chat'), 'qwen');
  assert.equal(make().ready('generate'), false);
  assert.equal(await ask('explain'), 'deepseek-chat');
  settings = { llmProviders: [kimi, olla, ds1], llmRoutes: { default: 'kimi1' } };
  assert.equal(await ask('explain'), 'moonshot');
  // 指向已删除服务的路由退回默认（DeepSeek）
  settings = { llmProviders: [kimi, ds1], llmRoutes: { translate: 'gone' } };
  assert.equal(await ask('translate'), 'deepseek-chat');
  assert.equal(llmLib.defaultProvider([]), null);
});

test('IPC llm:list 带上 defaultId（设置页「默认（…）」显示 DeepSeek）', async (t) => {
  const llmIpc = require('../../electron/ipc/llm.js');
  const dir = tmpDir(t);
  const secrets = createSecrets(path.join(dir, 'secrets.json'), { safeStorage: fakeSafe });
  let settings = { llmProviders: [], llmRoutes: {} };
  const h = {};
  llmIpc.register(
    { handle: (n, fn) => (h[n] = fn) },
    {
      getSettings: () => settings,
      setSettings: (p) => (settings = { ...settings, ...p }),
      getSecrets: () => secrets,
      getLlm: () => llmLib.createLlm({ getSettings: () => settings, secrets }),
    },
  );
  assert.equal((await h['llm:list']({})).defaultId, null);
  const k = await h['llm:save']({}, { provider: { preset: 'kimi', name: 'Kimi', model: 'moonshot-v1-8k' } });
  assert.equal(k.defaultId, k.providers[0].id, '只有 Kimi 时默认是它');
  const r = await h['llm:save']({}, { provider: { preset: 'deepseek', name: 'DeepSeek', model: 'deepseek-chat' } });
  const ds = r.providers.find((p) => p.preset === 'deepseek');
  assert.equal(r.defaultId, ds.id, '加了 DeepSeek 后默认变成 DeepSeek');
  assert.deepEqual(r.routes, {}, '不替用户写路由');
});
