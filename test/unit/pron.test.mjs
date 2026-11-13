import { test } from 'node:test';
import assert from 'node:assert/strict';
import { require } from './_helpers.mjs';

const g2p = require('../../electron/lib/pron/g2p.js');
const { buildUnits, align, logSoftmax, scorePronunciation } = require('../../electron/lib/pron/gop.js');

// 模型词表的一个子集（id 不必连续）
const VOCAB = {
  '<pad>': 0,
  '<s>': 1,
  '</s>': 2,
  '<unk>': 3,
  n: 4,
  s: 5,
  t: 6,
  ə: 7,
  k: 11,
  ɪ: 17,
  ð: 22,
  ɹ: 27,
  æ: 36,
  ɑː: 41,
  ŋ: 42,
  θ: 52,
  ɑːɹ: 68,
  f: 23,
};
const V = 70;

/** 按「每帧最可能的记号」造 logits：目标记号 8 分，其余 0 分 */
function makeLogits(frames) {
  const T = frames.length;
  const out = new Float32Array(T * V);
  frames.forEach((tok, t) => {
    const id = tok === '_' ? 0 : VOCAB[tok];
    out[t * V + id] = 8;
  });
  return { logits: out, T };
}
const seq = (...parts) => parts.flatMap((p) => (Array.isArray(p) ? p : [p]));
const rep = (tok, n) => Array(n).fill(tok);

test('g2p：查词、变形、IPA 和重音位置', () => {
  assert.deepEqual(g2p.phonesOf('Think!'), ['TH', 'IH1', 'NG', 'K']);
  assert.equal(g2p.toIpa(g2p.phonesOf('think')), 'θɪŋk');
  assert.equal(g2p.toIpa(g2p.phonesOf('computer')), 'kəmˈpjutɚ');
  assert.equal(g2p.toIpa(g2p.phonesOf('beautiful')), 'ˈbjutəfəl');
  assert.equal(g2p.toIpa(g2p.phonesOf('the')), 'ðə');
  assert.equal(g2p.phonesOf('qwzxv'), null);
  assert.ok(g2p.phonesOf("John's"), '所有格');
  const words = g2p.sentencePhones('Can I have a large iced latte, please?');
  assert.equal(words.length, 8);
  assert.equal(words[7].word, 'please?');
  assert.equal(words[7].ipa, 'pliz');
});

test('buildUnits：元音+R 合并、非重读可跳过、未知词变通配', () => {
  const units = buildUnits(
    [
      { word: 'car', phones: ['K', 'AA1', 'R'] },
      { word: 'the', phones: ['DH', 'AH0'] },
      { word: 'xyz', phones: null },
    ],
    VOCAB,
  );
  assert.deepEqual(
    units.map((u) => u.label),
    ['K', 'AA+R', 'DH', 'AH0', '*'],
  );
  assert.ok(units[1].ids.includes(VOCAB['ɑːɹ']));
  assert.equal(units[1].members.length, 2);
  assert.equal(units[3].optional, true);
  assert.equal(units[4].wildcard, true);
  assert.ok(!units[4].ids.includes(0), '通配不含空白');
});

test('align：读对时每个音素都能对上自己的帧', () => {
  const frames = seq(rep('_', 3), rep('θ', 2), '_', rep('ɪ', 2), '_', rep('ŋ', 2), rep('k', 2), rep('_', 3));
  const { logits, T } = makeLogits(frames);
  const units = buildUnits([{ word: 'think', phones: g2p.phonesOf('think') }], VOCAB);
  const segs = align(logSoftmax(logits, T, V), T, V, units);
  assert.deepEqual(segs, [
    { start: 3, end: 4 },
    { start: 6, end: 7 },
    { start: 9, end: 10 },
    { start: 11, end: 12 },
  ]);
});

