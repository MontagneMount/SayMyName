/** 按模块注册 IPC。新增模块时在这里加一行。 */
const windowIpc = require('./window');
const wordlistIpc = require('./wordlist');
const srsIpc = require('./srs');
const quizIpc = require('./quiz');

/** 返回各模块对外暴露的函数（比如 srs.applyReview 给 vocab:mark 复用） */
function registerModules(ipcMain, ctx) {
  windowIpc.register(ipcMain, ctx);
  const srs = srsIpc.register(ipcMain, ctx);
  wordlistIpc.register(ipcMain, { ...ctx, isMastered: require('../lib/srs').isMastered });
  quizIpc.register(ipcMain, ctx);
  return { srs };
}

module.exports = { registerModules };
