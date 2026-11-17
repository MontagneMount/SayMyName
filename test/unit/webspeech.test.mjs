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

test('3.2 网页版音色（Q80）：名字缩短、按口音分组、常见口音每组最多 6 个，当前选中的一定在', async () => {
  const { shortVoiceName, groupWebVoices } = await import('../../src/lib/webSpeech.js');
  assert.equal(
    shortVoiceName('Microsoft Ava Multilingual Online (Natural) - English (United States)'),
    'Ava Multilingual',
  );
  assert.equal(shortVoiceName('Microsoft Sonia - English (United Kingdom)'), 'Sonia');
  assert.equal(shortVoiceName('Google UK English Female'), 'UK English Female');
  const mk = (n, lang, local = false) =>
    toWebVoice({ voiceURI: n, name: `Microsoft ${n} Online (Natural) - English`, lang, localService: local });
  const us = Array.from({ length: 9 }, (_, i) => mk('US' + i, 'en-US'));
  const all = [mk('Libby', 'en-GB'), ...us, mk('Zira', 'en-US', true), mk('Luna', 'en-SG'), mk('Nanami', 'ja-JP')];
  const r = groupWebVoices(all, 'en');
  assert.deepEqual(
    r.groups.map((g) => [g.accent, g.list.length]),
    [
      ['英音', 1],
      ['美音', 6],
    ],
  );
  assert.equal(r.groups[1].list[0].label, 'Zira'); // 本机语音排前面
  assert.equal(r.hidden, 5); // 美音 4 个 + en-SG 1 个
  const withCur = groupWebVoices(all, 'en', { current: 'Luna' });
  assert.deepEqual(withCur.groups.at(-1), { accent: 'en-SG', code: 'en-SG', list: [withCur.groups.at(-1).list[0]] });
  assert.equal(withCur.groups.at(-1).list[0].name, 'Luna');
  const full = groupWebVoices(all, 'en', { showAll: true });
  assert.equal(full.hidden, 0);
  assert.equal(
    full.groups.reduce((n, g) => n + g.list.length, 0),
    12,
  );
  assert.deepEqual(
    groupWebVoices(all, 'ja').groups.map((g) => g.accent),
    ['日语'],
  );
});
