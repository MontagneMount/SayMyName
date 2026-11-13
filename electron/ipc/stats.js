/**
 * 学习统计 IPC（规划 2.4.1）
 * stats:summary      ({ days }) → 近 N 天每日汇总、今天、累计、生词本 FSRS 状态
 * stats:days         () → 全部日期的汇总（热力图 / 连续天数用）
 * activity:heartbeat () → 渲染进程有交互时每 30 秒发一次，用来算学习时长
 * activity:log       ({ type, ... }) → 渲染进程能记的少数事件（白名单）
 */
const { RENDERER_TYPES } = require('../lib/activity');
const srs = require('../lib/srs');
const goals = require('../lib/goals');

function register(ipcMain, ctx) {
  const act = () => ctx.getActivity();
  ipcMain.handle('stats:summary', (e, { days = 30 } = {}) => {
    const s = act().summary({ days: Math.max(7, Math.min(366, days)) });
    const vocab = ctx.getVocab ? Object.values(ctx.getVocab().all()) : [];
    const settings = (ctx.getSettings && ctx.getSettings()) || {};
    return { ...s, vocab: srs.stats(vocab, { newPerDay: settings.srsNewPerDay || 20 }) };
  });
  ipcMain.handle('stats:days', () => act().allDays());
  // 2.4.3 今日目标进度 + 考试倒计时
  ipcMain.handle('goals:progress', () => {
    const settings = (ctx.getSettings && ctx.getSettings()) || {};
    return {
      ...goals.goalProgress(act().summary({ days: 7 }).today, settings.dailyGoals),
      examName: settings.examName || '',
      examDays: goals.examCountdown(settings.examDate),
    };
  });
  ipcMain.handle('activity:heartbeat', () => act().heartbeat());
  ipcMain.handle('activity:log', (e, ev = {}) => {
    if (!ev || !RENDERER_TYPES.has(ev.type)) return false;
    const { type, ...rest } = ev;
    delete rest.t; // 时间以主进程为准
    act().log(type, rest);
    return true;
  });
}

module.exports = { register };
