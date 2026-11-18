/**
 * 雅思口语模考 IPC（规划 2.2.2）
 * exam:new   ()                               → 抽好的一套题（{ placeholder, part1, part2, part3 }）
 * exam:score ({ reqId, exam, answers })       → { bands:{fc,lr,gra,p:null}, overall:null, assessedAvg, missing, comments, strengths, improve, betterAnswer, stats }
 *            answers: [{ part, question, text, seconds }]；取消用 ai:cancel
 */
const path = require('path');
const { loadBank, pickExam, scoreExam } = require('../lib/ielts');

function bankDirs() {
  const list = [];
  if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'exam'));
  list.push(path.join(__dirname, '..', '..', 'content', 'exam'));
  return list;
}

function register(ipcMain, ctx) {
  const dirs = ctx.examDirs || bankDirs();
  let bank = null;
  ipcMain.handle('exam:new', () => {
    try {
      bank = bank || loadBank(dirs);
      return pickExam(bank);
    } catch (err) {
      throw new Error(`NO_BANK|${err.message}`);
    }
  });
  ipcMain.handle('exam:score', async (e, { reqId, exam, answers } = {}) => {
    const ac = new AbortController();
    const id = String(reqId || Date.now());
    if (ctx.aiRunning) ctx.aiRunning.set(id, ac);
    try {
      const r = await scoreExam(ctx.getLlm(), exam, Array.isArray(answers) ? answers : [], { signal: ac.signal });
      if (ctx.onEvent) ctx.onEvent({ type: 'ai.exam', overall: r.overall, assessedAvg: r.assessedAvg });
      return r;
    } catch (err) {
      throw new Error(`${(err && err.code) || 'ERROR'}|${(err && err.message) || err}`);
    } finally {
      if (ctx.aiRunning) ctx.aiRunning.delete(id);
    }
  });
}

module.exports = { register };
