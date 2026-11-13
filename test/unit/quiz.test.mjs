import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, ROOT } from './_helpers.mjs';
import { makeCloze, cleanDistractors, buildQuestion, pickType, shortZh, makeRng } from '../../src/lib/quiz.js';

const { distractorsFor, editDistance } = require('../../electron/lib/quizpool.js');
const ecdict = require('../../electron/lib/ecdict.js');
const HAS_DICT = fs.existsSync(path.join(ROOT, 'resources', 'dict', 'ecdict-lite.json.gz'));

test('填空题：挖掉目标词的变形（studies → study），大小写不敏感', () => {
  const c = makeCloze('She Studies English every day.', ['study', 'studies', 'studied', 'studying']);
  assert.equal(c.text, 'She ____ English every day.');
  assert.equal(c.answer, 'Studies');
  assert.equal(makeCloze('Nothing here.', ['study']), null);
  // 只匹配整词：student 不能被 stud 挖掉
  assert.equal(makeCloze('A student.', ['stud']), null);
});

test('干扰项清洗：不含答案及其变形、不重复、英选中要求有中文', () => {
  const ds = cleanDistractors(
    'study',
    [
      { word: 'Study', zh: '学习' },
      { word: 'studies', zh: '研究' },
      { word: 'learn', zh: 'v. 学' },
      { word: 'learn', zh: '学' },
      { word: 'read', zh: '' },
      { word: 'teach', zh: 'v. 教' },
    ],
    { n: 3, needZh: true, forms: ['studies'] },
  );
  assert.deepEqual(
    ds.map((d) => d.word),
    ['learn', 'teach'],
  );
});

test('选择题：4 个选项里恰好 1 个正确，答案下标指向它；英选中的选项是中文', () => {
  const rng = makeRng(7);
  const q = buildQuestion(
    { word: 'abandon', zh: 'vt. 放弃, 抛弃, 遗弃' },
    'en2zh',
    [
      { word: 'adopt', zh: 'v. 采用' },
      { word: 'admire', zh: 'v. 钦佩' },
      { word: 'advise', zh: 'v. 建议' },
    ],
    rng,
  );
  assert.equal(q.options.length, 4);
  assert.equal(q.options.filter((o) => o.correct).length, 1);
  assert.equal(q.options[q.answer].word, 'abandon');
  assert.equal(q.options[q.answer].label, '放弃，抛弃，遗弃', '选项里不带词性');
  const z = buildQuestion({ word: 'abandon', zh: '放弃' }, 'zh2en', [{ word: 'adopt', zh: '采用' }], rng);
  assert.equal(z.prompt, '放弃');
  assert.equal(z.options[z.answer].label, 'abandon');
  const c = buildQuestion(
    { word: 'go', zh: '去', sentence: 'He went home.', forms: ['go', 'went', 'gone'] },
    'cloze',
    [{ word: 'come', zh: '来' }],
    rng,
  );
  assert.equal(c.prompt, 'He ____ home.');
  assert.equal(
    buildQuestion({ word: 'go', zh: '去', sentence: 'No match.' }, 'cloze', [{ word: 'come', zh: '来' }]),
    null,
  );
});

test('题型选择：没有例句不出填空，mix 会在可用题型里挑', () => {
  assert.equal(pickType('cloze', { hasSentence: false }), 'en2zh');
  const rng = makeRng(1);
  for (let i = 0; i < 20; i++) assert.notEqual(pickType('mix', { hasSentence: false }, rng), 'cloze');
  assert.equal(shortZh('n. 研究；学习\nv. 学'), '研究');
  assert.equal(shortZh('n. 好处 v. 有益于'), '好处');
  assert.equal(shortZh('放弃'), '放弃');
});

test('编辑距离', () => {
  assert.equal(editDistance('affect', 'effect'), 1);
  assert.equal(editDistance('', 'abc'), 3);
});

test('干扰项来源：生词本太小时从 ECDICT 补，词性一致、不含目标词变形', { skip: !HAS_DICT && '没有离线词典' }, () => {
  const bank = { curious: { word: 'curious', zh: 'adj. 好奇的' } };
  const r = distractorsFor('abandon', bank, { n: 3 });
  assert.equal(r.distractors.length, 3);
  assert.ok(r.forms.includes('abandoned'));
  for (const d of r.distractors) {
    assert.ok(!r.forms.includes(d.word));
    assert.equal(ecdict.get(d.word).posList[0], 'v', d.word);
    assert.ok(d.zh);
  }
});
