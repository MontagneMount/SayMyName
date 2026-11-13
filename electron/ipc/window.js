/**
 * 窗口控制相关 IPC（window:*）。
 * 约定 E：新功能的 IPC 按模块放在 electron/ipc/<模块>.js，导出 register(ipcMain, ctx)，
 * 由 electron/main.js 的 registerIpc() 统一调用。ctx 里放 getter，避免模块之间直接共享可变变量。
 */

/** @param {import('electron').IpcMain} ipcMain @param {{ getWin: () => import('electron').BrowserWindow | null }} ctx */
function register(ipcMain, { getWin }) {
  ipcMain.handle('window:minimize', () => {
    const win = getWin();
    if (win) win.minimize();
    return true;
  });
  ipcMain.handle('window:toggleMax', () => {
    const win = getWin();
    if (!win) return false;
    try {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } catch (_) {}
    return true;
  });
  ipcMain.handle('window:close', () => {
    const win = getWin();
    if (win) win.close();
    return true;
  });
  // 窗口用的是 titleBarStyle: 'hidden' 且没有 titleBarOverlay，系统按钮由页面自己画，
  // 所以标题栏配色目前不需要主进程处理；保留这个通道，渲染进程调用时不报错。
  ipcMain.handle('window:titlebar', () => true);
}

module.exports = { register };
