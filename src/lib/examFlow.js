// 雅思口语模考的流程（规划 2.2.2）：纯函数状态机，界面只负责每秒发一次 tick。
// 步骤：Part 1 每题 → Part 2 准备 1 分钟（可提前开始）→ Part 2 陈述最长 2 分钟 → Part 3 每题 → 评分
export const LIMITS = { p1: 60, p2prep: 60, p2talk: 120, p3: 90 };
// 到时间自动进下一步的步骤；Part 1 / 3 只提示超时不强制
export const HARD = { p2prep: true, p2talk: true };
export const PART_LABEL = { p1: 'Part 1', p2prep: 'Part 2 · 准备', p2talk: 'Part 2 · 陈述', p3: 'Part 3' };

export function buildSteps(exam) {
  const steps = [];
  for (const q of exam.part1.questions) steps.push({ part: 'p1', question: q });
  steps.push({ part: 'p2prep', question: exam.part2.card });
  steps.push({ part: 'p2talk', question: exam.part2.card });
  for (const q of exam.part3.questions) steps.push({ part: 'p3', question: q });
  return steps;
}

export const initialState = {
  status: 'idle',
  exam: null,
  steps: [],
  step: 0,
  elapsed: 0,
  answers: [],
  notes: '',
  result: null,
  error: '',
};

function advance(s) {
  const steps = s.steps;
  const cur = steps[s.step];
  const answers = s.answers.slice();
  if (cur && cur.part !== 'p2prep')
    answers[s.step] = {
      ...(answers[s.step] || { text: '' }),
      part: PART_LABEL[cur.part],
      question: cur.question,
      seconds: s.elapsed,
    };
  const next = s.step + 1;
  if (next >= steps.length) return { ...s, answers, status: 'scoring', elapsed: 0 };
  return { ...s, answers, step: next, elapsed: 0 };
}

export function examReducer(s, a) {
  switch (a.type) {
    case 'start': {
      const steps = buildSteps(a.exam);
      return { ...initialState, status: 'running', exam: a.exam, steps };
    }
    case 'tick': {
      if (s.status !== 'running') return s;
      const elapsed = s.elapsed + (a.sec || 1);
      const cur = s.steps[s.step];
      if (HARD[cur.part] && elapsed >= LIMITS[cur.part]) return advance({ ...s, elapsed: LIMITS[cur.part] });
      return { ...s, elapsed };
    }
    case 'answer': {
      if (s.status !== 'running') return s;
      const answers = s.answers.slice();
      answers[s.step] = {
        ...(answers[s.step] || {}),
        text: a.append ? [answers[s.step]?.text, a.text].filter(Boolean).join(' ') : a.text,
      };
      return { ...s, answers };
    }
    case 'notes':
      return { ...s, notes: a.text };
    case 'next':
      return s.status === 'running' ? advance(s) : s;
    case 'finish': {
      // 提前交卷：当前题记下来，后面的不算
      if (s.status !== 'running') return s;
      const done = advance(s);
      return { ...done, status: 'scoring', steps: s.steps.slice(0, Math.max(done.step, s.step + 1)) };
    }
    case 'scored':
      return { ...s, status: 'done', result: a.result, error: '' };
    case 'failed':
      return { ...s, status: 'failed', error: a.error };
    case 'retry':
      return s.status === 'failed' ? { ...s, status: 'scoring', error: '' } : s;
    case 'rescore':
      // 审查 2026-11-17：模型漏给了某项分数时，用户可以手动重新评分（不自动重试，避免重复扣费）
      return s.status === 'done' ? { ...s, status: 'scoring', result: null, error: '' } : s;
    case 'reset':
      return initialState;
    default:
      return s;
  }
}

/** 交给评分的回答（去掉准备步骤和空位） */
export function answersForScoring(s) {
  return s.answers
    .filter((x) => x && x.question)
    .map((x) => ({ part: x.part, question: x.question, text: x.text || '', seconds: x.seconds || 0 }));
}

export const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
