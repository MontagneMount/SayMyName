/** 背词题型 IPC（规划 2.3.2）：quiz:distractors → { forms, distractors }，ECDICT 在主进程所以放这里 */
const { distractorsFor } = require('../lib/quizpool');

function register(ipcMain, ctx) {
  ipcMain.handle('quiz:distractors', (e, { word, n = 3 } = {}) => {
    const bank = ctx.getVocab && ctx.getVocab() ? ctx.getVocab().all() : {};
    return distractorsFor(word, bank, { n });
  });
}

module.exports = { register };
