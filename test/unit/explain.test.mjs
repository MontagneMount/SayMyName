import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';
import { parseMarkdown, parseInline } from '../../src/lib/markdown.js';
import { parseAiError } from '../../src/lib/ai.js';

const { createExplainer, buildMessages, cacheKey } = require('../../electron/lib/explain.js');
const aiIpc = require('../../electron/ipc/ai.js');

const MD =
  '### 句子结构\n主语 **I** + 谓语 *have lived*\n### 重点词汇和短语\n- **live** v. 居住\n- `for ten years` 十年了\n### 仿写例句\n1. She has worked here for two years. —— 她在这里工作两年了。\n2. We have known him since 2010. —— 我们从 2010 年就认识他。';

/** 假 LLM：把回复切成几段依次 onDelta，记录调用次数 */
function fakeLlm({ text = MD, model = 'm1', id = 'p1', fail } = {}) {
  const calls = [];
  return {
    calls,
    model,
    resolve: () => ({ id, model, name: 'Fake' }),
    ready: () => true,
    async chat(opts) {
      calls.push(opts);
      if (fail) throw Object.assign(new Error(fail.message), { code: fail.code });
      const parts = text.match(/[\s\S]{1,17}/g);
      for (const p of parts) {
        if (opts.signal && opts.signal.aborted) throw Object.assign(new Error('已取消'), { code: 'ABORTED' });
        opts.onDelta && opts.onDelta(p);
        await new Promise((r) => setImmediate(r));
      }
      return { text, provider: id, model };
    },
  };
}

test('AI 讲解：提示词带前后句和标题，要求五个小标题', () => {
  const m = buildMessages({
    text: 'I have lived here for ten years.',
    prev: 'Hello.',
    next: 'I love it.',
    title: 'My Town',
  });
  assert.equal(m[0].role, 'system');
  for (const h of ['句子结构', '重点词汇和短语', '语法点', '文化背景', '仿写例句']) assert.ok(m[0].content.includes(h));
  assert.match(m[1].content, /上一句：Hello\./);
  assert.match(m[1].content, /下一句：I love it\./);
  assert.match(m[1].content, /素材标题：My Town/);
  assert.ok(m[1].content.endsWith('I have lived here for ten years.'));
  const bare = buildMessages({ text: 'Hi.' });
  assert.ok(!/上一句/.test(bare[1].content));
});

test('AI 讲解：流式片段拼起来等于最终结果；第二次读缓存不再调模型', async (t) => {
  const dir = tmpDir(t);
  const llm = fakeLlm();
  const ex = createExplainer({ llm, cacheDir: path.join(dir, 'ai-cache') });
  let got = '';
  const r1 = await ex.explain({ text: '  I have lived   here for ten years. ', onDelta: (d) => (got += d) });
  assert.equal(r1.cached, false);
  assert.equal(got, MD);
  assert.equal(r1.text, MD);
  assert.equal(llm.calls.length, 1);
  assert.equal(llm.calls[0].route, 'explain');
  assert.equal(llm.calls[0].stream, true);
  assert.equal(fs.readdirSync(path.join(dir, 'ai-cache')).length, 1);

  let got2 = '';
  const r2 = await ex.explain({ text: 'I have lived here for ten years.', onDelta: (d) => (got2 += d) });
  assert.equal(r2.cached, true);
  assert.equal(got2, MD);
  assert.equal(llm.calls.length, 1, '空白不同也算同一句，命中缓存');

  const r3 = await ex.explain({ text: 'I have lived here for ten years.', refresh: true });
  assert.equal(r3.cached, false);
  assert.equal(llm.calls.length, 2, 'refresh 跳过缓存');
});

test('AI 讲解：换了模型不命中旧缓存；hash 包含模型和提示词版本', async (t) => {
  const dir = tmpDir(t);
  assert.notEqual(cacheKey('p1:m1', 'Hi.'), cacheKey('p1:m2', 'Hi.'));
  assert.equal(cacheKey('p1:m1', 'Hi.'), cacheKey('p1:m1', ' Hi. '));
  const a = fakeLlm({ model: 'm1' });
  await createExplainer({ llm: a, cacheDir: dir }).explain({ text: 'Hi there.' });
  const b = fakeLlm({ model: 'm2' });
  const r = await createExplainer({ llm: b, cacheDir: dir }).explain({ text: 'Hi there.' });
  assert.equal(r.cached, false);
  assert.equal(b.calls.length, 1);
});

