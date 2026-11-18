/**
 * 打卡与连续天数（规划 2.4.2）。纯函数，日期一律是本地日期字符串 YYYY-MM-DD。
 * 打卡标准：学习分钟数 / 跟读句数 / 复习单词数，任意一项达标就算当天打卡（某项设成 0 表示不看这一项）。
 * 补签卡：每个自然月可以自动补上若干个漏打卡的日子，让连续天数不断。
 */

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDay = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s, n) => {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};

export const DEFAULT_RULE = { minutes: 10, attempts: 20, reviews: 30 };

export function ruleFromSettings(s = {}) {
  const num = (v, def) => (v == null || Number.isNaN(Number(v)) ? def : Math.max(0, Number(v)));
  return {
    minutes: num(s.checkinMinutes, DEFAULT_RULE.minutes),
    attempts: num(s.checkinAttempts, DEFAULT_RULE.attempts),
    reviews: num(s.checkinReviews, DEFAULT_RULE.reviews),
  };
}

const METRICS = ['minutes', 'attempts', 'reviews'];

/** 当天离达标的进度：0 = 什么都没做，≥1 = 达标 */
export function progressOf(day, rule = DEFAULT_RULE) {
  if (!day) return 0;
  let p = 0;
  for (const k of METRICS) if (rule[k] > 0) p = Math.max(p, (day[k] || 0) / rule[k]);
  return p;
}
export const isChecked = (day, rule) => progressOf(day, rule) >= 1;

/** 今天还差多少（每一项分别列出；有一项达标就为空） */
export function remainingToday(day, rule = DEFAULT_RULE) {
  if (isChecked(day, rule)) return [];
  const out = [];
  for (const k of METRICS)
    if (rule[k] > 0) out.push({ key: k, left: Math.max(0, Math.ceil(rule[k] - ((day && day[k]) || 0))) });
  return out;
}

/** 热力图颜色等级 0–4 */
export function levelOf(day, rule = DEFAULT_RULE) {
  const p = progressOf(day, rule);
  if (p <= 0) return 0;
  if (p < 0.5) return 1;
  if (p < 1) return 2;
  if (p < 2) return 3;
  return 4;
}

/**
 * @param {Record<string, object>} days  stats:days 的结果：{ 'YYYY-MM-DD': { minutes, attempts, reviews, ... } }
 * @param {{ today: string, rule?: object, freezePerMonth?: number }} opts
 * @returns {{ current, longest, todayDone, remaining, frozen: string[], checked: number }}
 */
export function computeStreak(days, { today, rule = DEFAULT_RULE, freezePerMonth = 0 } = {}) {
  const keys = Object.keys(days || {})
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k <= today)
    .sort();
  const todayDone = isChecked(days && days[today], rule);
  const base = { todayDone, remaining: remainingToday(days && days[today], rule), frozen: [] };
  if (!keys.length) return { ...base, current: 0, longest: 0, checked: 0 };

  const used = {}; // 每月已用补签卡
  const frozen = [];
  let run = 0;
  let longest = 0;
  let checked = 0;
  for (let d = keys[0]; d <= today; d = addDays(d, 1)) {
    if (isChecked(days[d], rule)) {
      run++;
      checked++;
      longest = Math.max(longest, run);
      continue;
    }
    if (d === today) break; // 今天还没达标：不清零，显示“今天还差多少”
    const month = d.slice(0, 7);
    // 只有在补上之后后面还能接上时才用卡：先看下一天是否打卡（或者就是今天）
    const next = addDays(d, 1);
    const bridgeable = next === today || isChecked(days[next], rule);
    if (run > 0 && bridgeable && (used[month] || 0) < freezePerMonth) {
      used[month] = (used[month] || 0) + 1;
      frozen.push(d);
      continue; // 补签日不加天数，但连续不断
    }
    run = 0;
  }
  return { ...base, current: run, longest, checked, frozen };
}
