import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { LEARN_LANGS, learnLangLabel } from '../../src/lib/learnLang.js';
const require = createRequire(import.meta.url);
const { LANGS } = require('../../electron/lib/lang.js');

test('3.6 学习语言选项：英语排第一（默认），每个选项在主进程都有对应语言', () => {
  assert.equal(LEARN_LANGS[0].code, 'en');
  for (const l of LEARN_LANGS) assert.ok(LANGS[l.code], l.code);
  assert.equal(learnLangLabel('xx'), '英语');
  assert.equal(learnLangLabel('ja'), '日语（试验）');
});

test('3.6 日语素材显示：音色和按钮名按素材语言，英语素材完全不变', async () => {
  const { voiceForDoc, modeLabel, LANG_VOICES } = await import('../../src/lib/learnLang.js');
  const s = { voice: 'en-GB-SoniaNeural' };
  assert.equal(voiceForDoc({ id: 'a' }, s), 'en-GB-SoniaNeural');
  assert.equal(voiceForDoc(null, s), 'en-GB-SoniaNeural');
  assert.equal(voiceForDoc({ lang: 'ja' }, s), LANG_VOICES.ja[0].name);
  assert.equal(voiceForDoc({ lang: 'ja' }, { ...s, jaVoice: 'ja-JP-KeitaNeural' }), 'ja-JP-KeitaNeural');
  assert.equal(voiceForDoc({ lang: 'ja' }, { ...s, jaVoice: 'en-US-AriaNeural' }), 'ja-JP-NanamiNeural');
  assert.equal(modeLabel('both', '中英'), '中英');
  assert.equal(modeLabel('en', '英文', 'en'), '英文');
  assert.equal(modeLabel('both', '中英', 'ja'), '中日');
  assert.equal(modeLabel('en', '英文', 'ja'), '原文');
  assert.equal(modeLabel('zh', '中文', 'ja'), '中文');
});

test('3.6 日语音色：主进程配音认得界面列出的每个日语音色（之前会被当成下线音色换回英语）', async () => {
  const { LANG_VOICES } = await import('../../src/lib/learnLang.js');
  const tts = require('../../electron/lib/tts.js');
  for (const [lang, list] of Object.entries(LANG_VOICES)) {
    assert.deepEqual(
      list.map((v) => v.name),
      tts.LANG_VOICES[lang],
    );
    for (const v of list) assert.equal(tts.resolveVoice(v.name), v.name);
  }
  assert.equal(tts.resolveVoice('en-US-NoSuchNeural'), tts.DEFAULT_VOICE);
  assert.equal(
    tts.CURATED_VOICES.some((v) => v.name.startsWith('ja-')),
    false,
    '英语音色列表里不混日语',
  );
});
