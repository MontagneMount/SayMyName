/**
 * LLM 接入层（规划 2.2.5 / 基础件 F3）
 * - 多个“模型服务”（settings.llmProviders[]），按用途路由（settings.llmRoutes：translate / explain / chat / generate）。
 * - 一律走 OpenAI 兼容的 /chat/completions；流式用 fetch + 手动解析 SSE，不引入 SDK。
 * - API Key 不进 store.json，存在 secrets（safeStorage 加密），由 provider.id 索引。
 * - 超时、取消（AbortSignal）、429 / 5xx / 网络错误自动重试（流式已经吐出内容后不重试）。
 * - JSON 模式优先传 response_format，接口不认就自动去掉重来，再用 extractJson 从文本里抠。
 * - 每日用量记在 userdata/llm-usage.json（接口没返回 usage 时按字数估算，并标 estimated）。
 */
const { readJson, writeJsonAtomic } = require('./jsonfile');

const PRESETS = [
  {
    preset: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    needsKey: true,
    primary: true,
    hint: '推荐的主用服务：自动测试按 DeepSeek 的接口做。Key 在 DeepSeek 开放平台申请，调用费用由 DeepSeek 向你收取',
  },
  {
    preset: 'qwen',
    name: '通义千问（阿里云百炼）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    needsKey: true,
  },
  {
    preset: 'doubao',
    name: '豆包（火山方舟）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    model: '',
    needsKey: true,
    hint: '模型名填方舟控制台里的模型 ID 或推理接入点 ID（ep-…）',
  },
  {
    preset: 'kimi',
    name: 'Kimi（月之暗面）',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
    needsKey: true,
  },
  {
    preset: 'zhipu',
    name: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    needsKey: true,
  },
  {
    preset: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    needsKey: true,
    hint: '要用 chat/completions 接口能调用的模型；只开放新接口的模型（部分 Codex 模型）可能不能用',
  },
  {
    preset: 'claude',
    name: 'Claude（Anthropic）',
    baseUrl: 'https://api.anthropic.com/v1',
    model: '',
    needsKey: true,
    hint: '走 Anthropic 的 OpenAI 兼容接口；模型名填 Anthropic 控制台里的当前模型 ID',
  },
  {
    preset: 'gemini',
    name: 'Gemini（Google）',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: '',
    needsKey: true,
    hint: '走 Google 的 OpenAI 兼容接口；模型名填 Google AI Studio 里的当前模型 ID',
  },
  {
    preset: 'grok',
    name: 'Grok（xAI）',
    baseUrl: 'https://api.x.ai/v1',
    model: '',
    needsKey: true,
    hint: '模型名填 xAI 控制台里的当前模型 ID',
  },
  {
    preset: 'ollama',
    name: 'Ollama（本机，免费）',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    needsKey: false,
    hint: '先在本机安装 Ollama 并运行 ollama pull qwen2.5:7b',
  },
  { preset: 'custom', name: '自定义（OpenAI 兼容接口）', baseUrl: '', model: '', needsKey: false },
];

// 2026-11-23 用户决定：DeepSeek 是主用服务，也是唯一要测试的服务（自动测试按它的接口形状做；
// 真实 Key 测试等用户给 Key 后用 npm run test:deepseek 跑）。其它预设能用但不测试，界面标「未验证」。
// verified = 用真实 Key 测通过；通过后把日期写进 VERIFIED（例如 deepseek: '2026-12-01'）
const TESTED = { deepseek: true };
// 2026-11-23：用用户自己的 DeepSeek Key 跑 npm run test:deepseek，4 项（连通、流式 + 用量、JSON 模式、错 Key 提示）全部通过
const VERIFIED = { deepseek: '2026-11-23' };
for (const p of PRESETS) {
  p.tested = !!TESTED[p.preset];
  p.verified = !!VERIFIED[p.preset];
  if (p.verified) p.verifiedOn = VERIFIED[p.preset];
}
const PRIMARY_PRESET = 'deepseek';

const ROUTES = {
  translate: '翻译',
  explain: '讲解和纠错',
  chat: '对话陪练',
  generate: '生成素材',
};

const USAGE_KEEP_DAYS = 120;

