import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { describeModels, DEFAULT_MODELS } = require('../../electron/lib/asrModels.js');

test('审查 d：没有模型文件时默认模型标「未下载」而不是内置', () => {
  const list = describeModels([]);
  assert.deepEqual(
    list.map((m) => m.id),
    DEFAULT_MODELS.map((m) => m.id),
  );
  for (const m of list) {
    assert.equal(m.status, 'download');
    assert.equal(m.builtin, false);
  }
});

test('审查 d：随包的标内置，数据目录里的默认模型标已下载，其他是自定义', () => {
  const list = describeModels([
    { id: 'Xenova/whisper-tiny.en', name: 'whisper-tiny.en', size: 1, root: 'bundle' },
    { id: 'Xenova/whisper-small.en', name: 'whisper-small.en', size: 2, root: 'user' },
    { id: 'Xenova/whisper-base', name: 'whisper-base', size: 3, root: 'user' },
    { id: 'Xenova/whisper-tiny.en', name: 'dup', size: 9, root: 'user' },
  ]);
  const by = Object.fromEntries(list.map((m) => [m.id, m]));
  assert.equal(by['Xenova/whisper-tiny.en'].status, 'builtin');
  assert.equal(by['Xenova/whisper-tiny.en'].builtin, true);
  assert.equal(by['Xenova/whisper-small.en'].status, 'downloaded');
  assert.equal(by['Xenova/whisper-base'].status, 'custom');
  assert.equal(list.length, 3);
});

test('审查 d：设置页不再写死「内置」，check-resources 会警告缺模型', () => {
  const sv = fs.readFileSync(new URL('../../src/components/SettingsView.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(sv, /builtin: true/);
  assert.doesNotMatch(sv, /装好就能离线识别/);
  const cr = fs.readFileSync(new URL('../../scripts/check-resources.mjs', import.meta.url), 'utf8');
  assert.match(cr, /警告：resources\/models 里没有/);
});
