/**
 * 雅思口语模考（规划 2.2.2）：题库、抽题、评分提示词和结果校验。
 * 题库目前是占位的原创题（content/exam/ielts-questions.json），正式题库等 1.1.2。
 * 评分：流利与连贯（FC）、词汇（LR）、语法（GRA）交给大模型按转写评；
 * 发音（P）大模型听不到声音，用我们自己的语速和填充词比例估一个参考分。结果只供练习参考。
 */
const fs = require('fs');
const path = require('path');
const { extractJson } = require('./llm');

const codeErr = (code, msg) => Object.assign(new Error(msg), { code });

const PROMPT_VERSION = 'ielts-v1';
const PART1_COUNT = 4;
const PART3_COUNT = 3;

function bankFiles(dirs) {
  return dirs.map((d) => path.join(d, 'ielts-questions.json'));
}

function loadBank(dirs) {
  for (const f of bankFiles(dirs)) {
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (Array.isArray(j.part1) && j.part1.length && Array.isArray(j.part2) && j.part2.length) return j;
    } catch (_) {}
  }
  throw new Error('找不到雅思题库 ielts-questions.json');
}

/** 抽一套题：Part 1 一个话题 4 题，Part 2 一张卡，Part 3 取这张卡的 3 题 */
function pickExam(bank, rng = Math.random) {
  const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  const topic = pick(bank.part1);
  const card = pick(bank.part2);
  return {
    placeholder: !!bank.placeholder,
    part1: { topic: topic.topic, questions: topic.questions.slice(0, PART1_COUNT) },
    part2: { id: card.id, card: card.card, points: card.points || [] },
    part3: { questions: (card.part3 || []).slice(0, PART3_COUNT) },
  };
}

const FILLER = /\b(?:um+|uh+|uhm+|erm+|er|hmm+|ah)\b/gi;
const words = (t) => (String(t || '').match(/[A-Za-z']+/g) || []).length;

/** 自己算的流利度指标：每个回答的词数、时长 → 语速；填充词比例 */
function speechStats(answers) {
  let w = 0;
  let sec = 0;
  let fillers = 0;
  for (const a of answers) {
    const n = words(a.text);
    w += n;
    sec += a.seconds > 0 ? a.seconds : 0;
    fillers += (String(a.text || '').match(FILLER) || []).length;
  }
  return {
    words: w,
    seconds: Math.round(sec),
    wpm: sec > 0 ? Math.round((w / sec) * 60) : null,
    fillerRate: w ? +(fillers / w).toFixed(3) : 0,
  };
}

/** 发音参考分：只看语速和填充词（没有音素模型时的粗估），范围 4–7.5 */
function pronunciationBand(stats) {
  if (!stats.wpm) return null;
  let b = 6;
  if (stats.wpm < 70) b = 4.5;
  else if (stats.wpm < 95) b = 5.5;
  else if (stats.wpm <= 170) b = 6.5;
  else b = 6;
  if (stats.fillerRate > 0.08) b -= 1;
  else if (stats.fillerRate > 0.04) b -= 0.5;
  return Math.max(4, Math.min(7.5, b));
}

const half = (x) => Math.round(x * 2) / 2;
const band = (x) => {
  // 审查 2026-11-17：null / 空值是「模型没给」，不能变成 0 分（Number(null) === 0）
  if (x === null || x === undefined || (typeof x === 'string' && !x.trim())) return null;
  const n = Number(x);
  return Number.isFinite(n) ? Math.max(0, Math.min(9, half(n))) : null;
};
/** 雅思总分：四项平均后四舍五入到 0.5（.25 进到 .5，.75 进到下一分） */
function overallBand(list) {
  const v = list.filter((x) => typeof x === 'number');
  if (!v.length) return null;
  const avg = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.floor(avg * 2 + 0.5 + 1e-9) / 2;
}

function buildMessages(exam, answers) {
  const lines = [];
  for (const a of answers)
    lines.push(`[${a.part}] Q: ${a.question}\nA: ${String(a.text || '').trim() || '(no answer)'}`);
  return [
    {
      role: 'system',
      content:
        'You are an experienced IELTS Speaking examiner. Rate the candidate from the transcript only, using the public IELTS band descriptors. ' +
        'You cannot hear the audio, so do NOT rate pronunciation. Transcripts come from speech recognition and may contain recognition errors; do not penalise obvious ASR mistakes. ' +
        'Reply with JSON only: {"fc": band, "lr": band, "gra": band, "fc_zh": "流利与连贯的评语（中文，1-2 句）", "lr_zh": "词汇评语", "gra_zh": "语法评语", ' +
        '"strengths_zh": ["..."], "improve_zh": ["具体改进建议，最多 3 条"], "better_answer": {"question": "one of the questions", "answer": "a band-7 style model answer in English, under 80 words"}}. Bands are 0-9 in steps of 0.5.',
    },
    {
      role: 'user',
      content: `Part 1 topic: ${exam.part1.topic}\nPart 2 cue card: ${exam.part2.card}\n\n${lines.join('\n\n')}`,
    },
  ];
}

function validate(raw, stats) {
  const j = raw && typeof raw === 'object' ? raw : {};
  const fc = band(j.fc);
  const lr = band(j.lr);
  const gra = band(j.gra);
  if (fc === null && lr === null && gra === null) throw codeErr('BAD_JSON', '模型没有给出分数');
  const missing = [
    ['fc', fc],
    ['lr', lr],
    ['gra', gra],
  ]
    .filter(([, v]) => v === null)
    .map(([k]) => k);
  const strList = (x, n) =>
    Array.isArray(x)
      ? x
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, n)
      : [];
  const ba = j.better_answer && typeof j.better_answer === 'object' ? j.better_answer : null;
  const done = [fc, lr, gra].filter((v) => v !== null);
  return {
    // 审查 2026-11-17：AI 听不到声音，语速和停顿词不足以给发音分 → 发音一律「未评估」（p: null）；
    // 也就不给看似完整的雅思总分（overall: null），只给已评项目的平均，界面写明不是总分
    bands: { fc, lr, gra, p: null },
    overall: null,
    assessedAvg: done.length ? Math.round((done.reduce((a, b) => a + b, 0) / done.length) * 10) / 10 : null,
    assessed: done.length,
    missing,
    pronunciation: 'unassessed',
    comments: { fc: String(j.fc_zh || ''), lr: String(j.lr_zh || ''), gra: String(j.gra_zh || '') },
    strengths: strList(j.strengths_zh, 3),
    improve: strList(j.improve_zh, 3),
    betterAnswer: ba && ba.answer ? { question: String(ba.question || ''), answer: String(ba.answer) } : null,
    stats,
    version: PROMPT_VERSION,
  };
}

async function scoreExam(llm, exam, answers, { signal } = {}) {
  const stats = speechStats(answers);
  if (!answers.some((a) => words(a.text) > 0)) throw codeErr('EMPTY', '还没有回答任何问题');
  const r = await llm.chat({
    route: 'explain',
    messages: buildMessages(exam, answers),
    json: true,
    signal,
    temperature: 0.2,
    maxTokens: 900,
  });
  const j = extractJson(r.text);
  if (!j) throw codeErr('BAD_JSON', '模型返回的不是有效的 JSON');
  return { ...validate(j, stats), model: r.model, provider: r.provider };
}

module.exports = {
  PROMPT_VERSION,
  loadBank,
  pickExam,
  speechStats,
  pronunciationBand,
  overallBand,
  buildMessages,
  validate,
  scoreExam,
};
