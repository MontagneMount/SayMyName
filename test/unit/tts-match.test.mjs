// 2026-11-30：预录配音（ttsStandIn）顶替默认音色时直接用，换音色就重新合成
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segVoiceMatches } from '../../src/lib/ttsMatch.js';

test('音色一致才算能用', () => {
  assert.equal(segVoiceMatches({ ttsVoice: 'en-GB-SoniaNeural' }, 'en-GB-SoniaNeural'), true);
  assert.equal(segVoiceMatches({ ttsVoice: 'en-GB-SoniaNeural' }, 'en-US-AriaNeural'), false);
  assert.equal(segVoiceMatches({}, 'en-GB-SoniaNeural'), false, '没有音色记录视为未知，要重新合成');
  assert.equal(segVoiceMatches(null, 'x'), false);
  assert.equal(segVoiceMatches({ ttsVoice: 'a' }, ''), false);
});

test('预录配音顶替默认音色：默认音色下直接播，换了音色不用它', () => {
  const seg = { ttsVoice: 'piper:en_US-ljspeech-high', ttsStandIn: 'en-GB-SoniaNeural' };
  assert.equal(segVoiceMatches(seg, 'en-GB-SoniaNeural'), true);
  assert.equal(segVoiceMatches(seg, 'en-US-AriaNeural'), false);
  assert.equal(segVoiceMatches(seg, 'piper:en_US-ljspeech-high'), true);
});
