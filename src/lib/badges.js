/**
 * 2.4.4 成就徽章：规则引擎（纯函数，界面和测试共用）。规则在 content/badges.json，新增徽章不改代码。
 */
import { computeStreak, ruleFromSettings } from './streak.js';

/** 支持的指标（说明给 badges.json 编写者看） */
export const METRICS = {
  attempts: '累计跟读句数',
  avgScore50: '累计平均分（跟读不到 50 句时为 0）',
  longestStreak: '最长连续打卡天数',
  currentStreak: '当前连续打卡天数',
  activeDays: '有学习记录的天数',
  minutes: '累计学习分钟',
  reviews: '累计复习次数',
  newWords: '累计学的新词',
  vocabTotal: '生词本词数',
  vocabMastered: '生词本已掌握词数',
  dictation: '累计听写题数',
  dictationOk: '累计听写正确题数',
  retells: '自由复述次数',
  drills: '最小对立词对练习次数',
  mistakesCleared: '错题本练掉的题数',
  lookups: '查词次数',
  imports: '导入素材数',
};

const OPS = {
  '>=': (a, b) => a >= b,
  '>': (a, b) => a > b,
  '<=': (a, b) => a <= b,
  '==': (a, b) => a === b,
};

/** 从 stats:summary、stats:days 和设置拼出指标 */
export function buildMetrics({ summary = {}, days = {}, settings = {}, today } = {}) {
  const t = summary.totals || {};
  const streak = computeStreak(days, {
    today,
    rule: ruleFromSettings(settings),
    freezePerMonth: settings.streakFreezePerMonth ?? 1,
  });
  const v = summary.vocab || {};
  const out = {};
  for (const k of [
    'attempts',
    'minutes',
    'reviews',
    'newWords',
    'dictation',
    'dictationOk',
    'retells',
    'drills',
    'mistakesCleared',
    'lookups',
    'imports',
  ])
    out[k] = Number(t[k]) || 0;
  out.avgScore50 = out.attempts >= 50 && t.avgScore != null ? t.avgScore : 0;
  out.longestStreak = streak.longest || 0;
  out.currentStreak = streak.current || 0;
  out.activeDays = Number(summary.activeDays) || 0;
  out.vocabTotal = Number(v.total) || 0;
  out.vocabMastered = Number(v.mastered) || 0;
  return out;
}

/** 规则是否成立；未知指标或运算符一律不成立 */
export function ruleMet(rule, metrics) {
  if (!rule || !OPS[rule.op] || !(rule.metric in METRICS)) return false;
  return OPS[rule.op](Number(metrics[rule.metric]) || 0, Number(rule.value));
}

/** 每个徽章的状态：unlocked（之前解锁过就一直算）、progress 0–1（>= / > 类规则才有意义） */
export function evaluateBadges(defs, metrics, unlocked = {}) {
  return (defs || []).map((d) => {
    const met = ruleMet(d.rule, metrics);
    const cur = Number(metrics[d.rule && d.rule.metric]) || 0;
    const target = Number(d.rule && d.rule.value) || 0;
    const progress = met || unlocked[d.id] ? 1 : target > 0 && /^>/.test(d.rule.op) ? Math.min(0.99, cur / target) : 0;
    return { ...d, met, unlockedAt: unlocked[d.id] || null, unlocked: !!unlocked[d.id] || met, progress, current: cur };
  });
}

/** 这次新达成、还没记录过的徽章 */
export function newlyUnlocked(defs, metrics, unlocked = {}) {
  return (defs || []).filter((d) => !unlocked[d.id] && ruleMet(d.rule, metrics));
}
