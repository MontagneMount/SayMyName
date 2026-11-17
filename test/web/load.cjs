// 3.2 网页版自检：用 Electron 当普通浏览器打开 dist-web/index.html（不加 preload，没有 window.api），
// 检查页面能渲染、走的是网页版实现、没有未捕获的错误；SHOT_DIR 有值时截图。输出一行 WEB_RESULT {json}。
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..', '..');
// 假麦克风：网页版跟读录音不弹权限框
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
const errors = [];
// 每次用全新的浏览器数据目录，IndexedDB 不带上一次的素材
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'ms-web-')));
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
  // 3.2 粘贴导入：走网页版界面导入一段文字 → 素材列表出现 → 刷新页面后还在（IndexedDB）
  const paste = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const btn = [...document.querySelectorAll('.btn')].find((b) => b.textContent.includes('粘贴文本'));
    if (!btn) return { ok: false, why: 'no paste button' };
    btn.click();
    for (let i = 0; i < 20 && !document.querySelector('.modal-textarea'); i++) await sleep(100);
    const ta = document.querySelector('.modal-textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'I like tea. Do you like coffee? Yes, I do.');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(100);
    [...document.querySelectorAll('.modal-foot .btn.primary')].find((b) => b.textContent.includes('导入')).click();
    for (let i = 0; i < 50 && !document.querySelector('.lib-item'); i++) await sleep(100);
    return { ok: true, items: document.querySelectorAll('.lib-item').length };
  })()`);
  await win.webContents.reload();
  await new Promise((r) => setTimeout(r, 2000));
  paste.afterReload = await win.webContents.executeJavaScript(`document.querySelectorAll('.lib-item').length`);
  info.paste = paste;
  // 3.2 网页版跟读：点句子播放 → 浏览器朗读；点麦克风 → 先听（朗读）后录 → 再点停止 → 回放自己的录音（不评分）
  info.practice = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const row = document.querySelector('.sentence-row');
    if (!row) return { ok: false, why: 'no sentence row' };
    row.querySelector('button[title="播放这一句"]').click();
    await sleep(300);
    const spoke = window.__msSpeechLast ? window.__msSpeechLast.text : '';
    row.querySelector('.icon-btn.rec').click();
    for (let i = 0; i < 100 && !document.querySelector('.rec-timer, .recording, .is-recording'); i++) await sleep(100);
    await sleep(1500);
    document.querySelector('.sentence-row .icon-btn.rec').click();
    for (let i = 0; i < 50 && !window.__msLastRec; i++) await sleep(100);
    const sel = document.querySelector('.voice-select');
    const voiceOpts = sel ? [...sel.querySelectorAll('option')].map((o) => o.textContent) : [];
    return { ok: true, spoke, recBytes: window.__msLastRec ? window.__msLastRec.bytes : 0, voiceOpts };
  })()`);
  // 录音存在浏览器里：刷新后选中这句还能「听我的录音」
  await win.webContents.reload();
  await new Promise((r) => setTimeout(r, 2000));
  info.practice.recAfterReload = await win.webContents.executeJavaScript(`(async () => {
    const it = document.querySelector('.lib-item');
    if (it) it.click();
    for (let i = 0; i < 30 && !document.querySelector('.web-rec-play'); i++) await new Promise((r) => setTimeout(r, 100));
    return !!document.querySelector('.web-rec-play');
  })()`);
  const out = {};
  if (process.env.SHOT_DIR) {
    fs.mkdirSync(process.env.SHOT_DIR, { recursive: true });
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
