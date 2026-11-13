import { test } from 'node:test';
import assert from 'node:assert/strict';
import { require } from './_helpers.mjs';

const {
  createGenerator,
  buildMessages,
  normalizeParams,
  validate,
  parseReply,
  repairJson,
  checkLevel,
} = require('../../electron/lib/generate.js');
const { parseDialogue } = require('../../electron/lib/dialogue.js');

const A2_TEXT = {
  title: 'A Day at the Market',
  paragraphs: [
    'On Saturday morning I go to the market with my mother. We buy fruit, bread and some fresh fish.',
    'The market is busy and noisy, but I like it. After that we have tea in a small cafe near the station.',
  ],
  keywords: ['market', 'fresh fish', 'busy'],
};
const fakeLlm = (reply, seen = []) => ({
  chat: async (req) => {
    seen.push(req);
    return { text: typeof reply === 'function' ? reply(req) : reply, model: 'fake-gen', provider: 'p1' };
  },
});

test('提示词：带等级示例词、词数、体裁，要求只输出 JSON；参数越界会被夹住', () => {
  const m = buildMessages({ topic: 'market', level: 'A2', words: 120, genre: 'dialogue' });
  assert.match(m[0].content, /CEFR level: A2/);
  assert.match(m[0].content, /about 120 words/);
  assert.match(m[0].content, /Name: what they say/);
  assert.match(m[0].content, /"paragraphs"/);
  assert.equal(m[1].content, 'Topic: market');
  assert.deepEqual(normalizeParams({ level: 'X9', words: 9999, genre: '?', topic: '' }), {
    level: 'B1',
    genre: 'narrative',
    words: 400,
    topic: 'daily life',
  });
});

test('解析容错：Markdown 代码块、前后多余文字、JSON 被截断', () => {
  const j = JSON.stringify(A2_TEXT);
  assert.equal(parseReply('```json\n' + j + '\n```').title, A2_TEXT.title);
  assert.equal(parseReply('Here you go:\n' + j + '\nEnjoy!').paragraphs.length, 2);
  const cut = j.slice(0, j.indexOf('The market') + 20);
  const r = parseReply(cut);
  assert.equal(r.title, A2_TEXT.title);
  assert.equal(r.paragraphs.length, 2);
  assert.ok(r.paragraphs[1].startsWith('The market'));
  assert.throws(() => parseReply('sorry, I cannot do that'));
  assert.deepEqual(repairJson('{"a": [1, 2,'), { a: [1, 2] });
});

test('清洗：paragraphs 是字符串也行；去掉 Markdown 标记；没有正文报错', () => {
  const v = validate({ title: '"Hi"', paragraphs: '# Hello there friend.\n\n- **Second** line here.' });
  assert.deepEqual(v.paragraphs, ['Hello there friend.', 'Second line here.']);
  assert.equal(v.title, 'Hi');
  assert.throws(() => validate({ title: 'x', paragraphs: [] }), /没有返回正文/);
  const d = validate(
    {
      title: 'Cafe',
      paragraphs: [
        'Anna: Hi, a coffee please.',
        'Tom: Sure, small or large?',
        'Anna: Small, please.',
        'Tom: That is two pounds.',
      ],
    },
    { genre: 'dialogue' },
  );
  assert.ok(parseDialogue(d.text), '对话体导入后能识别说话人');
});

test('生成：调用 generate 路由，结果经过 leveler 复核（偏差超过一级算不合格）', async () => {
  const seen = [];
  const g = createGenerator({ llm: fakeLlm(JSON.stringify(A2_TEXT), seen) });
  const r = await g.generate({ topic: 'market', level: 'A2', words: 80 });
  assert.equal(seen[0].route, 'generate');
  assert.equal(seen[0].json, true);
  assert.equal(r.title, A2_TEXT.title);
  assert.equal(r.model, 'fake-gen');
  assert.ok(r.words > 30);
  assert.equal(r.check.ok, true);
  const far = await createGenerator({ llm: fakeLlm(JSON.stringify(A2_TEXT)) }).generate({ level: 'C2' });
  assert.equal(far.check.ok, false);
  assert.ok(far.check.diff <= -2);
  assert.equal(checkLevel(A2_TEXT.paragraphs.join(' '), 'B1').ok, true);
});
