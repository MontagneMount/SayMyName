// 3.2 网页版音色下拉在真实浏览器里的样子：用本机 Edge / Chrome（无头）打开 dist-web，粘贴一段英语、
// 读出音色下拉里的选项（系统语音），把下拉展开后截图。只在有浏览器的机器上手动跑：
//   node test/web/edge-voices.cjs [输出目录]
// 输出一行 EDGE_VOICES {json}
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const root = path.join(__dirname, '..', '..');
const outDir = process.argv[2] || path.join(os.tmpdir(), 'ms-edge-voices');
// 第二个参数 ja：粘贴一段日语（粘贴框里选学习语言「日语」），看日语素材在网页版的样子
const LANG = process.argv[3] === 'ja' ? 'ja' : 'en';
const SAMPLE =
  LANG === 'ja'
    ? '「明日は晴れるかな？」と友達が言いました。毎日少しずつ練習するのが大切です。'
    : 'I like tea. Do you like coffee? Yes, I do.';
const CANDIDATES = [
  process.env.BROWSER,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const exe = CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error('没找到 Edge / Chrome');
  const port = 9300 + Math.floor(Math.random() * 500);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-edge-'));
  const url = 'file:///' + path.join(root, 'dist-web', 'index.html').replace(/\\/g, '/').replace(/^\//, '');
  const proc = spawn(
    exe,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      '--headless=new',
      '--window-size=1280,820',
      '--no-first-run',
      '--allow-file-access-from-files',
      url,
    ],
    { stdio: 'ignore' },
  );
  try {
    let target = null;
    for (let i = 0; i < 50 && !target; i++) {
      await sleep(300);
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        target = list.find((t) => t.type === 'page');
      } catch (_) {}
    }
    if (!target) throw new Error('连不上浏览器调试端口');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r, j) => {
      ws.once('open', r);
      ws.once('error', j);
    });
    let id = 0;
    const pending = new Map();
    ws.on('message', (m) => {
      const d = JSON.parse(m);
      if (d.id && pending.has(d.id)) {
        pending.get(d.id)(d);
        pending.delete(d.id);
      }
    });
    const send = (method, params = {}) =>
      new Promise((r) => {
        const i = ++id;
        pending.set(i, r);
        ws.send(JSON.stringify({ id: i, method, params }));
      });
    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result && r.result.exceptionDetails)
        throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
    await sleep(2500);
    const res = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const sys = await new Promise((r) => { const v = speechSynthesis.getVoices(); if (v.length) return r(v); speechSynthesis.addEventListener('voiceschanged', () => r(speechSynthesis.getVoices()), { once: true }); setTimeout(() => r(speechSynthesis.getVoices()), 3000); });
      const skip = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '跳过');
      if (skip) { skip.click(); await sleep(300); }
      const btn = [...document.querySelectorAll('.btn')].find((b) => b.textContent.includes('粘贴文本'));
      btn.click();
      for (let i = 0; i < 20 && !document.querySelector('.modal-textarea'); i++) await sleep(100);
      if (${JSON.stringify(LANG)} === 'ja') {
        const ls = document.querySelector('.paste-lang');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(ls, 'ja');
        ls.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(200);
      }
      const ta = document.querySelector('.modal-textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(SAMPLE)});
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(100);
      [...document.querySelectorAll('.modal-foot .btn.primary')].find((b) => b.textContent.includes('导入')).click();
      for (let i = 0; i < 50 && !document.querySelector('.sentence-row'); i++) await sleep(100);
      for (let i = 0; i < 40 && !(document.querySelector('.voice-select') && document.querySelectorAll('.voice-select option').length > 1); i++) await sleep(100);
      const sel = document.querySelector('.voice-select');
      const opts = sel ? [...sel.querySelectorAll('option')].map((o) => o.textContent) : [];
      if (sel) { sel.size = Math.min(10, opts.length + sel.querySelectorAll('optgroup').length); sel.style.height = 'auto'; sel.style.position = 'relative'; sel.style.zIndex = 5; }
      const page = {
        rows: [...document.querySelectorAll('.sentence-row .row-en')].map((r) => r.textContent),
        modes: [...document.querySelectorAll('.mode-btn')].map((b) => b.textContent),
        buttons: [...document.querySelectorAll('.toolbar-actions .btn')].map((b) => b.textContent.trim()),
      };
      return { page, ua: navigator.userAgent, system: sys.map((v) => v.name + ' (' + v.lang + (v.localService ? '' : ', online') + ')'), opts };
    })()`);
    fs.mkdirSync(outDir, { recursive: true });
    const shots = {};
    for (const theme of ['light', 'dark']) {
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      await sleep(300);
      const r = await send('Page.captureScreenshot', { format: 'png' });
      const f = path.join(outDir, `${theme}-web-voices-edge${LANG === 'ja' ? '-ja' : ''}.png`);
      fs.writeFileSync(f, Buffer.from(r.result.data, 'base64'));
      shots[theme] = f;
    }
    console.log('EDGE_VOICES ' + JSON.stringify({ ...res, shots }));
    ws.close();
  } finally {
    proc.kill();
  }
}
main().catch((e) => {
  console.log('EDGE_VOICES ' + JSON.stringify({ error: e.message }));
  process.exitCode = 1;
});
