import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(new URL(dir, root), { withFileTypes: true })) {
    const p = path.posix.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(jsx?|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

// preload 暴露给渲染层的方法名
function exposed() {
  const pre = read('electron/preload.js');
  const body = pre.slice(pre.indexOf("exposeInMainWorld('api'"));
  return new Set([...body.matchAll(/^ {2}([a-zA-Z]\w*)\s*[:(,]/gm)].map((m) => m[1]));
}

// 渲染层用到的方法名：window.api.x、api.x（const api = window.api）、getPlatform().x
function used() {
  const names = new Map();
  for (const f of walk('src')) {
    const s = read(f)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    for (const m of s.matchAll(/(?<![\w./])(?:window\.api|api|getPlatform\(\))\s*\??\.\s*([a-zA-Z]\w*)/g)) {
      if (!names.has(m[1])) names.set(m[1], f);
    }
  }
  return names;
}

test('3.1 / 3.2 平台适配层：渲染层调用的每个平台方法 preload 里都有（拼错的方法名会在这里被抓到）', () => {
  const exp = exposed();
  assert.ok(exp.size > 100);
  const u = used();
  assert.ok(u.size > 100, '扫到的方法太少，正则可能坏了');
  // 只在网页版里调用的方法（调用处都先判断 platformName() === 'web'），由 web.js 实现，preload 里没有
  const WEB_ONLY = new Set(['webRecSave', 'webRecGet', 'webStorageInfo', 'webCleanup', 'packPreview']);
  const miss = [...u].filter(([n]) => !exp.has(n) && !WEB_ONLY.has(n)).map(([n, f]) => `${f}: ${n}`);
  assert.deepEqual(miss, []);
  const webSrc = read('src/platform/web.js');
  for (const n of WEB_ONLY) assert.ok(new RegExp(`\\b${n}:`).test(webSrc), `web.js 里没有 ${n}`);
});

test('3.1 / 3.2 平台适配层：src 里除了 src/platform 不再直接读 window.api', () => {
  const bad = walk('src')
    .filter((f) => !f.startsWith('src/platform/'))
    .filter((f) => /window\.api\b/.test(read(f)));
  assert.deepEqual(bad, []);
});

test('3.2 网页版占位实现：实现了的方法能用，没实现的统一报「暂不支持」，订阅返回取消函数', async () => {
  const { createWebPlatform, UNSUPPORTED } = await import('../../src/platform/web.js');
  const p = createWebPlatform({ storage: null });
  assert.equal(p.platform, 'web');
  assert.deepEqual(await p.getSettings(), {});
  await p.setSettings({ uiLang: 'en' });
  assert.equal((await p.getSettings()).uiLang, 'en');
  assert.deepEqual(await p.getDocs(), []);
  const off = p.onProgress(() => {});
  assert.equal(typeof off, 'function');
  off();
  await assert.rejects(() => p.importFile('x'), new RegExp(UNSUPPORTED));
  assert.equal(p.then, undefined); // 不能被当成 Promise
  // 渲染层用到的每个方法，网页版都至少有占位（调用不会因为 undefined 直接崩）
  for (const [n] of used())
    assert.equal(typeof p[n] === 'function' || typeof p[n] === 'string' || typeof p[n] === 'boolean', true, n);
});