test('scorePronunciation：读对高分；/θ/ 读成 /s/ 被标出并说出听到了什么', () => {
  const words = [{ word: 'think', phones: g2p.phonesOf('think') }];
  const good = makeLogits(seq(rep('_', 3), rep('θ', 2), '_', rep('ɪ', 2), rep('ŋ', 2), rep('k', 2), rep('_', 3)));
  const r1 = scorePronunciation(good.logits, good.T, V, words, VOCAB);
  assert.equal(r1.ok, true);
  assert.ok(r1.score >= 90, `读对应高分：${r1.score}`);
  assert.ok(r1.words[0].phones.every((p) => p.level === 'good'));
  assert.equal(r1.words[0].phones[0].start, 0.06);

  const bad = makeLogits(seq(rep('_', 3), rep('s', 2), '_', rep('ɪ', 2), rep('ŋ', 2), rep('k', 2), rep('_', 3)));
  const r2 = scorePronunciation(bad.logits, bad.T, V, words, VOCAB);
  const th = r2.words[0].phones[0];
  assert.equal(th.phone, 'TH');
  assert.equal(th.level, 'bad');
  assert.equal(th.heard, 's');
  assert.ok(
    r2.words[0].phones.slice(1).every((p) => p.level === 'good'),
    '其余音素不受影响',
  );
  assert.ok(r2.score < r1.score);
});

test('scorePronunciation：吞掉非重读 ə 不扣分；未知词不评分', () => {
  const words = [
    { word: 'the', phones: ['DH', 'AH0'] },
    { word: 'blorp', phones: null },
    { word: 'cat', phones: ['K', 'AE1', 'T'] },
  ];
  // ð 之后直接是未知词（随便几个音），再是 cat
  const f = makeLogits(
    seq('_', rep('ð', 2), '_', rep('f', 2), rep('n', 2), '_', rep('k', 2), rep('æ', 2), rep('t', 2), '_'),
  );
  const r = scorePronunciation(f.logits, f.T, V, words, VOCAB);
  assert.equal(r.ok, true);
  assert.equal(r.words[0].phones[1].level, 'skip');
  assert.equal(r.words[0].phones[1].score, null);
  assert.equal(r.words[1].known, false);
  assert.equal(r.words[1].score, null);
  assert.ok(r.words[2].phones.every((p) => p.level === 'good'));
  assert.ok(r.score >= 90);
});

test('scorePronunciation：合并记号 ɑːɹ 同时算 AA 和 R 读对', () => {
  const words = [{ word: 'car', phones: ['K', 'AA1', 'R'] }];
  const f = makeLogits(seq('_', rep('k', 2), rep('ɑːɹ', 3), '_'));
  const r = scorePronunciation(f.logits, f.T, V, words, VOCAB);
  assert.deepEqual(
    r.words[0].phones.map((p) => p.level),
    ['good', 'good', 'good'],
  );
});

test('scorePronunciation：帧太少对不上时 ok=false 不抛错', () => {
  const words = [{ word: 'think', phones: g2p.phonesOf('think') }];
  const f = makeLogits(['θ', 'ɪ']);
  const r = scorePronunciation(f.logits, f.T, V, words, VOCAB);
  assert.equal(r.ok, false);
  assert.equal(r.score, null);
});

const { annotate, phoneDiff } = require('../../electron/lib/pron/annotate.js');

test('phoneDiff：替换、漏读、多读', () => {
  assert.deepEqual(phoneDiff(['TH', 'IH1', 'NG', 'K'], ['S', 'IH1', 'NG', 'K']), [
    { type: 'sub', expected: 'TH', got: 'S' },
  ]);
  assert.deepEqual(phoneDiff(['K', 'AE1', 'T', 'S'], ['K', 'AE1', 'T']), [{ type: 'del', expected: 'S' }]);
  assert.deepEqual(phoneDiff(['K', 'AE1', 'T'], ['K', 'AE1', 'T', 'S']), [{ type: 'ins', got: 'S' }]);
  assert.deepEqual(phoneDiff(['K', 'AE1', 'T'], ['K', 'AE2', 'T']), [], '重音数字不算错');
});

