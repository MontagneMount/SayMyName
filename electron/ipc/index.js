/** 按模块注册 IPC。新增模块时在这里加一行。 */
const windowIpc = require('./window');
const wordlistIpc = require('./wordlist');
const srsIpc = require('./srs');
const quizIpc = require('./quiz');
const statsIpc = require('./stats');
const libraryIpc = require('./library');
const llmIpc = require('./llm');
const aiIpc = require('./ai');

/** 返回各模块对外暴露的函数（比如 srs.applyReview 给 vocab:mark 复用） */
function registerModules(ipcMain, ctx) {
  windowIpc.register(ipcMain, ctx);
  const srs = srsIpc.register(ipcMain, ctx);
  wordlistIpc.register(ipcMain, { ...ctx, isMastered: require('../lib/srs').isMastered });
  quizIpc.register(ipcMain, ctx);
  statsIpc.register(ipcMain, ctx);
  libraryIpc.register(ipcMain, ctx);
  llmIpc.register(ipcMain, ctx);
  aiIpc.register(ipcMain, ctx);
  return { srs };
}

module.exports = { registerModules };
