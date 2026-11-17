import test from 'node:test';
import assert from 'node:assert/strict';
import { toWebVoice, voicesForLang, webVoiceKey } from '../../src/lib/webSpeech.js';

test('3.2 网页版音色：系统语音统一成音色列表的形状，并按素材语言过滤', () => {
  const sys = [
    { voiceURI: 'Microsoft Sonia - en-GB', name: 'Microsoft Sonia', lang: 'en-GB', localService: true },
    { voiceURI: 'Google 日本語', name: 'Google 日本語', lang: 'ja-JP', localService: false },
    { voiceURI: 'Microsoft Aria - en-US', name: 'Microsoft Aria', lang: 'en-US', localService: true },
  ].map(toWebVoice);
  assert.deepEqual(sys[0], {
    name: 'Microsoft Sonia - en-GB',
    label: 'Microsoft Sonia',
    gender: '',
    accent: 'en-GB',
    tag: '本机',
    lang: 'en-GB',
  });
  assert.deepEqual(
    voicesForLang(sys, 'en').map((v) => v.lang),
    ['en-GB', 'en-US'],
  );
  assert.deepEqual(
    voicesForLang(sys, 'ja').map((v) => v.label),
    ['Google 日本語'],
  );
  assert.deepEqual(voicesForLang(null), []);
  assert.equal(webVoiceKey(), 'webVoice_en');
  assert.equal(webVoiceKey('ja'), 'webVoice_ja');
});
