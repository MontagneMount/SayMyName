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