class LlmError extends Error {
  constructor(message, { status, code, body } = {}) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

/** 没指定用途时的默认服务（2026-11-23 用户决定 DeepSeek 主用）：第一个 DeepSeek 服务；没有 DeepSeek 就用第一个添加的 */
function defaultProvider(list) {
  if (!Array.isArray(list) || !list.length) return null;
  return list.find((p) => p && p.preset === PRIMARY_PRESET) || list[0];
}

function presetOf(id) {
  return PRESETS.find((p) => p.preset === id) || PRESETS[PRESETS.length - 1];
}

function newProviderId() {
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/** 只保留认识的字段，补默认值 */
function normalizeProvider(p) {
  const pre = presetOf(p && p.preset);
  const baseUrl = String((p && p.baseUrl) || pre.baseUrl || '').trim();
  return {
    id: String((p && p.id) || newProviderId()),
    preset: pre.preset,
    name: String((p && p.name) || pre.name).slice(0, 60),
    baseUrl,
    model: String((p && p.model) || pre.model || '').trim(),
    needsKey: p && typeof p.needsKey === 'boolean' ? p.needsKey : pre.needsKey,
  };
}

function endpointOf(baseUrl) {
  const base = String(baseUrl || '')
    .trim()
    .replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw new LlmError('接口地址要以 http:// 或 https:// 开头', { code: 'BAD_URL' });
  return base.endsWith('/chat/completions') ? base : base + '/chat/completions';
}

/** 从模型回复里抠出 JSON：先整段解析，再去掉 ```json 围栏，最后找第一个 {…} / […] */
function extractJson(text) {
  const s = String(text || '').trim();
  const tries = [s, s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')];
  const obj = s.match(/\{[\s\S]*\}/);
  const arr = s.match(/\[[\s\S]*\]/);
  if (obj) tries.push(obj[0]);
  if (arr) tries.push(arr[0]);
  for (const t of tries) {
    try {
      return JSON.parse(t);
    } catch (_) {}
  }
  throw new LlmError('AI 返回的内容不是有效的 JSON', { code: 'BAD_JSON' });
}

/** SSE 解析器：按行切，只关心 data: 行；返回 { push(text), end() } */
function createSSEParser(onData) {
  let buf = '';
  const flushLine = (line) => {
    const l = line.replace(/\r$/, '');
    if (l.startsWith('data:')) onData(l.slice(5).trim());
  };
  return {
    push(chunk) {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        flushLine(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    },
    end() {
      if (buf.trim()) flushLine(buf);
      buf = '';
    },
  };
}

/** 粗略估算 token：英文约 4 字符 1 token，中文约 1 字 1 token */
function estimateTokens(text) {
  const s = String(text || '');
  const cjk = (s.match(/[\u3400-\u9fff]/g) || []).length;
  return Math.ceil(cjk + (s.length - cjk) / 4);
}

function localDay(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 老版本的 settings.llm（明文 Key）→ llmProviders + secrets。返回要 patch 进 settings 的字段，没东西可迁时返回 null */
function migrateLegacy(settings, secrets) {
  const old = settings && settings.llm;
  if (!old || typeof old !== 'object') return null;
  const has = old.apiKey || old.baseUrl || old.model;
  const patch = { llm: undefined };
  if (has && !(Array.isArray(settings.llmProviders) && settings.llmProviders.length)) {
    const host = String(old.baseUrl || '').toLowerCase();
    const guess = PRESETS.find(
      (p) => p.baseUrl && host && host.startsWith(p.baseUrl.toLowerCase().replace(/\/v\d+$/, '')),
    );
    const p = normalizeProvider({
      id: 'legacy',
      preset: guess ? guess.preset : 'custom',
      name: guess ? guess.name : '大模型（旧设置迁移）',
      baseUrl: old.baseUrl || (guess && guess.baseUrl) || '',
      model: old.model || '',
      needsKey: true,
    });
    if (old.apiKey) secrets.set(p.id, old.apiKey, { bind: p.baseUrl });
    patch.llmProviders = [p];
    patch.llmRoutes = { ...(settings.llmRoutes || {}), translate: p.id };
  }
  // 新旧并存（不该发生）时也一样：只清掉明文，不覆盖已有的 llmProviders
  return patch;
}

function createLlm({
  getSettings,
  secrets,
  usageFile,
  fetch: fetchImpl,
  now = () => new Date(),
  sleep,
  onUsageAlert,
} = {}) {
  const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a));
  const wait = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  let usageState = (usageFile && readJson(usageFile, null)) || { schemaVersion: 1, days: {} };
  if (!usageState.days) usageState.days = {};

  const providers = () => {
    const list = (getSettings() || {}).llmProviders;
    return Array.isArray(list) ? list.map(normalizeProvider) : [];
  };

  /** 用途 → 服务：先看 llmRoutes[route]，再看 llmRoutes.default，最后用默认服务（有 DeepSeek 用 DeepSeek，否则第一个） */
  function resolve(route) {
    const list = providers();
    if (!list.length) return null;
    const routes = (getSettings() || {}).llmRoutes || {};
    const id = routes[route] || routes.default;
    return list.find((p) => p.id === id) || (id === 'off' ? null : defaultProvider(list));
  }

  // 审查 2026-11-17：Key 和保存时的接口地址绑定，地址变了就不发旧 Key
  function keyOf(p) {
    return secrets ? secrets.get(p.id, { bind: p.baseUrl }) : '';
  }

  function ready(route) {
    const p = resolve(route);
    if (!p || !p.baseUrl || !p.model) return false;
    return !p.needsKey || !!keyOf(p);
  }

  function recordUsage(p, usage, estimated) {
    const day = localDay(now());
    const d = (usageState.days[day] = usageState.days[day] || {});
    const u = (d[p.id] = d[p.id] || { requests: 0, prompt: 0, completion: 0, estimated: 0 });
    u.requests++;
    u.prompt += usage.prompt || 0;
    u.completion += usage.completion || 0;
    if (estimated) u.estimated++;
    // Q8：可选的每日用量提醒（settings.llmUsageAlert = 每天多少 tokens，0 = 不提醒）。只提醒、不拦截请求；每天最多一次
    const limit = Math.max(0, Math.floor(Number((getSettings() || {}).llmUsageAlert) || 0));
    if (limit) {
      const total = Object.values(d).reduce((n, x) => n + (x.prompt || 0) + (x.completion || 0), 0);
      const alerts = (usageState.alerts = usageState.alerts || {});
      if (total >= limit && !(alerts[day] >= limit)) {
        alerts[day] = limit; // 当天调高阈值后，超过新阈值会再提醒一次
        if (onUsageAlert) {
          try {
            onUsageAlert({ day, tokens: total, limit });
          } catch (_) {}
        }
      }
    }
    const keys = Object.keys(usageState.days).sort();
    while (keys.length > USAGE_KEEP_DAYS) delete usageState.days[keys.shift()];
    if (usageState.alerts) for (const k of Object.keys(usageState.alerts)) if (k !== day) delete usageState.alerts[k];
    if (usageFile) {
      try {
        writeJsonAtomic(usageFile, usageState);
      } catch (_) {}
    }
  }

  async function chat(opts = {}) {
    const {
      route = 'chat',
      providerId,
      messages,
      stream = false,
      onDelta,
      json = false,
      temperature = 0.3,
      maxTokens,
      timeoutMs = 60000,
      signal,
      retries = 2,
    } = opts;
    const p = providerId ? providers().find((x) => x.id === providerId) : resolve(route);
    if (!p) throw new LlmError('还没有配置 AI 模型：到「设置 → AI 模型」里添加一个', { code: 'NO_PROVIDER' });
    if (!p.model) throw new LlmError(`「${p.name}」还没填模型名`, { code: 'NO_MODEL' });
    const url = endpointOf(p.baseUrl);
    const apiKey = keyOf(p);
    if (p.needsKey && !apiKey) throw new LlmError(`「${p.name}」还没填 API Key`, { code: 'NO_KEY' });
    if (!Array.isArray(messages) || !messages.length) throw new LlmError('messages 不能为空', { code: 'BAD_INPUT' });

    let useJson = !!json;
    let attempt = 0;
    for (;;) {
      if (signal && signal.aborted) throw new LlmError('已取消', { code: 'ABORTED' });
      const ac = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        ac.abort();
      }, timeoutMs);
      const onAbort = () => ac.abort();
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      let text = '';
      let emitted = false;
      try {
        const body = { model: p.model, messages, temperature, stream: !!stream };
        if (maxTokens) body.max_tokens = maxTokens;
        if (useJson) body.response_format = { type: 'json_object' };
        // DeepSeek 流式默认不带用量；要它在最后一个 chunk 里给 usage（别家不一定认这个参数，只对 DeepSeek 加）
        if (stream && p.preset === 'deepseek') body.stream_options = { include_usage: true };
        const headers = { 'Content-Type': 'application/json' };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        const r = await doFetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ac.signal });
        if (!r.ok) {
          const errText = await r.text().catch(() => '');
          if (useJson && r.status === 400 && /response_format|json/i.test(errText)) {
            useJson = false; // 这家不支持 JSON 模式：去掉重来，不算一次重试
            continue;
          }
          const retryable = r.status === 429 || r.status >= 500;
          if (retryable && attempt < retries) {
            attempt++;
            await wait(500 * 2 ** (attempt - 1));
            continue;
          }
          throw new LlmError(httpMessage(r.status, errText), { status: r.status, body: errText.slice(0, 500) });
        }
        let usage = null;
        if (!stream) {
          const j = await r.json();
          text = (j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
          usage = j && j.usage;
        } else {
          let done = false;
          const parser = createSSEParser((data) => {
            if (done) return;
            if (data === '[DONE]') {
              done = true;
              return;
            }
            let obj;
            try {
              obj = JSON.parse(data);
            } catch (_) {
              return;
            }
            const delta = obj && obj.choices && obj.choices[0] && obj.choices[0].delta && obj.choices[0].delta.content;
            if (delta) {
              text += delta;
              emitted = true;
              if (onDelta) onDelta(delta, text);
            }
            if (obj && obj.usage) usage = obj.usage;
          });
          const decoder = new TextDecoder();
          if (r.body && typeof r.body.getReader === 'function') {
            const reader = r.body.getReader();
            for (;;) {
              const { value, done: end } = await reader.read();
              if (end) break;
              parser.push(decoder.decode(value, { stream: true }));
              if (done) break;
            }
          } else {
            parser.push(await r.text());
          }
          parser.end();
        }
        const estimated = !usage;
        const u = usage
          ? { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 }
          : {
              prompt: estimateTokens(messages.map((m) => m.content).join('\n')),
              completion: estimateTokens(text),
            };
        recordUsage(p, u, estimated);
        return { text, usage: u, estimated, provider: p.id, model: p.model };
      } catch (e) {
        if (e instanceof LlmError) throw e;
        if (signal && signal.aborted) throw new LlmError('已取消', { code: 'ABORTED' });
        const err = timedOut
          ? new LlmError(`「${p.name}」响应超时（${Math.round(timeoutMs / 1000)} 秒）`, { code: 'TIMEOUT' })
          : new LlmError(`连不上「${p.name}」：${(e && e.message) || e}`, { code: 'NETWORK' });
        if (!emitted && attempt < retries) {
          attempt++;
          await wait(500 * 2 ** (attempt - 1));
          continue;
        }
        throw err;
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      }
    }
  }

