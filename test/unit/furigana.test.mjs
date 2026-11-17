import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { furigana, rubyParts, toHira } = require('../../electron/lib/furigana.js');

test('片假名转平假名', () => {
  assert.equal(toHira('トモダチ'), 'ともだち');
});

test('送假名不重复标：晴れる → 晴(は)れる；纯假名不标', () => {
  assert.deepEqual(rubyParts('晴れる', 'ハレル'), [{ t: '晴', r: 'は' }, { t: 'れる' }]);
  assert.deepEqual(rubyParts('お茶', 'オチャ'), [{ t: 'お' }, { t: '茶', r: 'ちゃ' }]);
  assert.deepEqual(rubyParts('です', 'デス'), [{ t: 'です' }]);
  assert.deepEqual(rubyParts('友達', 'トモダチ'), [{ t: '友達', r: 'ともだち' }]);
});

test('整句注音：汉字带读音，原文拼回来不变', async () => {
  const text = '「明日は晴れるかな？」と友達が言いました。';
  const [parts] = await furigana([text]);
  assert.equal(parts.map((p) => p.t).join(''), text);
  const r = Object.fromEntries(parts.filter((p) => p.r).map((p) => [p.t, p.r]));
  assert.deepEqual(r, { 明日: 'あした', 晴: 'は', 友達: 'ともだち', 言: 'い' });
});
