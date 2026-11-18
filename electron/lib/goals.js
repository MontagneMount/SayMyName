/**
 * 2.4.3 学习计划：每日目标进度 + 当天首次达成检测 + 考试倒计时（纯函数，主进程和测试共用）
 * goals = { attempts, reviews, minutes, dictation }，0 或不填表示不设这一项
 */
const METRICS = [
  { key: 'attempts', label: '跟读', unit: '句' },
  { key: 'reviews', label: '背词', unit: '个' },
  { key: 'minutes', label: '学习', unit: '分钟' },
  { key: 'dictation', label: '听写', unit: '题' },
];

function goalProgress(today = {}, goals = {}) {
  const items = [];
  for (const m of METRICS) {
    const target = Math.max(0, parseInt(goals && goals[m.key], 10) || 0);
    if (!target) continue;
    const value = Math.max(0, Number(today[m.key]) || 0);
    items.push({ ...m, target, value, ratio: Math.min(1, value / target), done: value >= target });
  }
  const ratio = items.length ? items.reduce((s, x) => s + x.ratio, 0) / items.length : 0;
  return {
    day: today.day || null,
    items,
    ratio: Math.round(ratio * 1000) / 1000,
    done: items.length > 0 && items.every((x) => x.done),
  };
}

/** 当天第一次全部达成时返回 true，并在 meta 里记下日期；同一天之后再调用都返回 false */
function markReached(meta, progress) {
  if (!meta || !progress || !progress.done || !progress.day) return false;
  if (meta.goalReachedDay === progress.day) return false;
  meta.goalReachedDay = progress.day;
  return true;
}

/** 考试倒计时：examDate 为 YYYY-MM-DD，按本地日期算剩余天数；没设或日期已过返回 null */
function examCountdown(examDate, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(examDate || ''));
  if (!m) return null;
  const exam = new Date(+m[1], +m[2] - 1, +m[3]);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((exam - today) / 86400000);
  return days >= 0 ? days : null;
}

module.exports = { METRICS, goalProgress, markReached, examCountdown };
