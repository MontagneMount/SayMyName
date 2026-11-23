// LLM 接入层（规划 2.2.5）：本地起一个假服务（按主测服务 DeepSeek 的接口形状回复），测普通返回、SSE 流式、重试、超时、取消、JSON 模式回退、用量和迁移
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';

const llmLib = require('../../electron/lib/llm.js');
const { createSecrets } = require('../../electron/lib/secrets.js');
const { llmBatch, translateTexts } = require('../../electron/lib/translate.js');
const llmIpc = require('../../electron/ipc/llm.js');

const { createLlm, createSSEParser, extractJson, migrateLegacy, endpointOf } = llmLib;

/** 假 safeStorage：可逆变换，能看出“确实没存明文” */
const fakeSafe = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('ENC:' + Buffer.from(s).toString('hex')),
  decryptString: (b) => Buffer.from(String(b).slice(4), 'hex').toString(),
};

/** 起一个假服务：handler(req, body, res) 自己决定怎么回 */
async function fakeServer(t, handler) {
  const calls = [];
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ url: req.url, auth: req.headers.authorization, body });
      handler(req, body, res, calls.length);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => srv.close(r)));
  return { base: `http://127.0.0.1:${srv.address().port}/v1`, calls };
}

/** DeepSeek 形状的非流式回复（id / object / model / finish_reason / 带缓存命中字段的 usage） */
const reply = (res, content, usage) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      id: 'chatcmpl-fake',
      object: 'chat.completion',
      created: 1763700000,
      model: 'deepseek-chat',
      choices: [{ index: 0, message: { role: 'assistant', content }, logprobs: null, finish_reason: 'stop' }],
      usage: usage && {
        ...usage,
        total_tokens: (usage.prompt_tokens || 0) + (usage.completion_tokens || 0),
        prompt_cache_hit_tokens: 0,
        prompt_cache_miss_tokens: usage.prompt_tokens || 0,
      },
      system_fingerprint: 'fp_fake',
    }),
  );
};

function setup(t, base, extra = {}) {
  const dir = tmpDir(t);
  const secrets = createSecrets(path.join(dir, 'secrets.json'), { safeStorage: fakeSafe });
  let settings = {
    llmProviders: [
      { id: 'p1', preset: 'deepseek', name: '测试服务', baseUrl: base, model: 'deepseek-chat', needsKey: true },
    ],
    llmRoutes: {},
    ...extra,
  };
  secrets.set('p1', 'sk-test-123');
  const llm = createLlm({
    getSettings: () => settings,
    secrets,
    usageFile: path.join(dir, 'llm-usage.json'),
    sleep: () => Promise.resolve(),
    now: () => new Date(2026, 10, 14, 10, 0, 0),
  });
  return { dir, secrets, llm, set: (p) => (settings = { ...settings, ...p }), get: () => settings };
}

test('endpointOf：补上 /chat/completions，非 http 地址报错', () => {
  assert.equal(endpointOf('https://api.deepseek.com/v1/'), 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(endpointOf('http://x/v1/chat/completions'), 'http://x/v1/chat/completions');
  assert.throws(() => endpointOf('api.deepseek.com'), /http/);
});

test('extractJson：整段、```json 围栏、夹在文字里都能抠出来', () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(extractJson('好的，结果如下：{"a":3} 希望有帮助'), { a: 3 });
  assert.throws(() => extractJson('没有 JSON'), /JSON/);
});

test('SSE 解析：跨 chunk 的行、\\r\\n、[DONE]', () => {
  const got = [];
  const p = createSSEParser((d) => got.push(d));
  p.push('data: {"x":1}\r\n\r\nda');
  p.push('ta: {"x":2}\n\ndata: [DONE]');
  p.end();
  assert.deepEqual(got, ['{"x":1}', '{"x":2}', '[DONE]']);
});

