import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { require } from './_helpers.mjs';
import { examReducer, initialState, buildSteps, answersForScoring, LIMITS, fmtTime } from '../../src/lib/examFlow.js';

const ielts = require('../../electron/lib/ielts.js');
const BANK_DIR = path.resolve('content/exam');

test('题库：能加载、是占位题、每部分题量够', () => {
  const bank = ielts.loadBank([path.resolve('nope'), BANK_DIR]);
  assert.equal(bank.placeholder, true);
  assert.ok(bank.part1.length >= 3);
  for (const t of bank.part1) assert.ok(t.questions.length >= 4, t.topic);
  for (const c of bank.part2) {
    assert.ok(c.points.length >= 3, c.id);
    assert.ok(c.part3.length >= 3, c.id);
  }
  assert.throws(() => ielts.loadBank([path.resolve('nope')]), /找不到雅思题库/);
});

test('pickExam：4 + 1 + 3 题，同一个随机数结果一样', () => {
  const bank = ielts.loadBank([BANK_DIR]);
  const e1 = ielts.pickExam(bank, () => 0.5);
  const e2 = ielts.pickExam(bank, () => 0.5);
  assert.deepEqual(e1, e2);
  assert.equal(e1.part1.questions.length, 4);
  assert.equal(e1.part3.questions.length, 3);
  assert.ok(e1.part2.card.startsWith('Describe'));
});

const EXAM = {
  part1: { topic: 'Music', questions: ['q1', 'q2', 'q3', 'q4'] },
  part2: { card: 'Describe a place.', points: [] },
  part3: { questions: ['d1', 'd2', 'd3'] },
};

test('examFlow：完整走一遍 Part 1 → 准备 → 陈述 → Part 3 → 评分', () => {
  assert.equal(buildSteps(EXAM).length, 9);
  let s = examReducer(initialState, { type: 'start', exam: EXAM });
  assert.equal(s.status, 'running');
  for (let i = 0; i < 4; i++) {
    s = examReducer(s, { type: 'answer', text: `answer ${i}` });
    s = examReducer(s, { type: 'tick', sec: 20 });
    s = examReducer(s, { type: 'next' });
  }
  assert.equal(s.steps[s.step].part, 'p2prep');
  // 准备时间到了自动进入陈述
  for (let i = 0; i < LIMITS.p2prep; i++) s = examReducer(s, { type: 'tick' });
  assert.equal(s.steps[s.step].part, 'p2talk');
  assert.equal(s.elapsed, 0);
  s = examReducer(s, { type: 'answer', text: 'part two' });
  s = examReducer(s, { type: 'answer', text: 'continued', append: true });
  // 陈述 2 分钟到了自动结束
  s = examReducer(s, { type: 'tick', sec: 200 });
  assert.equal(s.steps[s.step].part, 'p3');
  for (let i = 0; i < 3; i++) {
    s = examReducer(s, { type: 'answer', text: `discuss ${i}` });
    s = examReducer(s, { type: 'tick', sec: 30 });
    s = examReducer(s, { type: 'next' });
  }
  assert.equal(s.status, 'scoring');
  const ans = answersForScoring(s);
  assert.equal(ans.length, 8, '准备步骤不算回答');
  assert.deepEqual(ans[0], { part: 'Part 1', question: 'q1', text: 'answer 0', seconds: 20 });
  assert.equal(ans[4].text, 'part two continued');
  assert.equal(ans[4].seconds, LIMITS.p2talk);
  s = examReducer(s, { type: 'tick' });
  assert.equal(s.status, 'scoring', '评分时不再计时');
  s = examReducer(s, { type: 'failed', error: 'x' });
  s = examReducer(s, { type: 'retry' });
  assert.equal(s.status, 'scoring');
  s = examReducer(s, { type: 'scored', result: { overall: 6 } });
  assert.equal(s.status, 'done');
});

test('examFlow：Part 1 超时不强制跳；提前交卷只交已答部分', () => {
  let s = examReducer(initialState, { type: 'start', exam: EXAM });
  s = examReducer(s, { type: 'tick', sec: 300 });
  assert.equal(s.step, 0);
  s = examReducer(s, { type: 'answer', text: 'hello' });
  s = examReducer(s, { type: 'next' });
  s = examReducer(s, { type: 'answer', text: 'second' });
  s = examReducer(s, { type: 'finish' });
  assert.equal(s.status, 'scoring');
  assert.equal(answersForScoring(s).length, 2);
  assert.equal(fmtTime(125), '2:05');
});

