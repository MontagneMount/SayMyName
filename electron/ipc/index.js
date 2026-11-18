/** 按模块注册 IPC。新增模块时在这里加一行。 */
const windowIpc = require('./window');
const wordlistIpc = require('./wordlist');
const srsIpc = require('./srs');
const quizIpc = require('./quiz');
const statsIpc = require('./stats');
const libraryIpc = require('./library');
const llmIpc = require('./llm');
const aiIpc = require('./ai');
const correctIpc = require('./correct');
const chatIpc = require('./chat');
const examIpc = require('./exam');
const retellIpc = require('./retell');
const generateIpc = require('./generate');
const pronIpc = require('./pron');
const mistakesIpc = require('./mistakes');
const mywordsIpc = require('./mywords');
const practiceIpc = require('./practice');

/** 返回各模块对外暴露的函数（比如 srs.applyReview 给 vocab:mark 复用） */
function registerModules(ipcMain, ctx) {
  windowIpc.register(ipcMain, ctx);
  const srs = srsIpc.register(ipcMain, ctx);
  wordlistIpc.register(ipcMain, { ...ctx, isMastered: require('../lib/srs').isMastered });
  quizIpc.register(ipcMain, ctx);
  statsIpc.register(ipcMain, ctx);
  mistakesIpc.register(ipcMain, ctx);
  mywordsIpc.register(ipcMain, ctx);
  practiceIpc.register(ipcMain, ctx);
  libraryIpc.register(ipcMain, ctx);
  llmIpc.register(ipcMain, ctx);
  // AI 功能共用一张进行中请求表，ai:cancel 能取消任何一种
  const aiCtx = { ...ctx, aiRunning: new Map() };
  aiIpc.register(ipcMain, aiCtx);
  correctIpc.register(ipcMain, aiCtx);
  chatIpc.register(ipcMain, aiCtx);
  examIpc.register(ipcMain, aiCtx);
  retellIpc.register(ipcMain, aiCtx);
  generateIpc.register(ipcMain, aiCtx);
  pronIpc.register(ipcMain, aiCtx);
  return { srs };
}

module.exports = { registerModules };
