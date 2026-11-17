import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { normLang, langInfo, segmentWords, splitSentencesCjk } = require('../../electron/lib/lang.js');
const { splitSentences, buildSegments } = require('../../electron/lib/text.js');
const { normalizeTokens, scoreReading } = require('../../electron/lib/score.js');

test('3.6 语言参数：默认英语，不认识的语言也按英语', () => {
  assert.equal(normLang(), 'en');
  assert.equal(normLang('JA'), 'ja');
  assert.equal(normLang('xx'), 'en');
  assert.equal(langInfo('ja').spaced, false);
  assert.equal(langInfo().asrModel, 'Xenova/whisper-small.en');
});

test('3.6 英语行为不变：传不传 lang 结果一样', () => {
  const t = 'Mr. Smith went to Washington D.C. yesterday. It was sunny! Did he enjoy it? Yes, he did.';
  assert.deepEqual(splitSentences(t, { lang: 'en' }), splitSentences(t));
  assert.deepEqual(normalizeTokens("It's a cat.", 'en'), normalizeTokens("It's a cat."));
  const a = scoreReading({ target: 'I like it.', hypothesis: 'I like it', duration: 1.2 });
  const b = scoreReading({ target: 'I like it.', hypothesis: 'I like it', duration: 1.2, lang: 'en' });
  assert.deepEqual(a, b);
});

test('3.6 日语断句：句末标点断开，引号里的「？」不断，句末收尾括号跟前一句', () => {
  assert.deepEqual(splitSentencesCjk('私は学生です。毎朝コーヒーを飲みます！「本当？」と聞いた。\n次の行'), [
    '私は学生です。',
    '毎朝コーヒーを飲みます！',
    '「本当？」と聞いた。',
    '次の行',
  ]);
  assert.deepEqual(splitSentencesCjk('「行こう。」彼は言った。'), ['「行こう。」彼は言った。']);
  assert.deepEqual(splitSentencesCjk('えっ！？そうなの。'), ['えっ！？', 'そうなの。']);
  assert.deepEqual(splitSentencesCjk('   \n。。\n'), []);
  const segs = buildSegments('私は学生です。毎朝コーヒーを飲みます。', { lang: 'ja' });
  assert.equal(segs.length, 2);
  assert.equal(segs[1].id, 's2');
  assert.ok(segs[1].start >= segs[0].end);
  assert.ok(segs[1].end - segs[1].start > 1, '时间轴按切出来的词数估算，不是 1 个词');
});

test('3.6 日语分词和评分：Intl.Segmenter 切词，读对满分准确度、漏词扣分', () => {
  assert.deepEqual(segmentWords('毎朝コーヒーを飲みます。', 'ja').slice(0, 2), ['毎朝', 'コーヒー']);
  assert.ok(!segmentWords('毎朝、コーヒー。', 'ja').some((w) => /[、。]/.test(w)));
  const ok = scoreReading({
    target: '毎朝コーヒーを飲みます。',
    hypothesis: '毎朝コーヒーを飲みます',
    duration: 2,
    lang: 'ja',
  });
  assert.equal(ok.breakdown.accuracy, 100);
  const miss = scoreReading({
    target: '毎朝コーヒーを飲みます。',
    hypothesis: 'コーヒーを飲みます',
    duration: 2,
    lang: 'ja',
  });
  assert.ok(miss.breakdown.accuracy < 100);
  assert.ok(miss.stats.dels >= 1);
  // 英语规则会把日文全部删掉——这正是要按语言分开的原因
  assert.deepEqual(normalizeTokens('毎朝コーヒー'), []);
});