test('ielts：语速、发音参考分、总分取整', () => {
  const st = ielts.speechStats([
    { text: 'um I like music a lot because it relaxes me', seconds: 6 },
    { text: 'yes', seconds: 0 },
  ]);
  assert.equal(st.words, 11);
  assert.equal(st.wpm, 110);
  assert.equal(st.fillerRate, +(1 / 11).toFixed(3));
  assert.equal(ielts.pronunciationBand(st), 5.5, '填充词多扣 1 分');
  assert.equal(ielts.pronunciationBand({ wpm: null }), null);
  assert.equal(ielts.overallBand([6, 6, 6, 6.5]), 6.0); // 6.125 → 6
  assert.equal(ielts.overallBand([6, 6.5, 6, 6.5]), 6.5); // 6.25 → 6.5
  assert.equal(ielts.overallBand([7, 7, 7, 6.5]), 7.0); // 6.875 → 7
  assert.equal(ielts.overallBand([6, 6, 6, null]), 6);
});

test('ielts：validate 清洗分数、buildMessages 不让模型评发音', () => {
  const r = ielts.validate(
    {
      fc: '6.3',
      lr: 7,
      gra: 12,
      fc_zh: '还行',
      improve_zh: ['a', 'b', 'c', 'd'],
      better_answer: { question: 'q1', answer: 'Model answer.' },
    },
    { wpm: 120, fillerRate: 0 },
  );
  // 审查 2026-11-17：发音没有可靠证据 → 未评估（null），不给雅思总分，只给已评三项平均
  assert.deepEqual(r.bands, { fc: 6.5, lr: 7, gra: 9, p: null });
  assert.equal(r.overall, null);
  assert.equal(r.assessedAvg, 7.5);
  assert.equal(r.pronunciation, 'unassessed');
  assert.equal(r.improve.length, 3);
  assert.equal(r.betterAnswer.answer, 'Model answer.');
  assert.throws(
    () => ielts.validate({}, {}),
    (e) => e.code === 'BAD_JSON',
  );
  const msgs = ielts.buildMessages(EXAM, [{ part: 'Part 1', question: 'q1', text: '' }]);
  assert.match(msgs[0].content, /do NOT rate pronunciation/);
  assert.match(msgs[1].content, /A: \(no answer\)/);
});

test('ielts：scoreExam 调模型（json 路由 explain），没回答时报 EMPTY', async () => {
  const calls = [];
  const llm = {
    chat: async (o) => {
      calls.push(o);
      return { text: '```json\n{"fc":6,"lr":6,"gra":5.5}\n```', model: 'm', provider: 'p' };
    },
  };
  const r = await ielts.scoreExam(llm, EXAM, [{ part: 'Part 1', question: 'q1', text: 'I like it a lot', seconds: 3 }]);
  assert.equal(calls[0].route, 'explain');
  assert.equal(calls[0].json, true);
  assert.equal(r.bands.gra, 5.5);
  assert.equal(r.model, 'm');
  await assert.rejects(ielts.scoreExam(llm, EXAM, [{ text: ' ' }]), (e) => e.code === 'EMPTY');
});

test('审查：模型返回 fc: null 时不当 0 分；只给已评项目，标出缺的', () => {
  const r = ielts.validate({ fc: null, lr: 7, gra: 7 }, { wpm: 120, fillerRate: 0 });
  assert.equal(r.bands.fc, null);
  assert.deepEqual(r.missing, ['fc']);
  assert.equal(r.assessed, 2);
  assert.equal(r.assessedAvg, 7); // 之前把 null 当 0，总分显示 5
  assert.equal(r.overall, null);
  const r2 = ielts.validate({ fc: '', lr: undefined, gra: 6 }, {});
  assert.deepEqual(r2.missing, ['fc', 'lr']);
  assert.equal(r2.assessedAvg, 6);
});

test('审查：评分结果页可以手动重新评分', async () => {
  const { examReducer } = await import('../../src/lib/examFlow.js');
  const done = { status: 'done', result: { overall: null }, error: '' };
  assert.equal(examReducer(done, { type: 'rescore' }).status, 'scoring');
  assert.equal(examReducer({ status: 'running' }, { type: 'rescore' }).status, 'running');
});
