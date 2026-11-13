/** 背词题型 IPC（规划 2.3.2）：quiz:distractors → { forms, distractors, zh }，ECDICT 在主进程所以放这里 */
const { distractorsFor } = require('../lib/quizpool');
const ecdict = require('../lib/ecdict');

function register(ipcMain, ctx) {
  ipcMain.handle('quiz:distractors', (e, { word, n = 3 } = {}) => {
    const bank = ctx.getVocab && ctx.getVocab() ? ctx.getVocab().all() : {};
    const r = distractorsFor(word, bank, { n });
    // 题干要用的中文：生词本里有就用生词本的，否则查本地 ECDICT（不联网，出题要快）
    const mine = bank[String(word || '').toLowerCase()];
    const local = ecdict.lookup(word);
    return { ...r, zh: (mine && mine.zh) || (local && local.zh) || '' };
  });
}

module.exports = { register };
