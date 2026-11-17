import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { analyzePauses, tokenizeJa, classifyJa } = require('../../electron/lib/pace.js');

const T = '「明日は晴れるかな？」と友達が言いました。';

test('日语停顿分析按文节切，标点跟着前一块、开括号跟着后一块', () => {
  assert.deepEqual(
    tokenizeJa(T).map((t) => t.raw),
    ['「明日は', '晴れるかな？」と', '友達が', '言いました。'],
  );
  assert.deepEqual(
    tokenizeJa('今日は晴れです。「本当？」と聞いた。').map((t) => t.raw),
    ['今日は', '晴れです。', '「本当？」と', '聞いた。'],
  );
});

test('日语停顿：标点或助词后合理，其余算不太自然', () => {
  const [a, b, c, d] = tokenizeJa('毎日少しずつ練習するのが大切です。');
  assert.equal(classifyJa(c, d), 'ok'); // 練習するのが | 大切です（が）
  assert.equal(classifyJa(a, b), 'bad'); // 毎日 | 少しずつ
});

test('日语语速按字/分；英语不变（词/分、没有 unit）', () => {
  const r = analyzePauses({
    silences: [{ start: 1.0, end: 1.5 }],
    duration: 3.2,
    target: T,
    referenceDuration: 3,
    lang: 'ja',
  });
  assert.equal(r.unit, 'cpm');
  const chars = tokenizeJa(T).reduce((n, t) => n + t.word.length, 0);
  assert.equal(r.refWpm, Math.round((chars / 3) * 60));
  assert.equal(r.words.length, 4);
  assert.equal(r.pauses.length, 1);
  const en = analyzePauses({ silences: [], duration: 2, target: 'I like green tea.', referenceDuration: 2 });
  assert.equal('unit' in en, false);
  assert.equal(en.refWpm, 120);
});
