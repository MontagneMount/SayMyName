// 3.2 网页版识别可行性实测：浏览器里（Electron 当普通浏览器，不加 preload，WASM 后端）跑 transformers.js 的 Whisper，
// 量加载和单句识别耗时，决定网页版要不要做评分。用法：electron test/bench/web-asr/run.cjs [模型] [语言]
// 模型从 MS_MODEL_CACHE（默认 /tmp 下 bench 的缓存）读；不进 CI。
const { app, BrowserWindow } = require('electron');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..', '..', '..');
const models = process.env.MS_MODEL_CACHE || path.join(os.tmpdir(), 'ms-bench-models');
const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('run.cjs')) + 1);
const model = args[0] || 'Xenova/whisper-small';
const language = args[1] || 'japanese';
const audio = process.env.BENCH_AUDIO;
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const file = u.startsWith('/models/')
    ? path.join(models, u.slice(8))
    : path.join(root, u === '/' ? 'test/bench/web-asr/index.html' : u);
  if (!file.startsWith(root) && !file.startsWith(models)) return res.writeHead(403).end();
  fs.readFile(file, (err, buf) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    });
    res.end(buf);
  });
});

app.whenReady().then(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const raw = execFileSync(require('ffmpeg-static'), [
    '-v',
    'error',
    '-i',
    audio,
    '-ac',
    '1',
    '-ar',
    '16000',
    '-f',
    'f32le',
    '-',
  ]);
  const samples = Array.from(new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4)));
  const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, sandbox: true } });
  win.webContents.on(
    'console-message',
    (_e, level, msg) => level >= 2 && console.log('[page]', String(msg).slice(0, 300)),
  );
  await win.loadURL(`http://127.0.0.1:${port}/`);
  for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript('!!window.__ready')); i++)
    await new Promise((r) => setTimeout(r, 100));
  try {
    const r = await win.webContents.executeJavaScript(
      `window.__run(${JSON.stringify(model)}, ${JSON.stringify(samples)}, ${JSON.stringify(language)})`,
    );
    console.log('WEB_ASR ' + JSON.stringify({ model, seconds: samples.length / 16000, cpus: os.cpus().length, ...r }));
  } catch (e) {
    console.log('WEB_ASR_ERROR ' + e.message);
  }
  server.close();
  app.exit(0);
});
