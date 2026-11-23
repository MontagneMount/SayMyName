import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const en = JSON.parse(fs.readFileSync(new URL('../../src/i18n/locales/en.json', import.meta.url), 'utf8'));
const vals = Object.values(en);
const read = (f) => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');

test('Q61：英文界面里生词本统一叫 My Vocabulary、错题本叫 Mistake Review、自由复述叫 Retelling', () => {
  const bad = vals.filter((v) => /vocabulary book|word bank|mistake book|free retell/i.test(v));
  assert.deepEqual(bad, []);
  assert.equal(en['加入生词本'], 'Add to My Vocabulary');
  assert.equal(en['加入生词库'], 'Add to My Vocabulary');
  assert.equal(en['错题本'], 'Mistake Review');
  assert.equal(en['自由复述'], 'Retelling');
  assert.equal(en['先导入素材，再从素材里听写'], 'Import a text or recording to start dictation practice.');
});

test('Q61：英文界面拼写统一用美式（学习内容里的口音材料不动）', () => {
  const brit =
    /\b(recognis\w*|practis\w*|colour\w*|favourite\w*|grey|synthesis(?:e|ed|ing)\b|organis\w*|behaviour\w*|centre)/i;
  assert.deepEqual(
    Object.entries(en)
      .filter(([, v]) => brit.test(v))
      .map(([k]) => k),
    [],
  );
});

test('Q61 抽查：词表来源 / 话题 / 失爆 / 引导里的分项 / 雅思平均 / 听写难词顺序', () => {
  assert.equal(en['词表来源'], 'Word list');
  assert.equal(en['话题'], 'Topic');
  assert.ok(!('词源' in en));
  assert.match(read('src/components/VocabView.jsx'), /tr\('词表来源'\)/);
  assert.match(read('src/components/GenerateModal.jsx'), /tr\('话题'\)/);
  // 失爆在所有英文里统一叫 unreleased stop
  assert.ok(!vals.some((v) => /elision|elided/i.test(v)));
  assert.match(en['失爆：只做口型不爆破'], /^Unreleased stop/);
  // 新手引导写的是准确度、流利度、音量（和跟读评分卡一致）
  assert.match(read('src/lib/tour.js'), /准确度、流利度、音量/);
  assert.ok(!/完整度/.test(read('src/lib/tour.js')));
  assert.equal(
    en['点麦克风跟着读一遍，读完自动识别并打分：准确度、流利度、音量，还会标出读错的词。'].includes('volume'),
    true,
  );
  assert.equal(en['已评 {n} 项平均（不是雅思总分）'], 'Average of {n} assessed criteria (not an IELTS overall band)');
  assert.match(en['用这些词出单词听写题（按热度排）'], /in priority order/);
  assert.ok(!vals.some((v) => /by heat/.test(v)));
});

test('Q61：日语设置说明把「素材语言」和「界面语言 / 讲解语言」分开讲', () => {
  const k = Object.keys(en).find((x) => x.startsWith('新导入的素材按这种语言断句'));
  assert.ok(k && /界面语言/.test(k) && /AI 讲解和翻译/.test(k));
  assert.match(en[k], /interface language/i);
  assert.ok(!Object.keys(en).some((x) => x.includes('界面和讲解仍是中文')));
});

test('Q61：AI Key 说明按真实的保存状态显示，并写明是个人 Key、费用由服务商收取', () => {
  const src = read('src/components/settings/AiModelsCard.jsx');
  assert.match(src, /data\.secrets && data\.secrets\.encrypted\s*\?/);
  assert.match(src, /个人 API Key，调用费用由服务商向你收取/);
  assert.match(src, /只在本次运行期间保存在内存里/);
  assert.ok(!/API Key 加密保存在本机'/.test(src), '加密不可用时不能再说「加密保存」');
});

test('Q61 / AI：自选服务商预设（OpenAI、Claude、Gemini、Grok、Kimi、DeepSeek）都在；除 DeepSeek（2026-11-23 真实 Key 验证）外都标未验证', () => {
  const { PRESETS } = require('../../electron/lib/llm.js');
  const ids = PRESETS.map((p) => p.preset);
  for (const id of ['openai', 'claude', 'gemini', 'grok', 'kimi', 'deepseek', 'ollama', 'custom'])
    assert.ok(ids.includes(id), id);
  assert.ok(
    PRESETS.filter((p) => p.preset !== 'deepseek').every((p) => p.verified === false),
    '除 DeepSeek 外都没用真实 Key 验证过，不能标已验证',
  );
  for (const id of ['claude', 'gemini', 'grok', 'openai']) {
    const p = PRESETS.find((x) => x.preset === id);
    assert.match(p.baseUrl, /^https:\/\//);
    assert.equal(p.needsKey, true);
  }
  assert.equal(en['（未验证）'].trim(), '(untested)');
  assert.equal(en['（推荐 · 主测）'].trim(), '(recommended · primary)');
  assert.equal(en['（推荐 · 已验证）'].trim(), '(recommended · verified)');
});

test('Q1：维护者联系邮箱写进 brand、package.json、README、使用说明和 SECURITY；不再显示原版反馈邮箱', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(path.dirname(require.resolve('../../package.json')));
  const MAIL = 'wang19903387297@gmail.com';
  const brand = require('../../electron/brand.json');
  const pkg = require('../../package.json');
  assert.equal(brand.mail, MAIL);
  assert.equal(brand.name, 'M-shadow Studio');
  assert.equal(pkg.author.email, MAIL);
  assert.equal(pkg.build.productName, 'M-shadow Studio');
  for (const f of ['README.md', '使用说明.txt', 'SECURITY.md', 'CONTRIBUTING.md']) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(s.includes(MAIL), f);
    assert.ok(!s.includes('zxq2933@qq.com'), f + ' 不该再出现原版反馈邮箱');
  }
  assert.equal(en['维护者联系'], 'Maintainer contact');
});