test('普通调用：带 Bearer Key、记录用量', async (t) => {
  const s = await fakeServer(t, (req, body, res) => reply(res, 'Hi there', { prompt_tokens: 7, completion_tokens: 2 }));
  const { llm, dir } = setup(t, s.base);
  const r = await llm.chat({ route: 'explain', messages: [{ role: 'user', content: 'hello' }] });
  assert.equal(r.text, 'Hi there');
  assert.equal(s.calls[0].url, '/v1/chat/completions');
  assert.equal(s.calls[0].auth, 'Bearer sk-test-123');
  assert.equal(s.calls[0].body.model, 'deepseek-chat');
  const u = llm.usage();
  assert.deepEqual(u.today, { requests: 1, prompt: 7, completion: 2 });
  assert.ok(fs.existsSync(path.join(dir, 'llm-usage.json')));
});

test('流式：逐段回调 onDelta，拼出完整文本；没有 usage 时按字数估算', async (t) => {
  const s = await fakeServer(t, (req, body, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const parts = ['Hel', 'lo', ', 世界'];
    let i = 0;
    const tick = () => {
      if (i < parts.length) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: parts[i++] } }] })}\n\n`);
        setTimeout(tick, 5);
      } else {
        res.end('data: [DONE]\n\n');
      }
    };
    tick();
  });
  const { llm } = setup(t, s.base);
  const deltas = [];
  const r = await llm.chat({
    messages: [{ role: 'user', content: 'x' }],
    stream: true,
    onDelta: (d) => deltas.push(d),
  });
  assert.equal(r.text, 'Hello, 世界');
  assert.deepEqual(deltas, ['Hel', 'lo', ', 世界']);
  assert.equal(s.calls[0].body.stream, true);
  assert.equal(r.estimated, true);
  assert.ok(r.usage.completion > 0);
});

test('500 / 429 自动重试，成功后返回；401 不重试并给出中文提示', async (t) => {
  const s = await fakeServer(t, (req, body, res, n) => {
    if (n === 1) return res.writeHead(500).end('boom');
    if (n === 2) return res.writeHead(429).end('slow down');
    reply(res, 'ok');
  });
  const { llm } = setup(t, s.base);
  const r = await llm.chat({ messages: [{ role: 'user', content: 'x' }] });
  assert.equal(r.text, 'ok');
  assert.equal(s.calls.length, 3);

  const s2 = await fakeServer(t, (req, body, res) => res.writeHead(401).end('{"error":"bad key"}'));
  const b = setup(t, s2.base);
  await assert.rejects(b.llm.chat({ messages: [{ role: 'user', content: 'x' }] }), /API Key 无效/);
  assert.equal(s2.calls.length, 1);
});

test('超时报错（不无限等）；外部取消立刻停', async (t) => {
  const s = await fakeServer(t, () => {}); // 永远不回
  const { llm } = setup(t, s.base);
  await assert.rejects(
    llm.chat({ messages: [{ role: 'user', content: 'x' }], timeoutMs: 80, retries: 0 }),
    (e) => e.code === 'TIMEOUT',
  );
  const ac = new AbortController();
  const p = llm.chat({ messages: [{ role: 'user', content: 'x' }], timeoutMs: 5000, signal: ac.signal });
  setTimeout(() => ac.abort(), 30);
  await assert.rejects(p, (e) => e.code === 'ABORTED');
});

test('JSON 模式：接口不认 response_format 时自动去掉重发', async (t) => {
  const s = await fakeServer(t, (req, body, res) => {
    if (body.response_format) return res.writeHead(400).end('{"error":"response_format is not supported"}');
    reply(res, '{"ok":true}');
  });
  const { llm } = setup(t, s.base);
  const r = await llm.chat({ messages: [{ role: 'user', content: 'x' }], json: true });
  assert.deepEqual(extractJson(r.text), { ok: true });
  assert.equal(s.calls.length, 2);
  assert.ok(s.calls[0].body.response_format && !s.calls[1].body.response_format);
});

test('路由：按用途选服务，off 表示不用；缺 Key 时 ready=false 并报中文错误', async (t) => {
  const s = await fakeServer(t, (req, body, res) => reply(res, body.model));
  const ctx = setup(t, s.base);
  ctx.set({
    llmProviders: [
      ...ctx.get().llmProviders,
      { id: 'p2', preset: 'ollama', name: '本机', baseUrl: s.base, model: 'qwen', needsKey: false },
    ],
    llmRoutes: { chat: 'p2', generate: 'off' },
  });
  assert.equal((await ctx.llm.chat({ route: 'chat', messages: [{ role: 'user', content: 'x' }] })).text, 'qwen');
  assert.equal(
    (await ctx.llm.chat({ route: 'explain', messages: [{ role: 'user', content: 'x' }] })).text,
    'deepseek-chat',
  );
  assert.equal(s.calls[0].auth, undefined, 'Ollama 不发 Authorization');
  assert.equal(ctx.llm.ready('generate'), false);
  ctx.secrets.remove('p1');
  assert.equal(ctx.llm.ready('explain'), false);
  await assert.rejects(ctx.llm.chat({ route: 'explain', messages: [{ role: 'user', content: 'x' }] }), /API Key/);
});

test('secrets：落盘不是明文；解不开时当作没填；清空即删除', (t) => {
  const dir = tmpDir(t);
  const file = path.join(dir, 'secrets.json');
  const sec = createSecrets(file, { safeStorage: fakeSafe });
  sec.set('a', 'sk-very-secret');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('sk-very-secret'));
  assert.equal(createSecrets(file, { safeStorage: fakeSafe }).get('a'), 'sk-very-secret');
  const broken = {
    ...fakeSafe,
    decryptString: () => {
      throw new Error('换了电脑');
    },
  };
  assert.equal(createSecrets(file, { safeStorage: broken }).get('a'), '');
  sec.set('a', '');
  assert.equal(sec.has('a'), false);
  const plain = createSecrets(path.join(dir, 's2.json'), {});
  plain.set('b', 'k');
  assert.equal(plain.get('b'), 'k');
  assert.equal(plain.status().encrypted, false);
});

test('迁移：旧 settings.llm 的明文 Key 挪进 secrets，识别预设，翻译路由指过去', (t) => {
  const dir = tmpDir(t);
  const sec = createSecrets(path.join(dir, 'secrets.json'), { safeStorage: fakeSafe });
  const patch = migrateLegacy(
    { llm: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-old', model: 'deepseek-chat' }, llmProviders: [] },
    sec,
  );
  assert.ok('llm' in patch && patch.llm === undefined, '清掉明文字段');
  assert.equal(patch.llmProviders[0].preset, 'deepseek');
  assert.equal(patch.llmRoutes.translate, patch.llmProviders[0].id);
  assert.equal(sec.get(patch.llmProviders[0].id), 'sk-old');
  assert.equal(JSON.stringify({ ...patch }).includes('sk-old'), false);
  // 空的旧字段：只删字段，不建服务
  const p2 = migrateLegacy({ llm: { baseUrl: '', apiKey: '', model: '' } }, sec);
  assert.equal(p2.llmProviders, undefined);
  assert.equal(migrateLegacy({}, sec), null);
});

test('翻译：llmBatch 解析 JSON；translateTexts 选了大模型但没配好时退回免费通道的判断', async () => {
  const arr = await llmBatch(['a', 'b'], async (messages, o) => {
    assert.equal(o.json, true);
    return '```json\n{"translations":["甲","乙"]}\n```';
  });
  assert.deepEqual(arr, ['甲', '乙']);
  const calls = [];
  const fake = {
    ready: () => true,
    chat: async (o) => {
      calls.push(o.route);
      return { text: '{"translations":["早上好"]}' };
    },
  };
  const r = await translateTexts(['Good morning (unit-test-only).'], { translateProvider: 'llm' }, { llm: fake });
  assert.equal(r.provider, 'llm');
  assert.deepEqual(r.texts, ['早上好']);
  assert.deepEqual(calls, ['translate']);
});

test('IPC：保存服务时 Key 只进不出；删除服务连带删除 Key 和路由', async (t) => {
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
      getLlm: () => createLlm({ getSettings: () => settings, secrets }),
    },
  );
  const presets = await h['llm:presets']({});
  assert.ok(presets.some((p) => p.preset === 'ollama' && p.needsKey === false));
  const r = await h['llm:save'](
    {},
    { provider: { preset: 'deepseek', name: 'DS', model: 'deepseek-chat' }, apiKey: ' sk-abc ' },
  );
  const id = r.saved;
  assert.equal(r.providers[0].baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(r.providers[0].hasKey, true);
  assert.equal(JSON.stringify(r).includes('sk-abc'), false);
  assert.equal(JSON.stringify(settings).includes('sk-abc'), false);
  assert.equal(secrets.get(id), 'sk-abc');
  // 不传 apiKey：保留原 Key
  await h['llm:save']({}, { provider: { ...r.providers[0], model: 'deepseek-reasoner' } });
  assert.equal(secrets.get(id), 'sk-abc');
  await assert.rejects(async () => h['llm:save']({}, { provider: { preset: 'custom', baseUrl: 'ftp://x' } }), /http/);
  const routes = await h['llm:routes']({}, { chat: id, explain: 'nope', translate: 'off' });
  assert.deepEqual(routes.routes, { chat: id, translate: 'off' });
  const after = await h['llm:remove']({}, id);
  assert.equal(after.providers.length, 0);
  assert.deepEqual(after.routes, { translate: 'off' });
  assert.equal(secrets.has(id), false);
});

test('Q8 用量提醒：超过阈值提醒一次、不拦截；调高阈值后再超过再提醒；0 = 不提醒', async (t) => {
  const s = await fakeServer(t, (req, body, res) => reply(res, 'ok', { prompt_tokens: 60, completion_tokens: 40 }));
  const alerts = [];
  const dir = tmpDir(t);
  const secrets = createSecrets(path.join(dir, 'secrets.json'), { safeStorage: fakeSafe });
  secrets.set('p1', 'sk-test-123');
  let settings = {
    llmProviders: [{ id: 'p1', preset: 'custom', name: '测试服务', baseUrl: s.base, model: 'm1', needsKey: true }],
    llmRoutes: {},
    llmUsageAlert: 0,
  };
  const llm = createLlm({
    getSettings: () => settings,
    secrets,
    usageFile: path.join(dir, 'llm-usage.json'),
    sleep: () => Promise.resolve(),
    now: () => new Date(2026, 10, 14, 10, 0, 0),
    onUsageAlert: (a) => alerts.push(a),
  });
  const ask = () => llm.chat({ route: 'explain', messages: [{ role: 'user', content: 'hi' }] });
  await ask(); // 100
  assert.equal(alerts.length, 0, '0 = 不提醒');
  settings = { ...settings, llmUsageAlert: 250 };
  await ask(); // 200
  assert.equal(alerts.length, 0);
  await ask(); // 300 ≥ 250
  assert.deepEqual(alerts, [{ day: '2026-11-14', tokens: 300, limit: 250 }]);
  const r = await ask(); // 400：同一阈值不再提醒，请求照常
  assert.equal(r.text, 'ok');
  assert.equal(alerts.length, 1);
  settings = { ...settings, llmUsageAlert: 450 };
  await ask(); // 500 ≥ 450
  assert.equal(alerts.length, 2);
  assert.equal(alerts[1].limit, 450);
  assert.deepEqual(llm.usage().today, { requests: 5, prompt: 300, completion: 200 });
});
