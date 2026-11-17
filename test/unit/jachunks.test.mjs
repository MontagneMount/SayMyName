import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { scoreReading, chunkIds, normalizeTokens } = require('../../electron/lib/score.js');

const T = '「明日は晴れるかな？」と友達が言いました。';

test('日语细词按文节合并：平假名并到前一块', () => {
  const toks = normalizeTokens(T, 'ja');
  const ids = chunkIds(toks, 'ja');
  const chunks = [];
  toks.forEach((t, i) => (chunks[ids[i]] = (chunks[ids[i]] || '') + t));
  assert.deepEqual(chunks, ['明日は', '晴れるかなと', '友達が', '言いました']);
});

test('漏读建议按连续的段说，不再出现「言、いま、した」', () => {
  const r = scoreReading({ target: T, hypothesis: '明日は晴れるかな', duration: 2, lang: 'ja' });
  assert.match(r.suggestions[0], /有 1 处没读出来：「と友達が言いました」/);
  assert.ok(!r.suggestions.join('').includes('言、いま'));
  assert.deepEqual(
    r.words.map((w) => [w.type, w.ref]),
    [
      ['match', '明日は'],
      ['match', '晴れるかな'],
      ['del', 'と'],
      ['del', '友達が'],
      ['del', '言いました'],
    ],
  );
  assert.deepEqual(r.issues.missing, ['と', '友達が', '言いました']);
});

test('日语替换按块显示，分数仍按细词算', () => {
  const r = scoreReading({
    target: '毎日少しずつ練習するのが大切です。',
    hypothesis: '毎日少し練習するのが大事です',
    duration: 3,
    lang: 'ja',
  });
  assert.ok(r.words.some((w) => w.type === 'sub' && w.ref === '大切' && w.hyp === '大事'));
  assert.ok(r.words.some((w) => w.type === 'match' && w.ref === '練習するのが'));
  assert.equal(r.stats.refWords, normalizeTokens('毎日少しずつ練習するのが大切です。', 'ja').length);
});

test('英语不受影响：逐词显示，建议文案不变', () => {
  const r = scoreReading({ target: 'I really like green tea.', hypothesis: 'I like tea', duration: 1.5 });
  assert.deepEqual(
    r.words.filter((w) => w.type === 'del').map((w) => w.ref),
    ['really', 'green'],
  );
  assert.match(r.suggestions[0], /有 2 个词没读出来：really、green/);
});