test('annotate：补音标，读偏一个音时说明并给提示；差太多的词不硬比', () => {
  const r = annotate({
    words: [
      { type: 'ok', ref: 'I' },
      { type: 'sub', ref: 'think', hyp: 'sink' },
      { type: 'sub', ref: 'world', hyp: 'apple' },
      { type: 'del', ref: 'three' },
      { type: 'ins', hyp: 'um' },
    ],
    issues: { substitutions: [{ expected: 'think', heard: 'sink' }] },
  });
  assert.equal(r.words[0].ipa, 'aɪ');
  assert.equal(r.words[1].ipa, 'θɪŋk');
  assert.equal(r.words[1].hypIpa, 'sɪŋk');
  assert.equal(r.words[1].phoneIssues[0].text, '/θ/ 读成了 /s/');
  assert.equal(r.words[2].phoneIssues, undefined);
  assert.equal(r.words[3].ipa, 'θri');
  assert.equal(r.words[4].ipa, undefined);
  assert.equal(r.issues.substitutions[0].phones, '/θ/ 读成了 /s/');
  assert.equal(r.phoneTips.length, 1);
  assert.match(r.phoneTips[0], /^\/θ\/：舌尖/);
});

test('annotate：没有 words 或出错时原样返回', () => {
  assert.equal(annotate(null), null);
  const r = { score: 80 };
  assert.equal(annotate(r), r);
  const odd = annotate({ words: [{ type: 'ok', ref: 'qzxv' }] });
  assert.equal(odd.words[0].ipa, undefined);
  assert.deepEqual(odd.phoneTips, []);
});

const { scoreFromLogits, scoreRecording } = require('../../electron/lib/pron/scorer.js');

test('scorer：从模型输出到界面结构，带 IPA；空白 id 取自词表 <pad>', async () => {
  // 把空白放到 id 3，确认 scorer 用词表里的 <pad>
  const vocab = { ...VOCAB, '<pad>': 3, '<unk>': 0 };
  const frames = ['<pad>', 'θ', 'θ', '<pad>', 'ɪ', 'ŋ', 'k', '<pad>'];
  const T = frames.length;
  const logits = new Float32Array(T * V);
  frames.forEach((tok, t) => (logits[t * V + vocab[tok]] = 8));
  const r = scoreFromLogits({ logits, T, V, vocab }, 'Think!');
  assert.equal(r.ok, true);
  assert.equal(r.words[0].word, 'Think!');
  assert.deepEqual(
    r.words[0].phones.map((p) => p.ipa),
    ['θ', 'ɪ', 'ŋ', 'k'],
  );
  assert.ok(r.words[0].phones.every((p) => p.level === 'good'));
  assert.deepEqual(scoreFromLogits({ logits, T, V, vocab }, '...'), { ok: false, score: null, words: [] });
  const rr = await scoreRecording('x.wav', 'think', {
    phonemeLogits: async () => ({ logits, T, V, vocab, ms: 12, model: 'm' }),
  });
  assert.equal(rr.ms, 12);
  assert.equal(rr.model, 'm');
});

const { comparePair } = require('../../electron/lib/pron/scorer.js');

test('comparePair：同一段录音分别按目标词和对立词对齐，判断更像哪个', () => {
  const vocab = { ...VOCAB, e: 16, ɪ: 17, ɡ: 35, eɪ: 44, ə: 7, ɛ: 14, ʃ: 38, p: 18, iː: 30, ɪŋ: 60 };
  // 读的是 "Say sink again"（s ɛ ɪ s ɪ ŋ k ə ɡ ɛ n），目标 think、对立词 sink → other
  const frames = ['_', 's', 'eɪ', '_', 's', 's', 'ɪ', 'ŋ', 'k', '_', 'ə', 'ɡ', 'ɛ', 'n', '_'];
  const T = frames.length;
  const logits = new Float32Array(T * V);
  frames.forEach((tok, t) => (logits[t * V + (tok === '_' ? 0 : vocab[tok])] = 8));
  const out = { logits, T, V, vocab };
  const r = comparePair(out, { word: 'think', other: 'sink' });
  assert.equal(r.verdict, 'other', JSON.stringify(r));
  assert.ok(r.other > r.target);
  assert.equal(r.phones[0].ipa, 'θ');
  const r2 = comparePair(out, { word: 'sink', other: 'think' });
  assert.equal(r2.verdict, 'ok');
});
