import { test } from 'node:test';
import assert from 'node:assert/strict';
import { require } from './_helpers.mjs';

const { analyzePauses, averagePace, classify, tokenize } = require('../../electron/lib/pace.js');

const T = 'I usually wake up at half past six, and then I take a shower.';

test('语速：按开口到说完计算，去掉首尾静音；有参考时长时给参考语速', () => {
  const r = analyzePauses({
    silences: [
      { start: 0, end: 0.5 },
      { start: 5.5, end: 6 },
    ],
    duration: 6,
    target: T,
    referenceDuration: 4,
  });
  assert.equal(r.words.length, 14);
  assert.equal(r.speech, 5);
  assert.equal(r.wpm, Math.round((14 / 5) * 60));
  assert.equal(r.refWpm, Math.round((14 / 4) * 60));
  assert.equal(r.pauses.length, 0);
  assert.equal(analyzePauses({ silences: [], duration: 3, target: T }).refWpm, null);
  assert.equal(analyzePauses({ target: '', duration: 3 }), null);
});

test('停顿位置：按有声时间比例落到最近的词边界，逗号后的停顿是合理停顿', () => {
  // 每个词权重 = 字母数 + 1；"six," 之后累计权重 = 2+8+5+3+3+5+5+4 = 35，总权重 = 35+4+5+2+5+2+7 = 60
  // 有声 6 秒、无首尾静音：说到 35/60*6 = 3.5 秒时停 0.6 秒
  const r = analyzePauses({ silences: [{ start: 3.5, end: 4.1 }], duration: 6.6, target: T });
  assert.equal(r.pauses.length, 1);
  const p = r.pauses[0];
  assert.equal(p.before, 'six,');
  assert.equal(p.next, 'and');
  assert.equal(p.kind, 'ok');
  assert.equal(p.duration, 0.6);
  assert.equal(r.estimated, true);
  assert.equal(r.okCount, 1);
});

test('停顿位置：意群内部（冠词后）的停顿算不当停顿；太短的静音和首尾静音不算', () => {
  // "a" 之后累计权重 = 35+4+5+2+5+2 = 53 → 53/60*6 = 5.3 秒
  const r = analyzePauses({
    silences: [
      { start: 0, end: 0.3 },
      { start: 2, end: 2.15 },
      { start: 5.6, end: 6.2 },
      { start: 6.8, end: 7 },
    ],
    duration: 7,
    target: T,
  });
  // 开口在 0.3 秒，前面没有别的停顿：5.6 - 0.3 = 5.3 秒有声
  assert.equal(r.pauses.length, 1);
  assert.equal(r.pauses[0].before, 'a');
  assert.equal(r.pauses[0].next, 'shower.');
  assert.equal(r.pauses[0].kind, 'bad');
  assert.equal(r.badCount, 1);
});

test('停顿位置：有词级时间时直接用时间定位', () => {
  const words = 'I like green tea'.split(' ');
  const wordTimes = words.map((_, i) => ({ start: i * 0.5, end: i * 0.5 + 0.4 }));
  wordTimes[3] = { start: 2.2, end: 2.6 };
  const r = analyzePauses({
    silences: [{ start: 1.4, end: 2.2 }],
    duration: 2.7,
    target: 'I like green tea',
    wordTimes,
  });
  assert.equal(r.estimated, false);
  assert.equal(r.pauses[0].before, 'green');
  assert.equal(r.pauses[0].kind, 'bad');
});

test('意群边界启发式', () => {
  const [a, b] = tokenize('home, because');
  assert.equal(classify(a, b), 'ok');
  assert.equal(classify(...tokenize('book which')), 'ok');
  assert.equal(classify(...tokenize('walked to')), 'ok');
  assert.equal(classify(...tokenize('the book')), 'bad');
  assert.equal(classify(...tokenize('green tea')), 'bad');
});

test('素材平均语速：取历史里每次的 pace.wpm', () => {
  assert.equal(
    averagePace([{ result: { pace: { wpm: 120 } } }, { result: { pace: { wpm: 140 } } }, { result: {} }]),
    130,
  );
  assert.equal(averagePace([]), null);
});
