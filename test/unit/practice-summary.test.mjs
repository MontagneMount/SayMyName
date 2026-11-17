import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retellSummary, chatSummary, safeName, stamp } from '../../src/lib/practiceSummary.js';

const NOW = new Date(2026, 10, 18, 9, 5);

const result = {
  transcript: 'I wake up early.',
  local: { keywords: ['wake', 'early', 'tea'], hits: ['wake', 'early'], words: 4, rate: 67 },
  ai: {
    total: 71,
    model: 'm1',
    overall: '讲得不错',
    points: [{ point: '起床时间', hit: true, evidence: 'wake up early' }],
    language: { score: 80, comments: '语法正确' },
    better: [{ yours: 'wake up early', better: 'get up early', why: '更口语' }],
  },
};

test('复述摘要：AI 评价和关键词覆盖率分开写，不出现「总分」', () => {
  const md = retellSummary({ title: 'My Morning', source: 'I usually wake up early.', result, now: NOW });
  assert.match(md, /^# 复述练习 · My Morning/);
  assert.match(md, /- 关键词覆盖（本地计算）：67%（命中 2 \/ 3）/);
  assert.match(md, /- AI 评价：71 分（m1）/);
  assert.ok(!md.includes('总分'));
  assert.match(md, /✓ wake ✓ early ✗ tea/);
  assert.match(md, /## 原文\nI usually wake up early\./);
  assert.match(md, /## 我的复述\nI wake up early\./);
  assert.ok(md.includes('2026-11-18 09:05'));
});

test('没有 AI 时只写关键词覆盖，AI 评价写「无」', () => {
  const md = retellSummary({ title: 'T', source: 's', result: { ...result, ai: null }, now: NOW });
  assert.match(md, /- AI 评价：无/);
  assert.ok(!md.includes('## 要点'));
});

test('对话摘要：记录对话，有纠错时带上；没有纠错不写', () => {
  const history = [
    { role: 'assistant', content: 'Hi! What would you like?' },
    { role: 'user', content: 'I want a iced latte.' },
  ];
  const role = { name: 'Barista', nameZh: '咖啡师' };
  const md = chatSummary({ role, level: 'B1', history, now: NOW });
  assert.match(md, /^# 对话练习 · 咖啡师/);
  assert.match(md, /我说了 1 轮/);
  assert.match(md, /\*\*我\*\*：I want a iced latte\./);
  assert.ok(!md.includes('## 我的发言纠错'));
  const md2 = chatSummary({
    role,
    level: 'B1',
    history,
    report: {
      original: 'I want a iced latte.',
      corrected: 'I want an iced latte.',
      edits: [{ from: 'a', to: 'an', reason: '元音前' }],
    },
    now: NOW,
  });
  assert.match(md2, /## 我的发言纠错\n- 原文：I want a iced latte\.\n- 改后：I want an iced latte\./);
  assert.match(md2, / {2}- a → an（元音前）/);
});

test('文件名去掉非法字符；时间戳补零', () => {
  assert.equal(safeName('a/b:c*?"<>|d'), 'a_b_c_d');
  assert.equal(stamp(NOW), '2026-11-18 09:05');
});