  async function test(providerId) {
    const t0 = Date.now();
    const r = await chat({
      providerId,
      messages: [{ role: 'user', content: 'Reply with exactly one word: OK' }],
      temperature: 0,
      maxTokens: 10,
      timeoutMs: 20000,
      retries: 0,
    });
    return { ok: true, text: r.text.trim().slice(0, 80), ms: Date.now() - t0, model: r.model };
  }

  function usage({ days = 30 } = {}) {
    const today = localDay(now());
    const keys = Object.keys(usageState.days).sort().slice(-days);
    const sum = (list) =>
      list.reduce(
        (a, d) => {
          for (const u of Object.values(usageState.days[d] || {})) {
            a.requests += u.requests;
            a.prompt += u.prompt;
            a.completion += u.completion;
          }
          return a;
        },
        { requests: 0, prompt: 0, completion: 0 },
      );
    return {
      today: sum(usageState.days[today] ? [today] : []),
      range: sum(keys),
      days: keys.length,
      byDay: usageState.days,
    };
  }

  return { chat, test, ready, resolve, providers, usage };
}

function httpMessage(status, body) {
  let msg = String(body || '');
  try {
    // OpenAI / DeepSeek 的错误体：{ error: { message, type } }
    const j = JSON.parse(msg);
    if (j && j.error && typeof j.error.message === 'string') msg = j.error.message;
  } catch (_) {}
  const short = msg.replace(/\s+/g, ' ').slice(0, 160);
  if (status === 402) return `账户余额不足（HTTP 402）：到服务商控制台充值后再试${short ? '：' + short : ''}`;
  if (status === 401 || status === 403) return `API Key 无效或没有权限（HTTP ${status}）`;
  if (status === 404) return `接口地址或模型名不对（HTTP 404）${short ? '：' + short : ''}`;
  if (status === 429) return '请求太频繁或额度用完了（HTTP 429）';
  return `AI 接口出错（HTTP ${status}）${short ? '：' + short : ''}`;
}

module.exports = {
  PRESETS,
  PRIMARY_PRESET,
  defaultProvider,
  ROUTES,
  LlmError,
  createLlm,
  createSSEParser,
  extractJson,
  estimateTokens,
  endpointOf,
  normalizeProvider,
  newProviderId,
  migrateLegacy,
  presetOf,
};
