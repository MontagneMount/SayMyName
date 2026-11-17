// 3.2 网页版自检：用 Electron 当普通浏览器打开 dist-web/index.html（不加 preload，没有 window.api），
// 检查页面能渲染、走的是网页版实现、没有未捕获的错误；SHOT_DIR 有值时截图。输出一行 WEB_RESULT {json}。
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..', '..');
const errors = [];
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) errors.push(String(message).slice(0, 300));
  });
  win.webContents.on('render-process-gone', (_e, d) => errors.push('render gone: ' + d.reason));
  await win.loadFile(path.join(root, 'dist-web', 'index.html'));
  await new Promise((r) => setTimeout(r, 2500));
  const info = await win.webContents.executeJavaScript(`(async () => ({
    hasApi: typeof window.api !== 'undefined',
    rendered: document.querySelector('#root').children.length > 0,
    tabs: document.querySelectorAll('.tab').length,
    banner: !!document.querySelector('.web-banner'),
    text: document.body.innerText.slice(0, 200),
  }))()`);
  const out = {};
  if (process.env.SHOT_DIR) {
    for (const theme of ['light', 'dark']) {
      await win.webContents.executeJavaScript(`document.documentElement.dataset.theme = '${theme}'`);
      await new Promise((r) => setTimeout(r, 300));
      const img = await win.webContents.capturePage();
      const f = path.join(process.env.SHOT_DIR, `${theme}-web-entry.png`);
      fs.writeFileSync(f, img.toPNG());
      out[theme] = f;
    }
  }
  console.log('WEB_RESULT ' + JSON.stringify({ ...info, errors, shots: out }));
  app.exit(0);
});
