import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { asrModelFor, asrLanguageFor, voiceFor, docLangField } = require('../../electron/lib/lang.js');
const { importText } = require('../../electron/lib/import.js');

const settings = { wpm: 150, gap: 0.6 };
const dirs = () => ({ media: fs.mkdtempSync(path.join(os.tmpdir(), 'ms-lang-')) });

test('3.6 第二步：英语原样返回识别模型、音色，不写 lang 字段', () => {
  assert.equal(asrModelFor('en', 'Xenova/whisper-base.en'), 'Xenova/whisper-base.en');
  assert.equal(asrModelFor(undefined, 'Xenova/whisper-tiny.en'), 'Xenova/whisper-tiny.en');
  assert.equal(asrLanguageFor(), undefined);
  assert.equal(voiceFor(undefined, 'en-GB-SoniaNeural'), 'en-GB-SoniaNeural');
  assert.deepEqual(docLangField('en'), {});
  assert.deepEqual(docLangField(), {});
});

test('3.6 第二步：日语换多语种模型和日语音色，已选的多语种模型 / 日语音色保留', () => {
  assert.equal(asrModelFor('ja', 'Xenova/whisper-base.en'), 'Xenova/whisper-small');
  assert.equal(asrModelFor('ja', 'Xenova/whisper-base'), 'Xenova/whisper-base');
  assert.equal(asrLanguageFor('ja'), 'ja');
  assert.equal(voiceFor('ja', 'en-US-AriaNeural'), 'ja-JP-NanamiNeural');
  assert.equal(voiceFor('ja', 'ja-JP-KeitaNeural'), 'ja-JP-KeitaNeural');
  assert.deepEqual(docLangField('ja'), { lang: 'ja' });
});

test('3.6 第二步：粘贴导入——英语素材结构不变，日语素材带 lang 并按句号断句', async () => {
  const en = 'I like tea. Do you like coffee? Yes, I do.';
  const a = await importText(en, { settings, dirs: dirs() });
  const b = await importText(en, { settings, dirs: dirs(), lang: 'en' });
  assert.equal('lang' in a, false);
  assert.equal('lang' in b, false);
  assert.deepEqual(
    a.segments.map((s) => [s.text, s.start, s.end]),
    b.segments.map((s) => [s.text, s.start, s.end]),
  );
  const ja = await importText('今日は晴れです。「本当？」と聞いた。明日も行きます！', {
    settings,
    dirs: dirs(),
    lang: 'ja',
  });
  assert.equal(ja.lang, 'ja');
  assert.deepEqual(
    ja.segments.map((s) => s.text),
    ['今日は晴れです。', '「本当？」と聞いた。', '明日も行きます！'],
  );
});
