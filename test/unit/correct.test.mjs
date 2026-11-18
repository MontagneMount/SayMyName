import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { require, tmpDir } from './_helpers.mjs';
import { wordDiff, tokenize, joinTokens, countChanges } from '../../src/lib/diff.js';

const { createCorrector, stripFillers, validate, buildMessages, cacheKey } = require('../../electron/lib/correct.js');
const correctIpc = require('../../electron/ipc/correct.js');

const REPLY = {
  corrected: 'Yesterday I went to the park with my friend and we really enjoyed it.',
  edits: [
    { from: 'go', to: 'went', type: 'grammar', reason_zh: '昨天发生的事用过去时' },
    { from: 'very enjoy', to: 'really enjoyed', type: 'chinglish', reason_zh: 'very 不能直接修饰动词' },
    { from: 'x', to: 'x', type: 'grammar', reason_zh: '没改，应被丢掉' },
    { from: 'a', to: 'b', type: 'weird' },
  ],
  alternatives: [{ text: 'We had a great time.', note_zh: '更口语' }, 'It was a blast.', { note_zh: '缺 text' }],
  overall_zh: '时态和副词用法要注意。',
};

function fakeLlm(reply = REPLY, { wrap = true } = {}) {
  const calls = [];
  return {
    calls,
    resolve: () => ({ id: 'p1', model: 'm1', name: 'Fake' }),
    ready: () => true,
    async chat(opts) {
      calls.push(opts);
      if (opts.signal && opts.signal.aborted) throw Object.assign(new Error('已取消'), { code: 'ABORTED' });
      const body = JSON.stringify(reply);
      return { text: wrap ? '好的，结果如下：\n```json\n' + body + '\n```' : body, provider: 'p1', model: 'm1' };
    },
  };
}

test('纠错：口语转写先去掉填充词和口吃式重复', () => {
  assert.equal(stripFillers('Um, I I think uh the the movie was, erm, great .'), 'I think the movie was, great.');
  assert.equal(stripFillers('Hmm... maybe'), 'maybe');
  assert.equal(stripFillers('I am an umbrella user'), 'I am an umbrella user', '不误伤 umbrella');
});

test('纠错：提示词区分口语和书面，要求 JSON', () => {
  const s = buildMessages('hi', 'spoken')[0].content;
  assert.match(s, /保留口语风格/);
  assert.match(s, /"corrected"/);
  assert.match(buildMessages('hi', 'written')[0].content, /标点、大小写和拼写/);
});

test('纠错：清洗模型返回（丢掉无效 edits / alternatives，未知类型归为 grammar）', () => {
  const r = validate(REPLY, 'Yesterday I go to the park with my friend and we very enjoy it.');
  assert.equal(r.edits.length, 3);
  assert.equal(r.edits[2].type, 'grammar');
  assert.equal(r.edits[0].reason, '昨天发生的事用过去时');
  assert.deepEqual(
    r.alternatives.map((a) => a.text),
    ['We had a great time.', 'It was a blast.'],
  );
  assert.equal(r.unchanged, false);
  const same = validate({ corrected: ' Fine  text. ', edits: [{ from: 'a', to: 'b' }] }, 'Fine text.');
  assert.equal(same.unchanged, true);
  assert.deepEqual(same.edits, [], '没改动时不显示 edits');
  const junk = validate(null, 'orig');
  assert.equal(junk.corrected, 'orig');
  assert.deepEqual(junk.alternatives, []);
});

test('纠错：调用 explain 路由的 JSON 模式；结果缓存，换模式不命中', async (t) => {
  const dir = tmpDir(t);
  const llm = fakeLlm();
  const c = createCorrector({ llm, cacheDir: dir });
  const text = 'Yesterday I go to the park with my friend and we very enjoy it.';
  const r1 = await c.correct({ text });
  assert.equal(r1.cached, false);
  assert.equal(r1.corrected, REPLY.corrected);
  assert.equal(llm.calls[0].route, 'explain');
  assert.equal(llm.calls[0].json, true);
  const r2 = await c.correct({ text: '  ' + text + ' ' });
  assert.equal(r2.cached, true);
  assert.equal(llm.calls.length, 1);
  await c.correct({ text, mode: 'spoken' });
  assert.equal(llm.calls.length, 2);
  await c.correct({ text, refresh: true });
  assert.equal(llm.calls.length, 3);
  assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith('correct-')).length, 2);
  assert.notEqual(cacheKey('p1:m1', 'written', 'a'), cacheKey('p1:m1', 'spoken', 'a'));
});

test('纠错：空文本、超长文本报错；IPC 错误带 code', async (t) => {
  const dir = tmpDir(t);
  const c = createCorrector({ llm: fakeLlm(), cacheDir: dir });
  await assert.rejects(c.correct({ text: ' um uh ', mode: 'spoken' }), /没有要纠错的内容/);
  await assert.rejects(c.correct({ text: 'a '.repeat(1200) }), /最多 2000/);
  const handlers = {};
  const events = [];
  const failing = {
    resolve: () => null,
    chat: async () => Promise.reject(Object.assign(new Error('还没有配置 AI 模型'), { code: 'NO_PROVIDER' })),
  };
  correctIpc.register(
    { handle: (ch, fn) => (handlers[ch] = fn) },
    { getLlm: () => failing, getDirs: () => ({ aiCache: dir }), onEvent: (e) => events.push(e) },
  );
  await assert.rejects(handlers['ai:correct']({}, { text: 'Hello.' }), /^Error: NO_PROVIDER\|还没有配置/);
});

test('词级 diff：替换、插入、删除，标点不加空格', () => {
  assert.deepEqual(tokenize("I don't know, sir."), ['I', "don't", 'know', ',', 'sir', '.']);
  assert.equal(joinTokens(['Hello', ',', 'world', '!']), 'Hello, world!');
  const d = wordDiff('Yesterday I go to the park.', 'Yesterday I went to the park.');
  assert.deepEqual(d, [
    { op: 'eq', v: 'Yesterday I' },
    { op: 'del', v: ' go' },
    { op: 'ins', v: ' went' },
    { op: 'eq', v: ' to the park.' },
  ]);
  assert.equal(countChanges(d), 1);
  const d2 = wordDiff('He said me that', 'He told me that');
  assert.equal(countChanges(d2), 1);
  const d3 = wordDiff('I like apple', 'I like apples very much.');
  assert.equal(
    d3
      .filter((p) => p.op !== 'del')
      .map((p) => p.v)
      .join(''),
    'I like apples very much.',
  );
  assert.equal(
    d3
      .filter((p) => p.op !== 'ins')
      .map((p) => p.v)
      .join(''),
    'I like apple',
  );
  assert.deepEqual(wordDiff('Same.', 'Same.'), [{ op: 'eq', v: 'Same.' }]);
  assert.deepEqual(wordDiff('', ''), []);
});
