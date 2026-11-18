/**
 * 翻译：多通道适配（MyMemory 免费 / Google 免费端点 / 任意 OpenAI 兼容大模型）
 * 支持自动降级，结果带内存缓存。
 */
const crypto = require('crypto');
const { extractJson } = require('./llm');

const cache = new Map();

function key(text, provider, lang = 'en') {
  return crypto.createHash('sha1').update(provider + '|' + lang + '|' + text).digest('hex');
}

// 审查 2026-11-17：按素材的学习语言告诉翻译通道源语言（之前日语也固定按 en 翻）
const SRC = { en: 'en', ja: 'ja' };
const srcOf = (lang) => SRC[lang] || 'en';
const LANG_NAME = { en: '英文', ja: '日文' };

async function fetchJson(url, { timeout = 8000, headers = {} } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

/** MyMemory：免费，国内可直连，质量中等 */
async function myMemoryOne(text, lang = 'en') {
  const chunks = text.length > 450 ? splitByLength(text, 450) : [text];
  const parts = [];
  for (const c of chunks) {
    const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(c) + '&langpair=' + srcOf(lang) + '|zh-CN';
    const j = await fetchJson(url);
    const t = j?.responseData?.translatedText || '';
    if (/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(t)) throw new Error('MyMemory 今日额度已用完');
    parts.push(t);
  }
  return parts.join('');
}

/** Google 免费端点：质量好，但国内网络通常不可用 */
async function googleOne(text, lang = 'en') {
  const chunks = text.length > 400 ? splitByLength(text, 400) : [text];
  const parts = [];
  for (const c of chunks) {
    const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=' + srcOf(lang) + '&tl=zh-CN&dt=t&q='
      + encodeURIComponent(c);
    const j = await fetchJson(url);
    if (!Array.isArray(j?.[0])) throw new Error('Google 翻译返回异常');
    parts.push(j[0].map((x) => x[0]).join(''));
  }
  return parts.join('');
}

/** 大模型批量翻译：一次请求整篇，质量最好。chat(messages, opts) → Promise<string>（由 llm.js 提供） */
const LLM_SYSTEM =
  '你是英语教学翻译。把用户给出的每一行英文翻译成自然、口语化的简体中文，' +
  '保持逐行一一对应，不要合并、不要增删条目、不要解释。' +
  '特别注意习语、固定搭配和短语，要译出地道含义而不是逐词直译，' +
  '例如 piece of cake 应译为“小菜一碟”，不能译成“一块蛋糕”。' +
  '只输出 JSON：{"translations":["...","..."]}';

function llmSystem(lang = 'en') {
  if (srcOf(lang) === 'en') return LLM_SYSTEM;
  const name = LANG_NAME[srcOf(lang)];
  return (
    `你是${name}教学翻译。把用户给出的每一行${name}翻译成自然、口语化的简体中文，` +
    '保持逐行一一对应，不要合并、不要增删条目、不要解释。习语和固定说法要译出地道含义，不要逐词直译。' +
    '只输出 JSON：{"translations":["...","..."]}'
  );
}

async function llmBatch(texts, chat, lang = 'en') {
  const content = await chat(
    [
      { role: 'system', content: llmSystem(lang) },
      { role: 'user', content: JSON.stringify({ lines: texts }) },
    ],
    { json: true, temperature: 0.2 },
  );
  const parsed = extractJson(content);
  const arr = Array.isArray(parsed) ? parsed : parsed.translations || parsed.lines || parsed.result;
  if (!Array.isArray(arr)) throw new Error('大模型返回结构不对');
  return arr.map((x) => String(x || '').trim());
}

/** 把 llm.js 的客户端包成 llmBatch 需要的 chat 函数 */
function chatVia(llm, route = 'translate') {
  return (messages, o) => llm.chat({ route, messages, timeoutMs: 120000, ...o }).then((r) => r.text);
}

function splitByLength(text, max) {
  const words = text.split(/(\s+)/);
  const out = [];
  let cur = '';
  for (const w of words) {
    if ((cur + w).length > max && cur) { out.push(cur); cur = w.trim(); }
    else cur += w;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** 并发跑 fn；失败的条目是 null，第一条错误记在 errors[0]（审查：之前把异常吞成空值，外层备用通道永远不触发） */
async function pool(items, limit, fn) {
  const out = new Array(items.length).fill(null);
  const errors = [];
  let i = 0;
  const workers = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (i < items.length) {
      const idx = i++;
      try {
        out[idx] = await fn(items[idx], idx);
      } catch (e) {
        out[idx] = null;
        errors.push(e);
      }
    }
  });
  await Promise.all(workers);
  out.errors = errors;
  return out;
}

/**
 * 翻译一组句子
 * @param {{ onProgress?, llm?, lang?: string }} opts lang 是素材的学习语言（en / ja），决定源语言
 * @returns {Promise<{texts: (string|null)[], provider: string, failed: number, error?: string}>}
 */
async function translateTexts(texts, settings, { onProgress, llm, lang = 'en' } = {}) {
  if (!texts || !texts.length) return { texts: [], provider: 'none', failed: 0 };

  let provider = settings.translateProvider || 'auto';
  const llmReady = !!(llm && llm.ready('translate'));
  if (provider === 'auto') provider = llmReady ? 'llm' : 'mymemory';
  if (provider === 'llm' && !llmReady) provider = 'mymemory'; // 选了大模型但还没配好：先用免费通道

  const results = new Array(texts.length).fill(null);
  let pending = [];

  texts.forEach((t, i) => {
    const ck = key(t, provider, lang);
    if (cache.has(ck)) results[i] = cache.get(ck);
    else pending.push(i);
  });

  const norm = (x) =>
    String(x || '')
      .toLowerCase()
      .replace(/[^a-z\u3040-\u30ff\u4e00-\u9fa5]/g, '');
  const finish = (i, val, prov) => {
    // 有些免费通道在额度用尽时会原样返回原文，这里判为失败
    const clean = val && norm(val) !== norm(texts[i]) ? val : null;
    results[i] = clean;
    if (clean) cache.set(key(texts[i], prov, lang), clean);
  };
  const freeFn = (prov) => (prov === 'google' ? googleOne : myMemoryOne);

  let firstError = null;
  const used = new Set();
  const runFree = async (prov, idxs, report) => {
    let done = 0;
    const vals = await pool(
      idxs.map((i) => texts[i]),
      4,
      async (t) => {
        const v = await freeFn(prov)(t, lang);
        done++;
        if (report && onProgress) onProgress({ done, total: idxs.length });
        return v;
      },
    );
    if (vals.errors.length && !firstError) firstError = vals.errors[0];
    idxs.forEach((idx, k) => finish(idx, vals[k], prov));
    if (idxs.some((i) => results[i])) used.add(prov);
  };

  try {
    if (provider === 'llm') {
      const arr = await llmBatch(
        pending.map((i) => texts[i]),
        chatVia(llm),
        lang,
      );
      pending.forEach((idx, k) => finish(idx, arr[k] || null, 'llm'));
      if (pending.some((i) => results[i])) used.add('llm');
    } else {
      await runFree(provider, pending, true);
    }
  } catch (e) {
    firstError = firstError || e;
  }

  // 主通道失败的句子（整体失败或单句失败）按备用链依次再试：大模型 → MyMemory → Google。
  // Q87：主通道是大模型时，只有用户打开「允许使用公共翻译备用服务」才会把文字发给公共服务；
  // 主通道本来就是公共服务（MyMemory / Google）时，文字已经发给公共服务了，两家之间互为备用。
  const chain = fallbackChain(provider, settings);
  for (const alt of chain) {
    pending = pending.filter((i) => !results[i]);
    if (!pending.length) break;
    try {
      await runFree(alt, pending, false);
    } catch (e2) {
      firstError = firstError || e2;
    }
  }

  const failed = results.filter((r) => !r).length;
  const prov = used.has(provider) || !used.size ? provider : [...used].pop();
  const out = { texts: results, provider: prov, failed };
  if (failed && firstError) out.error = firstError.message || String(firstError);
  if (failed && provider === 'llm' && !chain.length) out.fallbackOff = true;
  return out;
}

/** 备用链：llm → [mymemory, google]（要用户允许）；mymemory → [google]；google → [mymemory] */
function fallbackChain(provider, settings = {}) {
  if (provider === 'llm') return settings.allowPublicTranslateFallback ? ['mymemory', 'google'] : [];
  return [provider === 'mymemory' ? 'google' : 'mymemory'];
}

module.exports = { fallbackChain, translateTexts, myMemoryOne, googleOne, llmBatch, chatVia };
