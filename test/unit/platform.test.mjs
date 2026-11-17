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
  const miss = [...u].filter(([n]) => !exp.has(n)).map(([n, f]) => `${f}: ${n}`);
  assert.deepEqual(miss, []);
});
