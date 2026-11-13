/**
 * 2.4.6 桌面提醒：判断“现在该不该提醒”（纯函数）+ 每分钟检查一次的定时器
 * times: ['20:30', ...]；已提醒过的 “日期 时间” 记在 sent 里，同一个时间点一天只提醒一次
 */
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function parseTimes(list) {
  const out = [];
  for (const t of Array.isArray(list) ? list : String(list || '').split(/[,，\s]+/)) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(t).trim());
    if (!m) continue;
    const h = +m[1];
    const mi = +m[2];
    if (h > 23 || mi > 59) continue;
    const s = `${pad(h)}:${pad(mi)}`;
    if (!out.includes(s)) out.push(s);
  }
  return out.sort();
}

/**
 * @returns {string|null} 该提醒的时间点（如 '20:30'），不该提醒返回 null
 * 规则：到点后 10 分钟内（电脑睡眠错过太久就不补）；当天目标已达成不提醒；同一时间点当天只提醒一次
 */
function dueReminder({
  now = new Date(),
  times = [],
  goalDone = false,
  sent = {},
  enabled = true,
  graceMin = 10,
} = {}) {
  if (!enabled || goalDone) return null;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const day = dayKey(now);
  for (const t of parseTimes(times)) {
    const [h, m] = t.split(':').map(Number);
    const at = h * 60 + m;
    if (nowMin >= at && nowMin - at < graceMin && !sent[`${day} ${t}`]) return t;
  }
  return null;
}

/** 定时器：每分钟查一次；notify(t) 负责真正弹通知 */
function createReminder({ getSettings, getGoalDone, notify, now = () => new Date(), intervalMs = 60000 }) {
  const sent = {};
  function tick() {
    const s = getSettings() || {};
    const t = dueReminder({
      now: now(),
      times: s.reminderTimes,
      enabled: !!s.reminderEnabled,
      goalDone: getGoalDone(),
      sent,
    });
    if (!t) return null;
    sent[`${dayKey(now())} ${t}`] = true;
    notify(t);
    return t;
  }
  const timer = setInterval(tick, intervalMs);
  if (timer.unref) timer.unref();
  return { tick, stop: () => clearInterval(timer) };
}

module.exports = { parseTimes, dueReminder, createReminder };