test('AI 讲解：取消或出错不写缓存，错误原样抛出', async (t) => {
  const dir = tmpDir(t);
  const ac = new AbortController();
  const llm = fakeLlm();
  const ex = createExplainer({ llm, cacheDir: dir });
  const p = ex.explain({ text: 'Stop me.', signal: ac.signal, onDelta: () => ac.abort() });
  await assert.rejects(p, (e) => e.code === 'ABORTED');
  assert.equal(fs.existsSync(dir) ? fs.readdirSync(dir).length : 0, 0);
  const bad = createExplainer({ llm: fakeLlm({ fail: { code: 'NO_KEY', message: '还没填 API Key' } }), cacheDir: dir });
  await assert.rejects(bad.explain({ text: 'x y z.' }), (e) => e.code === 'NO_KEY');
  await assert.rejects(ex.explain({ text: '   ' }), /没有要讲解的句子/);
});

test('AI 讲解 IPC：片段通过 ai-delta 推给发起窗口，错误带 code；ai:cancel 能中断', async (t) => {
  const dir = tmpDir(t);
  const handlers = {};
  const ipcMain = { handle: (ch, fn) => (handlers[ch] = fn) };
  const llm = fakeLlm();
  const events = [];
  aiIpc.register(ipcMain, { getLlm: () => llm, getDirs: () => ({ aiCache: dir }), onEvent: (e) => events.push(e) });
  const sent = [];
  const sender = { isDestroyed: () => false, send: (ch, d) => sent.push([ch, d]) };
  assert.deepEqual(await handlers['ai:ready']({}, 'explain'), { ready: true, provider: 'Fake' });
  const r = await handlers['ai:explain']({ sender }, { reqId: 'r1', text: 'Hello world.' });
  assert.equal(r.text, MD);
  assert.ok(sent.length > 1 && sent.every(([ch, d]) => ch === 'ai-delta' && d.reqId === 'r1'));
  assert.equal(sent.map(([, d]) => d.delta).join(''), MD);
  assert.deepEqual(events, [{ type: 'ai.explain', cached: false }]);

  const p = handlers['ai:explain']({ sender }, { reqId: 'r2', text: 'Another sentence here.' });
  await new Promise((r) => setImmediate(r));
  assert.equal(await handlers['ai:cancel']({}, 'r2'), true);
  await assert.rejects(p, (e) => /^ABORTED\|/.test(e.message));
  assert.equal(await handlers['ai:cancel']({}, 'nope'), false);
});

test('极简 Markdown：标题 / 列表 / 行内样式；HTML 只当文字', () => {
  const b = parseMarkdown(MD);
  assert.deepEqual(
    b.map((x) => x.type),
    ['h', 'p', 'h', 'ul', 'h', 'ol'],
  );
  assert.equal(b[0].level, 3);
  assert.deepEqual(b[1].inline, [
    { t: 'text', v: '主语 ' },
    { t: 'b', v: 'I' },
    { t: 'text', v: ' + 谓语 ' },
    { t: 'i', v: 'have lived' },
  ]);
  assert.equal(b[3].items.length, 2);
  assert.deepEqual(b[3].items[1][0], { t: 'code', v: 'for ten years' });
  assert.equal(b[5].start, 1);
  assert.equal(b[5].items.length, 2);
  const x = parseMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
  assert.deepEqual(x, [
    { type: 'p', inline: [{ t: 'text', v: '<script>alert(1)</script>' }] },
    { type: 'p', inline: [{ t: 'text', v: '<img src=x onerror=alert(1)>' }] },
  ]);
});

test('极简 Markdown：流式中途未闭合的 ** 当普通文字；代码块、引用、分隔线、续行', () => {
  assert.deepEqual(parseInline('a **bo'), [{ t: 'text', v: 'a **bo' }]);
  assert.deepEqual(parseInline('2 * 3 * 4'), [{ t: 'text', v: '2 * 3 * 4' }]);
  const b = parseMarkdown('```\ncode **x**\n```\n> quote\n---\n- item\n  more\nend');
  assert.deepEqual(b[0], { type: 'code', text: 'code **x**' });
  assert.equal(b[1].type, 'quote');
  assert.equal(b[2].type, 'hr');
  assert.equal(b[3].items[0].map((p) => p.v).join(''), 'item more');
  assert.equal(b[4].type, 'p');
  assert.deepEqual(parseMarkdown(''), []);
});

test('AI 错误解析：从 IPC 错误里取出 code 和中文提示', () => {
  assert.deepEqual(
    parseAiError(new Error("Error invoking remote method 'ai:explain': Error: NO_KEY|「DeepSeek」还没填 API Key")),
    { code: 'NO_KEY', message: '「DeepSeek」还没填 API Key' },
  );
  assert.deepEqual(parseAiError(new Error("Error invoking remote method 'ai:explain': Error: boom")), {
    code: 'ERROR',
    message: 'boom',
  });
});
