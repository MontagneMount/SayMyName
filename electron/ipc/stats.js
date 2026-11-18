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
const path = require('path');
const { readJson, writeJsonAtomic } = require('../lib/jsonfile');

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
  // 2.4.4 成就徽章：规则在 content/badges.json（界面计算），这里只记已解锁的 id 和时间
  const badgeFile = () => path.join(ctx.getDirs().base, 'badges.json');
  ipcMain.handle('badges:get', () => (readJson(badgeFile(), null) || {}).unlocked || {});
  ipcMain.handle('badges:unlock', (e, ids = []) => {
    const data = readJson(badgeFile(), null) || { version: 1, unlocked: {} };
    data.unlocked = data.unlocked || {};
    const now = new Date().toISOString();
    const added = [];
    for (const id of Array.isArray(ids) ? ids : []) {
      if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id) || data.unlocked[id]) continue;
      data.unlocked[id] = now;
      added.push(id);
    }
    if (added.length) writeJsonAtomic(badgeFile(), data);
    return { unlocked: data.unlocked, added };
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
