/** 按模块注册 IPC。新增模块时在这里加一行。 */
const windowIpc = require('./window');
const wordlistIpc = require('./wordlist');

function registerModules(ipcMain, ctx) {
  windowIpc.register(ipcMain, ctx);
  wordlistIpc.register(ipcMain, ctx);
}

module.exports = { registerModules };
