const { app, BrowserWindow, Menu, ipcMain, dialog, shell, protocol, safeStorage, Notification, globalShortcut, net } = require('electron');
const sources = require('./lib/sources');
const path = require('path');
const fs = require('fs');

const BRAND = require('./brand');
const { PROTOCOL, parseProtocolUrl, protocolArg } = require('./lib/protocol');
const { checkPublicUrl } = require('./lib/netGuard');
const { createGuardFetch } = require('./lib/guardFetch');
// 打包后的 package.json 里没有 build 字段（electron-builder 会去掉），不能在运行时读 build.appId
const APP_ID = 'com.shadowing.studio';
const { ensureDirs } = require('./lib/paths');
const { createStore } = require('./lib/store');
const { importFile, importText, importUrl, readPdf, readDocx, clipDoc } = require('./lib/import');
const { asrModelFor, asrLanguageFor, voiceFor } = require('./lib/lang');
const { parseRange } = require('./lib/clip');
const backup = require('./lib/backup');
const { mergeBackup } = require('./lib/backupMerge');
const storage = require('./lib/storage');
const globalKeys = require('./lib/globalKeys');
const { createQueue } = require('./lib/queue');
const queueStore = require('./lib/queueStore');
const MEDIA_EXT = /\.(mp3|wav|m4a|aac|flac|ogg|mp4|mov|mkv|webm|avi)$/i;
const { translateTexts } = require('./lib/translate');
const { createSecrets } = require('./lib/secrets');
const { describeModels } = require('./lib/asrModels');
const { createLlm, migrateLegacy } = require('./lib/llm');
const tts = require('./lib/tts');
const { scoreReading } = require('./lib/score');
const { annotate: annotatePron } = require('./lib/pron/annotate');
const { scoreRecording: scorePhonemes } = require('./lib/pron/scorer');
const { exportMp3, buildSrt, buildLrc, writeText } = require('./lib/export');
const ff = require('./lib/ffmpeg');
const { transcribe, warm: warmAsr, stopWorker: stopAsr, workerStats: asrStats, phonemeLogits } = require('./lib/asr');
const { rankWords, wordFamily, mnemonic } = require('./lib/vocab');
const dict = require('./lib/dict');
const { createVocab } = require('./lib/vocabstore');
const { removeDocFiles } = require('./lib/cleanup');
const { registerModules } = require('./ipc');
const { parseWordList } = require('./lib/wordimport');
const { createHistory, migrateStore, reconcileSegments, lastRecOf } = require('./lib/history');
const { createMyWords } = require('./lib/mywords');
const anki = require('./lib/anki');
const { analyzePauses } = require('./lib/pace');
const { createActivity, backfill } = require('./lib/activity');
const { goalProgress, markReached } = require('./lib/goals');
const { createReminder } = require('./lib/reminder');
const packs = require('./lib/packs');
const { seedDemo } = require('./lib/demo');
const { readMarker } = require('./lib/dataDir');

// ---------------------------------------------------------------- 基础
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true },
  },
]);

const MIME = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.m4v': 'video/mp4', '.mov': 'video/mp4',
};

function decodePath(s) {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(b, 'base64').toString('utf8');
}

/** media:// 协议：支持 Range，音频才能精确跳转到某一句 */
async function handleMedia(request) {
  try {
    const u = new URL(request.url);
    const b64 = u.pathname.replace(/^\/+/, '');
    const filePath = decodePath(b64);
    if (!filePath || !fs.existsSync(filePath)) {
      return new Response('not found', { status: 404 });
    }
    const size = fs.statSync(filePath).size;
    const mime = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    const range = request.headers.get('range');
    const { Readable } = require('stream');

    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? parseInt(m[1], 10) : 0;
      let end = m && m[2] ? parseInt(m[2], 10) : size - 1;
      if (Number.isNaN(start) || start >= size) {
        return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      }
      end = Math.min(end, size - 1);
      const stream = fs.createReadStream(filePath, { start, end });
      return new Response(Readable.toWeb(stream), {
        status: 206,
        headers: {
          'Content-Type': mime,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Accept-Ranges': 'bytes',
        },
      });
    }

    const stream = fs.createReadStream(filePath);
    return new Response(Readable.toWeb(stream), {
      status: 200,
      headers: { 'Content-Type': mime, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' },
    });
  } catch (e) {
    return new Response('error: ' + e.message, { status: 500 });
  }
}

// ---------------------------------------------------------------- 窗口
/**
 * 彻底去掉标题栏菜单（File / Edit / View / Window / Help），
 * 同时手动兜住复制 / 粘贴 / 剪切 / 全选快捷键，保证输入框照常能用。
 */
function installNoMenu() {
  Menu.setApplicationMenu(null);
  app.on('browser-window-created', (_e, w) => {
    w.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const mod = process.platform === 'darwin' ? input.meta : input.control;
      if (!mod || input.alt) return;
      const key = String(input.key || '').toLowerCase();
      const cmd = { c: 'copy', v: 'paste', x: 'cut', a: 'selectAll' }[key];
      if (!cmd) return;
      try {
        w.webContents[cmd]();
        event.preventDefault();
      } catch (_) {}
    });
  });
}

let win = null;
let store = null;
let dirs = null;
let vocab = null;
let modules = {};
let history = null;
let activity = null;
let mywords = null; // 1.2.4 我的难词
let secrets = null;
let llm = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#f7f8fa',
    title: BRAND.name,
    icon: path.join(__dirname, '..', 'resources', 'icon.png'),
    // 去掉系统标题栏里的 Electron 图标和标题，只保留右侧三个系统按钮
    titleBarStyle: 'hidden',
    show: false,
    autoHideMenuBar: true,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => win.show());

  const devUrl = process.env.VITE_DEV_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
  // 标题栏菜单彻底不显示（Alt 也不会弹出）
  win.webContents.on('did-finish-load', () => win.setMenuBarVisibility(false));
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // 开发/自检时把渲染进程日志转到终端
  if (process.env.ELECTRON_DEBUG || process.env.SMOKE_TEST) {
    win.webContents.on('console-message', (...args) => {
      const msg = args.find((a) => typeof a === 'string' && a.length > 0);
      console.log('[renderer]', args[2] || args[1] || msg);
    });
    win.webContents.on('did-finish-load', async () => {
      console.log('SMOKE_OK: renderer loaded');
      if (process.env.SMOKE_OPEN) pendingOpen = pendingOpen.concat([process.env.SMOKE_OPEN]);
      if (process.env.SMOKE_JS) {
        try {
          const r = await win.webContents.executeJavaScript(process.env.SMOKE_JS);
          console.log('SMOKE_JS_RESULT', JSON.stringify(r));
        } catch (e) {
          console.log('SMOKE_JS_ERROR', e.message);
        }
      }
      if (process.env.SMOKE_SCRIPT) {
        // 主进程侧的界面自检脚本：可以分步执行渲染进程 JS 并截图（见 test/ui/theme-shots.cjs）
        try {
          const run = require(path.resolve(process.env.SMOKE_SCRIPT));
          win.webContents.setBackgroundThrottling(false);
          const capture = async (file) => {
            // 窗口被别的窗口挡住时 Chromium 可能不重绘，capturePage 会拿到上一帧：先强制重绘并等两帧
            win.webContents.invalidate();
            await win.webContents.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))');
            await new Promise((r) => setTimeout(r, 120));
            const img = await win.webContents.capturePage();
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, img.toPNG());
            return file;
          };
          const r = await run({ win, capture, eval: (js) => win.webContents.executeJavaScript(js) });
          console.log('SMOKE_SCRIPT_RESULT', JSON.stringify(r));
        } catch (e) {
          console.log('SMOKE_SCRIPT_ERROR', e && e.stack ? e.stack : String(e));
        }
        setTimeout(() => app.quit(), 500);
        return;
      }
      if (process.env.SMOKE_SHOT) {
        if (process.env.SMOKE_VIEW) {
          const tabs = { spelling: 1, settings: 2 };
          const i = tabs[process.env.SMOKE_VIEW];
          if (i != null) {
            await win.webContents.executeJavaScript(
              `document.querySelectorAll('.tab')[${i}] && document.querySelectorAll('.tab')[${i}].click()`
            );
            await new Promise((r) => setTimeout(r, 1800));
          }
        }
        await new Promise((r) => setTimeout(r, 900));
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(process.env.SMOKE_SHOT, img.toPNG());
          console.log('SMOKE_SHOT saved', process.env.SMOKE_SHOT);
        } catch (e) {
          console.error('SMOKE_SHOT failed', e.message);
        }
      }
      if (process.env.SMOKE_TEST) setTimeout(() => app.quit(), process.env.SMOKE_SHOT ? 2500 : 7000);
    });
  }
}

// ---------------------------------------------------------------- 2.5.4 处理队列
let saveQueue = () => {}; // 2.5.4 在 registerIpc 里接上 queue.json 持久化
let flushQueue = () => {}; // 退出时同步写 queue.json
const queue = createQueue({
  limits: { asr: 1, net: 3, cpu: 2, translate: 2, tts: 2 },
  onChange: (jobs) => {
    send('progress', { scope: 'queue', type: 'queue', jobs });
    saveQueue();
  },
});

// ---------------------------------------------------------------- 2.6.1 迷你窗 + 全局快捷键
let mini = null;
let lastMiniState = null;
function toggleMini(force) {
  const want = force == null ? !(mini && !mini.isDestroyed()) : !!force;
  if (!want) {
    if (mini && !mini.isDestroyed()) mini.close();
    mini = null;
    return false;
  }
  if (mini && !mini.isDestroyed()) {
    mini.show();
    return true;
  }
  const s = (store && store.getSettings()) || {};
  mini = new BrowserWindow({
    width: 440,
    height: 132,
    minWidth: 360,
    minHeight: 110,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    show: false,
    backgroundColor: s.theme === 'dark' ? '#111819' : '#ffffff',
    title: BRAND.name + ' 迷你窗',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, spellcheck: false },
  });
  mini.setAlwaysOnTop(true, 'floating');
  mini.setOpacity(Math.max(0.4, Math.min(1, Number(s.miniOpacity) || 0.95)));
  mini.once('ready-to-show', () => mini && mini.showInactive());
  mini.on('closed', () => {
    mini = null;
    send('remote', { cmd: 'mini-closed' });
  });
  const devUrl = process.env.VITE_DEV_URL;
  if (devUrl) mini.loadURL(devUrl + (devUrl.includes('?') ? '&' : '?') + 'mode=mini');
  else mini.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { query: { mode: 'mini' } });
  return true;
}
function applyGlobalKeys() {
  const s = (store && store.getSettings()) || {};
  globalShortcut.unregisterAll();
  if (!s.globalHotkeysEnabled) return { enabled: false, ok: [], failed: [] };
  const map = globalKeys.resolveGlobal((s.hotkeys && s.hotkeys.global) || {});
  const r = globalKeys.registerAll(globalShortcut, map, (action) => {
    if (action === 'mini') toggleMini();
    else send('remote', { cmd: action, from: 'global' });
  });
  return { enabled: true, ...r };
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

/** 随安装包内置的识别模型（存在则完全不联网） */
/** 安装包自带的 yt-dlp.exe（B 站/YouTube 链接导入用） */
function bundledYtdlp() {
  const candidates = [
    path.join(process.resourcesPath || '', 'bin', 'yt-dlp.exe'),
    path.join(__dirname, '..', 'resources', 'bin', 'yt-dlp.exe'),
  ];
  for (const p of candidates) {
    try { if (p && fs.existsSync(p)) return p; } catch (_) {}
  }
  return '';
}

function modelRoots() {
  const out = [];
  const add = (p) => { try { if (p && fs.existsSync(p) && !out.includes(p)) out.push(p); } catch (_) {} };
  add(path.join(process.resourcesPath || '', 'models'));
  add(path.join(__dirname, '..', 'resources', 'models'));
  if (dirs && dirs.base) add(path.join(dirs.base, 'models'));
  return out;
}

/** 随包内置的模型根目录（存在任意一个可用模型即可离线） */
function bundledModels() {
  for (const root of modelRoots()) {
    try {
      if (root.includes('userdata')) continue;
      const x = path.join(root, 'Xenova');
      if (fs.existsSync(x) && fs.readdirSync(x).some((n) => fs.existsSync(path.join(x, n, 'config.json'))) ) return root;
    } catch (_) {}
  }
  return null;
}

/** 某模型是否在本地（内置或用户放进 userdata/models） */
function modelLocalDir(model) {
  for (const root of modelRoots()) {
    try {
      if (fs.existsSync(path.join(root, model, 'config.json'))) return root;
    } catch (_) {}
  }
  return '';
}

/** 扫描内置目录与 userdata/models，供设置页选择（审查 2026-11-17：只有安装包里真有的才标内置） */
function listAsrModels() {
  const found = [];
  const userRoot = dirs && dirs.base ? path.resolve(path.join(dirs.base, 'models')) : '';
  const sizeOf = (p) => {
    let size = 0;
    try {
      const walk = (q) => {
        for (const f of fs.readdirSync(q, { withFileTypes: true })) {
          const x = path.join(q, f.name);
          if (f.isDirectory()) walk(x); else size += fs.statSync(x).size;
        }
      };
      walk(p);
    } catch (_) {}
    return size;
  };
  for (const root of modelRoots()) {
    const kind = path.resolve(root) === userRoot ? 'user' : 'bundle';
    const xen = path.join(root, 'Xenova');
    if (fs.existsSync(xen)) {
      for (const n of fs.readdirSync(xen)) {
        if (fs.existsSync(path.join(xen, n, 'config.json'))) found.push({ id: 'Xenova/' + n, name: n, size: sizeOf(path.join(xen, n)), root: kind });
      }
    }
    // 也允许直接把模型文件夹放在 models 根目录
    try {
      for (const n of fs.readdirSync(root)) {
        if (n === 'Xenova') continue;
        if (fs.existsSync(path.join(root, n, 'config.json'))) found.push({ id: n, name: n, size: sizeOf(path.join(root, n)), root: kind });
      }
    } catch (_) {}
  }
  return describeModels(found);
}

function progress(scope, p) {
  send('progress', { scope, ...p });
}

// 1.1.6：双击素材包打开。命令行里带的素材包路径先记下，窗口加载好再交给渲染进程导入
const PACK_EXT = '.' + (BRAND.packExt || 'mspack');
const packArgs = (argv) => (argv || []).filter((a) => typeof a === 'string' && a.toLowerCase().endsWith(PACK_EXT) && fs.existsSync(a));
let pendingOpen = packArgs(process.argv);
// 3.3 浏览器插件：mshadow://import?url=… 先解析，交给界面弹确认框；窗口还没好时先存着
let pendingProtocol = [];
const protocolUrls = new Set(); // 从插件来的链接：导入前再查域名解析和跳转（审查 2026-11-17）
function handleProtocol(raw) {
  if (!raw) return null;
  const req = parseProtocolUrl(raw);
  if (!req) {
    console.warn('[protocol] 忽略不合法的链接');
    return null;
  }
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
  protocolUrls.add(req.url);
  if (win && !win.webContents.isLoading()) win.webContents.send('protocol-import', req);
  else pendingProtocol.push(req);
  return req;
}
{
  const a0 = protocolArg(process.argv);
  if (a0) {
    const r0 = parseProtocolUrl(a0);
    if (r0) {
      pendingProtocol.push(r0);
      protocolUrls.add(r0.url);
    }
  }
}
// 只在安装版里注册协议（开发时注册会把系统里的协议指向开发用的 electron.exe）
if (app.isPackaged && !process.env.SMOKE_TEST && !process.env.SMOKE_SCRIPT) {
  try {
    app.setAsDefaultProtocolClient(PROTOCOL);
  } catch (_) {}
}
app.on('open-url', (e, u) => {
  e.preventDefault();
  handleProtocol(u);
});
function sendOpenFiles(files) {
  if (!files.length) return;
  if (win && !win.webContents.isLoading()) win.webContents.send('open-files', files);
  else pendingOpen = pendingOpen.concat(files);
}
// 只允许开一个窗口：再次双击素材包时交给已打开的窗口（自检/测试时不加锁，免得和正在用的软件互相影响）
if (!process.env.SMOKE_TEST && !process.env.SMOKE_SCRIPT && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (e, argv) => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    sendOpenFiles(packArgs(argv));
    handleProtocol(protocolArg(argv));
  });
}

// 界面自检时窗口可能被挡住，关掉 Windows 原生遮挡检测，保证截图是当前画面
if (process.env.SMOKE_SCRIPT) {
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  // 界面自检：用假的麦克风（Chromium 自带的测试音），不弹权限框
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
}

app.whenReady().then(() => {
  installNoMenu();
  dirs = ensureDirs();
  store = createStore(dirs.store);
  vocab = createVocab(path.join(dirs.base, 'vocab.json'));
  // 2.1.5 / F4：录音明细从 store.json 挪到 recordings/<docId>/index.json（迁移前自动备份 store.json）
  history = createHistory(dirs.rec);
  try {
    const m = migrateStore(store.rawState(), history, { storePath: dirs.store, version: app.getVersion() });
    if (m.migrated || store.rawState().schemaVersion === 2) store.flush();
    if (m.migrated) console.log(`[history] 已迁移 ${m.migrated} 条跟读记录（${m.docs} 篇素材），备份：${m.backup}`);
  } catch (err) {
    console.error('[history] 迁移失败，保留原数据：', err && err.message);
  }
  // 2.2.5 / F3：AI 模型服务；老版本 settings.llm 里的明文 Key 挪进加密的 secrets.json
  secrets = createSecrets(dirs.secrets || path.join(dirs.base, 'secrets.json'), { safeStorage });
  try {
    const patch = migrateLegacy(store.getSettings(), secrets);
    if (patch) store.setSettings(patch);
  } catch (err) {
    console.error('[llm] 迁移旧设置失败：', err && err.message);
  }
  try {
    // 审查 2026-11-17：没有绑定地址的老 Key 绑到当前地址（必须在任何恢复备份之前）
    secrets.bindLegacy(store.getSettings().llmProviders || []);
  } catch (err) {
    console.error('[llm] 绑定 Key 失败：', err && err.message);
  }
  llm = createLlm({
    getSettings: () => store.getSettings(),
    secrets,
    usageFile: dirs.llmUsage || path.join(dirs.base, 'llm-usage.json'),
    // Q8：今天的 AI 用量超过设置的提醒阈值时提示一次（不拦截请求）
    onUsageAlert: (a) => progress('llm', { type: 'llm-usage-alert', ...a }),
  });
  // 2.4.1 / F2：学习活动日志；第一次启动时把已有跟读历史回填成事件
  activity = createActivity(dirs.activity || path.join(dirs.base, 'activity'));
  try {
    const n = backfill(activity, { docs: store.getDocs(), historyAll: (id) => history.all(id) });
    if (n) console.log(`[activity] 已回填 ${n} 条跟读记录`);
  } catch (err) {
    console.error('[activity] 回填失败：', err && err.message);
  }
  // Q5 / Q60：第一次启动（还没有任何素材）自动导入一篇带配音的示范素材，新手引导里马上能播放；只做一次
  const seedDemoNow = (force = false) =>
    seedDemo({
      getSettings: () => store.getSettings(),
      setSettings: (p) => store.setSettings(p),
      getDocs: () => store.getDocs(),
      onImported: (doc) => {
        store.upsertDoc(doc);
        activity.log('doc.import', { docId: doc.id, sourceType: 'pack', packId: doc.pack && doc.pack.id });
      },
      dirs,
      force,
    });
  if (!process.env.SMOKE_TEST && !process.env.SMOKE_SCRIPT) {
    try {
      const r = seedDemoNow();
      if (r.seeded) console.log('[demo] 已导入示范素材');
    } catch (err) {
      console.error('[demo] 导入示范素材失败：', err && err.message);
    }
  } else global.__smokeSeedDemo = () => seedDemoNow(true);
  // 2.4.3：活动汇总一有变化就推送今日目标进度；当天第一次全部达成时带 reachedNow，界面弹一次提示
  activity.onUpdate((today) => {
    const p = goalProgress(today, store.getSettings().dailyGoals);
    const st = activity.state();
    st.meta = st.meta || {};
    const reachedNow = markReached(st.meta, p);
    if (reachedNow) activity.touch();
    progress('goals', { type: 'goal-progress', ...p, reachedNow });
  });
  // 2.4.6 桌面提醒：每分钟检查一次，到点且今天目标还没达成时弹系统通知，点通知打开应用进学习统计
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID); // 不设的话 Windows 不显示通知
  const goalDoneNow = () => goalProgress(activity.summary({ days: 7 }).today, store.getSettings().dailyGoals).done;
  const showReminder = (t) => {
    if (!Notification.isSupported()) return false;
    const p = goalProgress(activity.summary({ days: 7 }).today, store.getSettings().dailyGoals);
    const left = p.items.filter((x) => !x.done).map((x) => `${x.label}还差 ${x.target - x.value} ${x.unit}`);
    const n = new Notification({ title: `${BRAND.name}：该练英语了${t ? `（${t}）` : ''}`, body: left.length ? '今日目标：' + left.join('，') : '今天还没开始学习，来练几句吧' });
    n.on('click', () => {
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
      progress('reminder', { type: 'reminder-open' });
    });
    n.show();
    return true;
  };
  if (!process.env.SMOKE_TEST && !process.env.SMOKE_SCRIPT) createReminder({ getSettings: () => store.getSettings(), getGoalDone: goalDoneNow, notify: showReminder });
  ipcMain.handle('reminder:test', () => showReminder(''));
  // 2.5.4 队列并发数（设置里改过的）
  for (const [k, n] of Object.entries(store.getSettings().queueLimits || {})) queue.setLimit(k, n);
  // 2.6.1 全局快捷键（设置里开启后才注册）
  if (!process.env.SMOKE_TEST && !process.env.SMOKE_SCRIPT) {
    const r = applyGlobalKeys();
    if (r.failed && r.failed.length) console.warn('[hotkeys] 注册失败：', r.failed.map((x) => x.accel).join(', '));
  }
  // 2.7.1：每天第一次启动做一份轻量备份（不带录音和媒体），保留最近 7 份；冒烟测试不做
  if (!process.env.SMOKE_TEST && !process.env.SMOKE_SCRIPT) {
    setTimeout(() => {
      try {
        const r = backup.autoBackup(dirs.base, dirs.backups || path.join(dirs.base, 'backups'), { meta: { app: app.getVersion() } });
        if (r.made) console.log(`[backup] 已自动备份 ${r.made.files} 个文件`);
      } catch (err) {
        console.error('[backup] 自动备份失败：', err && err.message);
      }
    }, 5000).unref();
  }
  // 1.2.4：我的难词；第一次启动时把跟读历史里读错的词回填进来
  mywords = createMyWords(path.join(dirs.base, 'mywords.json'));
  try {
    const n = mywords.backfill(function* () {
      for (const d of store.getDocs()) {
        const texts = new Map((d.segments || []).map((x) => [x.id, x.text]));
        for (const [segId, list] of Object.entries(history.all(d.id) || {})) {
          for (const rec of list) yield { docId: d.id, segId, text: texts.get(segId) || '', rec };
        }
      }
    });
    if (n) console.log(`[mywords] 已回填 ${n} 次跟读`);
  } catch (err) {
    console.error('[mywords] 回填失败：', err && err.message);
  }
  protocol.handle('media', handleMedia);
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  try {
    flushQueue(); // 先于停止识别：停掉进程会让任务失败，那些变化不能覆盖最后一份队列
  } catch (_) {}
  try {
    if (activity) activity.flush();
  } catch (_) {}
  try {
    stopAsr(); // F1：结束常驻识别进程
  } catch (_) {}
});

app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll();
  } catch (_) {}
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------------------------------------------------------------- IPC
function registerIpc() {
  const settingsWithCache = () => ({
    ...store.getSettings(),
    modelCacheDir: dirs.models,
    localModelDir: bundledModels(),
    ytdlpBin: bundledYtdlp(),
  });

  // 已拆分到 electron/ipc/ 的模块（约定 E）
  modules = registerModules(ipcMain, {
    getWin: () => win,
    getVocab: () => vocab,
    getSettings: () => store.getSettings(),
    getActivity: () => activity,
    getMyWords: () => mywords,
    onEvent: (ev) => activity && activity.log(ev.type, ev),
    getDocs: () => store.getDocs(),
    getDirs: () => dirs,
    getLlm: () => llm,
    getSecrets: () => secrets,
    setSettings: (patch) => store.setSettings(patch),
    // 2.2.1 语音对话：短录音 → 文字（常驻识别，默认用更快的 base.en）；一句话 → 配音文件
    speechToText: async ({ bytes, mime = 'audio/webm', signal }) => {
      // 界面自检专用：假麦克风只有测试音，直接返回预设文字（只在 SMOKE_SCRIPT 下生效）
      if (process.env.SMOKE_SCRIPT && process.env.SMOKE_FAKE_ASR) return { text: process.env.SMOKE_FAKE_ASR, duration: 1 };
      const s = store.getSettings();
      const model = s.chatAsrModel || 'Xenova/whisper-base.en';
      const stamp = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
      const ext = mime.includes('wav') ? '.wav' : mime.includes('ogg') ? '.ogg' : '.webm';
      fs.mkdirSync(dirs.tmp, { recursive: true });
      const raw = path.join(dirs.tmp, `chat-${stamp}${ext}`);
      const wav = path.join(dirs.tmp, `chat-${stamp}.wav`);
      fs.writeFileSync(raw, Buffer.from(bytes));
      try {
        await ff.normalizeWav(raw, wav);
        return await transcribe(wav, {
          model,
          remoteHost: s.modelHost,
          cacheDir: dirs.models,
          localDir: modelLocalDir(model),
          timestamps: false,
          signal,
        });
      } finally {
        for (const f of [raw, wav]) {
          try {
            fs.unlinkSync(f);
          } catch (_) {}
        }
      }
    },
    // 1.3.2 发音题：录音 → 音素模型 logits（音素级评分打开时用）；界面自检下用 global.__smokePairLogits
    phonemeLogitsOfBytes: async ({ bytes, mime = 'audio/webm', signal }) => {
      if (process.env.SMOKE_SCRIPT && typeof global.__smokePairLogits === 'function') return global.__smokePairLogits();
      const s = store.getSettings();
      const stamp = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
      const ext = mime.includes('wav') ? '.wav' : mime.includes('ogg') ? '.ogg' : '.webm';
      fs.mkdirSync(dirs.tmp, { recursive: true });
      const raw = path.join(dirs.tmp, `pair-${stamp}${ext}`);
      const wav = path.join(dirs.tmp, `pair-${stamp}.wav`);
      fs.writeFileSync(raw, Buffer.from(bytes));
      try {
        await ff.normalizeWav(raw, wav);
        return await phonemeLogits(wav, { remoteHost: s.modelHost, cacheDir: dirs.models, signal });
      } finally {
        for (const f of [raw, wav]) {
          try {
            fs.unlinkSync(f);
          } catch (_) {}
        }
      }
    },
    warmChatAsr: () => {
      const s = store.getSettings();
      const model = s.chatAsrModel || 'Xenova/whisper-base.en';
      return warmAsr({ model, remoteHost: s.modelHost, cacheDir: dirs.models, localDir: modelLocalDir(model) });
    },
    ttsEnsure: (text, { voice, rate } = {}) => {
      const s = store.getSettings();
      const v = voice || (s.voice === 'original' ? s.lastVoice || tts.DEFAULT_VOICE : s.voice);
      return tts.ensure(text, { voice: v, rate: rate || s.rate || 1 }, dirs.tts);
    },
    onImported: (doc) => {
      store.upsertDoc(doc);
      activity.log('doc.import', { docId: doc.id, sourceType: 'pack', packId: doc.pack && doc.pack.id });
    },
  });

  ipcMain.handle('asr:models', () => ({ models: listAsrModels() }));
  // F1：常驻识别进程预热 / 状态（对话陪练语音模式打开时预热，第一句就不用等加载模型）
  ipcMain.handle('asr:warm', () => {
    const s = settingsWithCache();
    return warmAsr({ model: s.asrModel, remoteHost: s.modelHost, cacheDir: dirs.models, localDir: modelLocalDir(s.asrModel) });
  });
  ipcMain.handle('asr:status', () => asrStats());
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    dataDir: dirs.base,
    dataMigratedFrom: readMarker(dirs.base),
    mediaDir: dirs.media,
    exportDir: dirs.export,
    ffmpeg: ff.ffmpegPath(),
    platform: process.platform,
  }));

  ipcMain.handle('app:diagnose', async () => {
    const out = [];
    const fp = ff.ffmpegPath();
    out.push({ name: 'ffmpeg 组件', ok: fs.existsSync(fp), detail: fp });
    const dir = modelLocalDir(store.getSettings().asrModel) || bundledModels();
    const modelFile = path.join(dir || dirs.models, store.getSettings().asrModel, 'onnx', 'encoder_model_quantized.onnx');
    out.push({
      name: '本地语音识别模型',
      ok: fs.existsSync(modelFile),
      detail: dir ? '已内置，跟读评分可离线运行' : '未内置，首次使用需联网下载',
    });
    try {
      const bytes = await tts.testVoice(store.getSettings().voice);
      out.push({ name: '配音服务（Edge TTS）', ok: bytes > 0, detail: `合成成功，${bytes} 字节` });
    } catch (e) {
      out.push({ name: '配音服务（Edge TTS）', ok: false, detail: e.message || '连接失败，检查网络' });
    }

    const ytdlp = bundledYtdlp() || store.getSettings().ytdlpPath;
    out.push({
      name: '视频链接导入（yt-dlp）',
      ok: !!ytdlp && fs.existsSync(ytdlp),
      detail: ytdlp ? ytdlp : '缺少 yt-dlp.exe',
    });

    try {
      const sharp = require('sharp');
      out.push({ name: '评分图像库（sharp）', ok: true, detail: `版本 ${sharp.versions ? sharp.versions.vips || 'ok' : 'ok'}` });
    } catch (e) {
      out.push({ name: '评分图像库（sharp）', ok: false, detail: e.message });
    }
    return out;
  });

  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:set', (e, patch) => {
    const cur = store.getSettings();
    if (patch && patch.voice) {
      if (patch.voice === 'original') {
        if (cur.voice && cur.voice !== 'original') patch.lastVoice = cur.voice;
      } else if (!patch.lastVoice) {
        patch.lastVoice = patch.voice;
      }
    }
    return store.setSettings(patch);
  });

  ipcMain.handle('store:docs', () => store.getDocs());
  ipcMain.handle('store:doc', (e, id) => store.getDoc(id));
  ipcMain.handle('doc:update', (e, { id, patch }) => {
    // 2.1.5：拆句 / 合句 / 删句时同步清理跟读历史
    if (patch && Array.isArray(patch.segments)) {
      const old = store.getDoc(id);
      reconcileSegments(id, old ? old.segments : [], patch.segments, history);
    }
    return store.updateDoc(id, patch);
  });

  // 2.1.5 跟读历史
  ipcMain.handle('history:get', (e, { docId, segId }) => history.get(docId, segId));
  ipcMain.handle('history:progress', (e, { docId }) => history.progress(docId));
  ipcMain.handle('history:prune', (e, { docId, keep }) => {
    const ids = docId ? [docId] : store.getDocs().map((d) => d.id);
    let removed = 0;
    for (const id of ids) removed += history.prune(id, keep || store.getSettings().historyKeep || 10);
    return { removed };
  });
  ipcMain.handle('doc:reorder', (e, ids) => store.reorderDocs(ids));
  // 2.5.3：把已有素材的几句另存为新素材（截音频、平移时间轴，不重新识别）
  ipcMain.handle('doc:clip', async (e, { docId, from, to } = {}) => {
    const src = store.getDoc(docId);
    if (!src) throw new Error('素材不存在');
    const doc = await clipDoc(src, { from, to, dirs });
    store.upsertDoc(doc);
    activity.log('doc.import', { docId: doc.id, sourceType: 'clip' });
    return doc;
  });

  ipcMain.handle('doc:remove', (e, id) => {
    const doc = store.getDoc(id);
    store.removeDoc(id);
    history._drop(id);
    // 记录先删掉、立即返回；磁盘文件在后台清理，不阻塞界面
    if (doc) {
      removeDocFiles(dirs, doc, store.getDocs()).catch(() => {});
    }
    return true;
  });

  // 2.5.4 处理队列
  ipcMain.handle('queue:list', () => ({ jobs: queue.list(), limits: queue.limits() }));
  ipcMain.handle('queue:cancel', (e, id) => queue.cancel(id));
  ipcMain.handle('queue:retry', async (e, id) => {
    const r = queue.retry(id);
    if (!r) throw new Error('这个任务不能重试');
    return r.promise;
  });
  ipcMain.handle('queue:clear', () => queue.clearFinished());
  ipcMain.handle('queue:limit', (e, { kind, n } = {}) => {
    if (!['asr', 'net', 'cpu', 'translate', 'tts'].includes(kind)) return queue.limits();
    const l = queue.setLimit(kind, n);
    store.setSettings({ queueLimits: l });
    return l;
  });

  // 2.6.1 迷你窗：迷你窗的按钮转发给主窗口执行；主窗口把当前句广播给迷你窗
  ipcMain.handle('mini:toggle', (e, force) => toggleMini(force));
  ipcMain.handle('mini:command', (e, cmd) => {
    if (cmd === 'main') {
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
      return true;
    }
    if (cmd === 'close') return toggleMini(false);
    if (!['play', 'next', 'prev', 'record'].includes(cmd)) return false;
    send('remote', { cmd, from: 'mini' });
    return true;
  });
  ipcMain.handle('mini:state', (e, st) => {
    lastMiniState = st;
    if (mini && !mini.isDestroyed()) mini.webContents.send('mini-state', st);
    return true;
  });
  ipcMain.handle('mini:get', () => lastMiniState);
  ipcMain.handle('mini:opacity', (e, v) => {
    const o = Math.max(0.4, Math.min(1, Number(v) || 1));
    if (mini && !mini.isDestroyed()) mini.setOpacity(o);
    store.setSettings({ miniOpacity: o });
    return o;
  });
  ipcMain.handle('hotkeys:apply', () => applyGlobalKeys());

  // 2.7.1：磁盘占用和清理孤立文件
  ipcMain.handle('storage:usage', () => ({ ...storage.usage(dirs.base), cleanup: (({ groups, bytes }) => ({ groups, bytes }))(storage.planCleanup(dirs.base, store.getDocs())) }));
  ipcMain.handle('storage:cleanup', (e, { kinds = [] } = {}) => storage.runCleanup(dirs.base, store.getDocs(), (kinds || []).filter((k) => ['media', 'recordings', 'tts', 'tmp'].includes(k))));

  // 2.4.5：把学习报告卡片截成 PNG（rect 是页面里的区域，单位 CSS 像素）
  ipcMain.handle('report:png', async (e, { rect, name = '学习报告', out = '', format = 'png' } = {}) => {
    const pdf = format === 'pdf';
    if (!win || win.isDestroyed()) return null;
    const r = rect || {};
    const ok = ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(r[k]) && r[k] >= 0) && r.width > 10 && r.height > 10;
    if (!ok) throw new Error('截图区域不对');
    let file = out;
    if (!file) {
      const safe = String(name).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
      const d = await dialog.showSaveDialog(win, {
        title: pdf ? '导出学习报告 PDF' : '导出学习报告图片',
        defaultPath: path.join(dirs['export'] || dirs.base, `${safe}.${pdf ? 'pdf' : 'png'}`),
        filters: [pdf ? { name: 'PDF', extensions: ['pdf'] } : { name: 'PNG 图片', extensions: ['png'] }],
      });
      if (d.canceled || !d.filePath) return null;
      file = d.filePath;
    }
    // 2.6.3 界面缩放后，页面坐标要乘缩放系数才是窗口坐标
    const z = win.webContents.getZoomFactor() || 1;
    const img = await win.webContents.capturePage({ x: Math.round(r.x * z), y: Math.round(r.y * z), width: Math.round(r.width * z), height: Math.round(r.height * z) });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!pdf) {
      fs.writeFileSync(file, img.toPNG());
      return file;
    }
    // 2.4.5 PDF：隐藏窗口里放这张截图，按图片尺寸出一页 PDF（中文字体和截图完全一致）
    const { width, height } = img.getSize();
    const w = new BrowserWindow({ show: false, width, height, webPreferences: { offscreen: true } });
    try {
      const html = `<html><body style="margin:0"><img style="display:block;width:${width}px" src="data:image/png;base64,${img.toPNG().toString('base64')}"></body></html>`;
      await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      const buf = await w.webContents.printToPDF({ printBackground: true, margins: { marginType: 'none' }, pageSize: { width: width / 96, height: height / 96 } });
      fs.writeFileSync(file, buf);
    } finally {
      w.destroy();
    }
    return file;
  });

  // ---------------------------------------------------------------- 备份与恢复 2.7.1
  const backupsDir = () => dirs.backups || path.join(dirs.base, 'backups');
  ipcMain.handle('backup:list', () => backup.listBackups(backupsDir()));
  ipcMain.handle('backup:create', async (e, { recordings = true, media = false, out = '' } = {}) => {
    let file = out;
    if (!file) {
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      const r = await dialog.showSaveDialog(win, {
        title: '备份全部学习数据',
        defaultPath: path.join(dirs['export'] || dirs.base, `${BRAND.name}-备份-${stamp}.msbackup`),
        filters: [{ name: '备份', extensions: ['msbackup'] }],
      });
      if (r.canceled || !r.filePath) return null;
      file = r.filePath;
    }
    if (activity) activity.flush();
    return backup.createBackup(dirs.base, file, { recordings, media }, { app: app.getVersion() });
  });
  ipcMain.handle('backup:restore', async (e, { file = '', mode = 'overwrite' } = {}) => {
    let f = file;
    if (!f) {
      const r = await dialog.showOpenDialog(win, { title: '从备份恢复', properties: ['openFile'], filters: [{ name: '备份', extensions: ['msbackup'] }] });
      if (r.canceled || !r.filePaths.length) return null;
      f = r.filePaths[0];
    }
    backup.readBackup(f); // 先校验，坏文件不动当前数据
    if (activity) activity.flush();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const res = (mode === 'merge' ? mergeBackup : backup.restoreBackup)(dirs.base, f, {
      // 恢复前先把当前数据（含录音，不含媒体）备份一份，失败就不恢复
      before: () => backup.createBackup(dirs.base, path.join(backupsDir(), `before-restore-${stamp}.msbackup`), { recordings: true, media: false }, { app: app.getVersion() }).file,
    });
    // 内存里的数据都是旧的，直接重启（app.exit 不触发 before-quit，旧数据不会写回去）
    setTimeout(() => {
      app.relaunch();
      app.exit(0);
    }, 800);
    return res;
  });

  ipcMain.handle('import:pickFiles', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择要导入的英语素材',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '全部支持格式', extensions: [PACK_EXT.slice(1), 'txt', 'md', 'pdf', 'docx', 'srt', 'vtt', 'lrc', 'mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'mp4', 'mov', 'mkv', 'webm', 'avi'] },
        { name: '文本 / 字幕', extensions: ['txt', 'md', 'pdf', 'docx', 'srt', 'vtt', 'lrc'] },
        { name: '音频', extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'] },
        { name: '视频', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi'] },
        { name: '素材包', extensions: [PACK_EXT.slice(1)] },
      ],
    });
    return r.canceled ? [] : r.filePaths;
  });

  // 2.5.4：导入走统一队列（音视频要识别，归 asr 类，默认一次 1 个；其它归 cpu 类）
  const enqueueFile = (filePath, opts = {}, ro = {}) => {
    const range = parseRange(opts && opts.range); // 2.5.3 只导入一段（音视频）；格式不对直接报错，不进队列
    const job = queue.add({
      paused: !!ro.paused,
      kind: MEDIA_EXT.test(filePath) ? 'asr' : 'cpu',
      title: path.basename(filePath),
      meta: { type: 'file', restore: { type: 'file', args: { filePath, opts } }, restored: !!ro.restored },
      run: async (ctx) => {
        await ctx.checkpoint();
        const doc = await importFile(filePath, {
          settings: settingsWithCache(),
          dirs,
          range,
          onProgress: (p) => {
            progress('import', { ...p, file: path.basename(filePath) });
            ctx.progress(p.percent, p.message);
          },
        });
        await ctx.checkpoint();
        store.upsertDoc(doc);
        activity.log('doc.import', { docId: doc.id, sourceType: doc.sourceType });
        return doc;
      },
    });
    return job;
  };
  ipcMain.handle('import:file', async (e, filePath, opts) => enqueueFile(filePath, opts).promise);

  // ---------------------------------------------------------------- 素材包 1.1.6
  ipcMain.handle('pack:ext', () => PACK_EXT.slice(1));
  ipcMain.handle('protocol:pending', () => {
    const r = pendingProtocol;
    pendingProtocol = [];
    return r;
  });
  // 界面自检专用：模拟浏览器插件打开一个协议链接
  ipcMain.handle('protocol:test', (e, raw) => (process.env.SMOKE_SCRIPT ? handleProtocol(raw) : null));
  ipcMain.handle('pack:pending', () => {
    const f = pendingOpen;
    pendingOpen = [];
    return f;
  });
  // 打开素材包先逐篇预览（和网页版一样）：标出已经导入过的篇目（同一个包 id + 包内 id）
  ipcMain.handle('pack:preview', async (e, filePath) => {
    const r = packs.previewPack(filePath);
    const have = new Set(
      store
        .getDocs()
        .filter((d) => d.pack && d.pack.id)
        .map((d) => `${d.pack.id}/${d.pack.docId}`),
    );
    return { ...r, docs: r.docs.map((d) => ({ ...d, imported: have.has(`${r.pack.id}/${d.id}`) })) };
  });
  ipcMain.handle('pack:import', async (e, filePath, { only = null } = {}) => {
    const { manifest, docs } = packs.importPack(filePath, { dirs, only: Array.isArray(only) ? only : null });
    for (const doc of docs) {
      store.upsertDoc(doc);
      activity.log('doc.import', { docId: doc.id, sourceType: 'pack', packId: manifest.id });
    }
    return { manifest: { id: manifest.id, title: manifest.title, license: manifest.license, source: manifest.source }, docs };
  });
  ipcMain.handle('pack:export', async (e, { docIds, withAudio = true, withMedia = false, out = '' } = {}) => {
    const docs = (docIds || []).map((id) => store.getDoc(id)).filter(Boolean);
    if (!docs.length) throw new Error('素材不存在');
    let file = out;
    if (!file) {
      const safe = String(docs[0].title || 'pack').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
      const r = await dialog.showSaveDialog(win, {
        title: '导出素材',
        defaultPath: path.join(dirs['export'] || dirs.base, `${safe}${PACK_EXT}`),
        filters: [{ name: '素材包', extensions: [PACK_EXT.slice(1)] }],
      });
      if (r.canceled || !r.filePath) return null;
      file = r.filePath;
    }
    return packs.exportPack(docs, { out: file, withAudio, withMedia, app: { name: BRAND.name, version: app.getVersion() } });
  });

  ipcMain.handle('import:text', async (e, { text, title, lang }) => {
    const s = settingsWithCache();
    const doc = await importText(text, { settings: s, dirs, title, lang: lang || s.learnLang });
    store.upsertDoc(doc);
    activity.log('doc.import', { docId: doc.id, sourceType: doc.sourceType });
    return doc;
  });

  const guardFetches = new Map();
  const guardFetchFor = (proxy) => {
    const k = String(proxy || '').trim();
    if (!guardFetches.has(k)) guardFetches.set(k, createGuardFetch({ electron: require('electron'), proxy: k }));
    return guardFetches.get(k);
  };

  const enqueueUrl = (urlStr, taskId, opts = {}, ro = {}) => {
    const range = parseRange(opts && opts.range); // 2.5.3 只下载一段
    // 插件发来的链接：记在任务参数里（重启恢复后也要查），下载前查域名解析和跳转都不是内网
    if (protocolUrls.has(urlStr)) {
      protocolUrls.delete(urlStr);
      opts = { ...(opts || {}), guard: true };
    }
    const guard = !!(opts && opts.guard);
    const job = queue.add({
      paused: !!ro.paused,
      kind: 'net',
      title: urlStr,
      meta: { type: 'url', restore: { type: 'url', args: { urlStr, taskId: null, opts } }, restored: !!ro.restored },
      run: async (ctx) => {
        if (guard && !process.env.SMOKE_SCRIPT) {
          ctx.progress(5, '检查链接');
          // Q86：检查和下载用同一份代理设置；检查没做完（连不上等）任务就失败并可重试，内网地址直接拒绝
          await checkPublicUrl(urlStr, { fetchImpl: guardFetchFor(settingsWithCache().proxy) });
        }
        const doc = await importUrl(urlStr, {
          settings: { ...settingsWithCache(), ytdlpBin: bundledYtdlp() },
          dirs,
          range,
          onProgress: (p) => {
            progress('import', { ...p, file: urlStr, taskId });
            ctx.progress(p.percent, p.message);
          },
        });
        if (ctx.canceled) throw new Error('已取消');
        store.upsertDoc(doc);
        activity.log('doc.import', { docId: doc.id, sourceType: doc.sourceType });
        return doc;
      },
    });
    return job;
  };
  ipcMain.handle('import:url', async (e, urlStr, taskId, opts) => enqueueUrl(urlStr, taskId, opts).promise);

  // ---------------- 2.5.1 更多导入来源：网页文章 / 播客 RSS / epub ----------------
  const fetchText = async (url, limit = 8 * 1024 * 1024) => {
    if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('请输入 http 或 https 开头的地址');
    const r = await net.fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) M-shadow-Studio' } });
    if (!r.ok) throw new Error(`打开失败（HTTP ${r.status}）`);
    const t = await r.text();
    if (t.length > limit) throw new Error('页面太大了');
    return t;
  };
  const importTextDoc = async (text, title, extra = {}) => {
    const doc = { ...(await importText(text, { settings: settingsWithCache(), dirs, title })), ...extra };
    store.upsertDoc(doc);
    activity.log('doc.import', { docId: doc.id, sourceType: extra.sourceType || doc.sourceType });
    return doc;
  };
  const enqueueWeb = (url, ro = {}) => {
    const job = queue.add({
      paused: !!ro.paused,
      kind: 'net',
      title: url,
      meta: { type: 'web', restore: { type: 'web', args: { url } }, restored: !!ro.restored },
      run: async (ctx) => {
        await ctx.checkpoint();
        ctx.progress(20, '下载网页');
        const a = sources.extractArticle(await fetchText(url), url);
        if (a.words < 40) throw new Error('没有找到正文（可能需要登录、是付费内容，或者页面靠脚本加载）');
        ctx.progress(70, '提取正文');
        return importTextDoc(a.text, a.title, { sourceType: 'web', url });
      },
    });
    return job;
  };
  ipcMain.handle('import:web', async (e, url) => enqueueWeb(url).promise);
  ipcMain.handle('import:rssList', async (e, url) => {
    const r = sources.parseRss(await fetchText(url));
    if (!r.items.length) throw new Error('这个地址里没有找到带音频的剧集');
    return { ...r, items: r.items.slice(0, 60) };
  });
  const enqueueRss = ({ audio, title } = {}, ro = {}) => {
    if (!/^https?:\/\//i.test(String(audio || ''))) throw new Error('剧集地址不对');
    const job = queue.add({
      paused: !!ro.paused,
      kind: 'asr',
      title: title || audio,
      meta: { type: 'rss', restore: { type: 'rss', args: { audio, title } }, restored: !!ro.restored },
      run: async (ctx) => {
        ctx.progress(5, '下载音频');
        const r = await net.fetch(audio);
        if (!r.ok) throw new Error(`下载失败（HTTP ${r.status}）`);
        const ext = (String(audio).split('?')[0].match(/\.(mp3|m4a|aac|ogg|opus)$/i) || ['.mp3'])[0].toLowerCase();
        fs.mkdirSync(dirs.tmp, { recursive: true });
        const safe = String(title || 'episode').replace(/[^A-Za-z0-9 _-]+/g, '').trim().slice(0, 60) || 'episode';
        const tmp = path.join(dirs.tmp, `${safe}${ext}`);
        fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
        await ctx.checkpoint().catch((err) => {
          try { fs.unlinkSync(tmp); } catch (_) {}
          throw err;
        });
        try {
          const doc = await importFile(tmp, {
            settings: settingsWithCache(),
            dirs,
            onProgress: (p) => ctx.progress(10 + (p.percent || 0) * 0.9, p.message),
          });
          if (ctx.canceled) throw new Error('已取消');
          const d = { ...doc, title: title || doc.title, sourceType: 'rss', url: audio, sourcePath: null };
          store.upsertDoc(d);
          activity.log('doc.import', { docId: d.id, sourceType: 'rss' });
          return d;
        } finally {
          try { fs.unlinkSync(tmp); } catch (_) {}
        }
      },
    });
    return job;
  };
  ipcMain.handle('import:rssEpisode', async (e, req) => enqueueRss(req).promise);
  ipcMain.handle('import:pickEpub', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'epub 电子书', extensions: ['epub'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('import:epubList', (e, file) => {
    const list = sources.epubChapters(fs.readFileSync(file));
    return list.map((c) => ({ index: c.index, title: c.title, words: c.words, preview: c.text.slice(0, 160) }));
  });
  ipcMain.handle('import:epubChapter', async (e, { file, index, book = '' } = {}) => {
    const c = sources.epubChapters(fs.readFileSync(file))[index];
    if (!c) throw new Error('没有这一章');
    return importTextDoc(c.text, book ? `${book} · ${c.title}` : c.title, { sourceType: 'epub' });
  });

  // ---------------- 翻译 ----------------
  // 2.5.4 翻译和配音也进统一队列（各自默认并发 2），可以在队列面板里看进度、取消、重试
  const enqueueTranslate = (req, ro = {}) => {
    const doc0 = store.getDoc(req && req.id);
    if (!doc0) throw new Error('素材不存在');
    const job = queue.add({
      paused: !!ro.paused,
      kind: 'translate',
      title: doc0.title,
      meta: { type: 'translate', docId: doc0.id, restore: { type: 'translate', args: req }, restored: !!ro.restored },
      run: (ctx) => translateDocJob(req, ctx),
    });
    return job;
  };
  ipcMain.handle('translate:doc', async (e, req) => enqueueTranslate(req).promise);
  async function translateDocJob({ id, scope = 'all', silent = false }, ctx) {
    await ctx.checkpoint();
    const doc = store.getDoc(id);
    if (!doc) throw new Error('素材不存在');
    const s = store.getSettings();
    let targets = doc.segments;
    if (scope === 'missing') targets = doc.segments.filter((x) => !x.zh);

    if (!silent) progress('translate', { phase: 'start', percent: 0, message: `翻译 ${targets.length} 句` });
    const res = await translateTexts(targets.map((t) => t.text), s, {
      llm,
      lang: doc.lang || 'en',
      onProgress: (p) => {
        const percent = Math.round((p.done / Math.max(1, p.total)) * 100);
        ctx.progress(percent, `已翻译 ${p.done}/${p.total}`);
        if (!silent) progress('translate', { phase: 'run', percent, message: `已翻译 ${p.done}/${p.total}` });
      },
    });
    if (ctx.canceled) throw new Error('已取消');

    targets.forEach((seg, i) => { if (res.texts[i]) seg.zh = res.texts[i]; });
    store.updateDoc(id, { segments: doc.segments, translated: true });
    if (!silent) progress('translate', { phase: 'done', percent: 100, message: '翻译完成' });
    // 只统计「这次跑完仍然没有中文」的句子，已译好的不再算失败
    const failed = targets.filter((t) => !t.zh).length;
    return { doc, provider: res.provider, failed, error: res.error || null };
  }

  ipcMain.handle('translate:one', async (e, text) => {
    const s = store.getSettings();
    const r = await translateTexts([text], s, { llm });
    return r.texts[0] || '';
  });

  // ---------------- TTS ----------------
  ipcMain.handle('tts:voices', () => tts.CURATED_VOICES);
  ipcMain.handle('tts:allVoices', async () => tts.listAllVoices());
  ipcMain.handle('tts:testVoice', async (e, voice) => tts.testVoice(voice));

  ipcMain.handle('tts:one', async (e, { text, voice, rate, pitch, volume }) => {
    const s = store.getSettings();
    const r = await tts.ensure(text, {
      voice: voice || s.voice,
      rate: rate || s.rate,
      pitch: pitch || s.pitch,
      volume: volume || s.volume,
    }, dirs.tts);
    return r;
  });

  const enqueueTts = (req, ro = {}) => {
    const doc0 = store.getDoc(req && req.id);
    if (!doc0) throw new Error('素材不存在');
    const job = queue.add({
      paused: !!ro.paused,
      kind: 'tts',
      title: doc0.title,
      meta: { type: 'tts', docId: doc0.id, restore: { type: 'tts', args: req }, restored: !!ro.restored },
      run: (ctx) => ttsDocJob(req, ctx),
    });
    return job;
  };
  ipcMain.handle('tts:doc', async (e, req) => enqueueTts(req).promise);
  async function ttsDocJob({ id, onlyMissing = true, silent = false }, ctx) {
    const doc = store.getDoc(id);
    if (!doc) throw new Error('素材不存在');
    const s = { ...store.getSettings() };
    if (s.voice === 'original') s.voice = s.lastVoice || tts.DEFAULT_VOICE;
    if (doc.lang) s.voice = voiceFor(doc.lang, s[doc.lang + 'Voice'] || s.voice); // 3.6：日语素材用日语音色，英语不变
    const list = onlyMissing ? doc.segments.filter((x) => !x.ttsFile) : doc.segments;
    let done = 0;
    for (const seg of list) {
      await ctx.checkpoint().catch(() => {}); // 2.5.4 暂停：在两句之间停下
      if (ctx.canceled) break; // 取消：已经配好的句子保留，剩下的不再合成
      try {
        const r = await tts.ensure(seg.text, {
          voice: s.voice, rate: s.rate, pitch: s.pitch, volume: s.volume,
        }, dirs.tts);
        seg.ttsKey = r.key;
        seg.ttsFile = r.file;
        seg.ttsDuration = r.duration;
        seg.ttsVoice = s.voice;
        seg.ttsRate = s.rate;
        delete seg.ttsStandIn; // 预录配音被新合成的替换了
      } catch (err) {
        seg.ttsError = err.message;
      }
      done++;
      ctx.progress(Math.round((done / Math.max(1, list.length)) * 100), `配音 ${done}/${list.length}`);
      if (!silent) progress('tts', {
        phase: 'run',
        percent: Math.round((done / Math.max(1, list.length)) * 100),
        message: `配音 ${done}/${list.length}`,
      });
    }
    // 纯文本素材：配音生成后用它重算时间轴，保证时间显示与真实配音一致
    if (!doc.hasTiming) {
      let t = 0;
      for (const seg of doc.segments) {
        const d = seg.ttsDuration || 2;
        seg.start = Math.round(t * 100) / 100;
        seg.end = Math.round((t + d) * 100) / 100;
        t += d + store.getSettings().gap;
      }
      doc.duration = Math.round(t * 100) / 100;
    }

    store.updateDoc(id, { segments: doc.segments, ttsDone: doc.segments.filter((x) => x.ttsFile).length, duration: doc.duration });
    if (ctx.canceled) throw new Error('已取消');
    if (!silent) progress('tts', { phase: 'done', percent: 100, message: '配音完成' });
    return doc;
  }

  // 2.5.4 重启恢复：没做完的任务（排队 / 运行 / 暂停中）存到 queue.json，下次启动重新入队；做完后通知界面刷新
  const queueFile = path.join(dirs.base, 'queue.json');
  const RESTORE = {
    file: (a, o) => enqueueFile(a.filePath, a.opts, o),
    url: (a, o) => enqueueUrl(a.urlStr, null, a.opts, o),
    web: (a, o) => enqueueWeb(a.url, o),
    rss: (a, o) => enqueueRss(a, o),
    translate: (a, o) => enqueueTranslate(a, o),
    tts: (a, o) => enqueueTts(a, o),
  };
  // 还没读回上次的任务前不写，免得把它覆盖掉；退出时 flushQueue 同步写最后一份（审查 2026-11-17）
  const queueSaver = queueStore.createQueueSaver({
    write: () => queueStore.saveQueue(queueFile, queue.pending()),
    ready: () => restoredOnce,
  });
  saveQueue = () => queueSaver.schedule();
  flushQueue = () => queueSaver.flushAndFreeze();
  let restoredOnce = false;
  const restoreQueue = () => {
    if (restoredOnce) return 0;
    restoredOnce = true;
    let n = 0;
    for (const spec of queueStore.loadQueue(queueFile)) {
      const make = RESTORE[spec.type];
      if (!make) continue;
      try {
        const o = { restored: true, paused: !!spec.paused };
        const job = make(spec.args || {}, o);
        n++;
        job.promise.then(
          (res) => send('progress', { scope: 'queue', type: 'queue-restored', kind: spec.type, doc: (res && res.doc) || res }),
          () => {},
        );
      } catch (_) {}
    }
    return n;
  };
  ipcMain.handle('queue:pause', (e, id) => queue.pause(id));
  ipcMain.handle('queue:resume', (e, id) => queue.resume(id));
  ipcMain.handle('queue:restore', (e, opts = {}) => {
    if (opts && opts.force && process.env.SMOKE_SCRIPT) {
      restoredOnce = false; // 界面自检专用：再恢复一次
      // 自检要恢复的任务在这一刻才写盘：之前写的话，前面视图留下的任务一变化，延迟写盘会把它覆盖掉
      if (Array.isArray(global.__smokeQueueSpec)) {
        queueStore.saveQueue(queueFile, global.__smokeQueueSpec);
        global.__smokeQueueSpec = null;
      }
    }
    return restoreQueue();
  });

  // ---------------- 跟读评分 ----------------
  ipcMain.handle('score:run', async (e, { docId, segId, target, bytes, mime = 'audio/webm', referenceDuration = 0 }) => {
    const doc = store.getDoc(docId);
    const seg = doc ? doc.segments.find((x) => x.id === segId) : null;
    const text = target || (seg ? seg.text : '');
    if (!text) throw new Error('缺少目标句子');

    const recDir = path.join(dirs.rec, docId || 'misc');
    fs.mkdirSync(recDir, { recursive: true });
    const stamp = Date.now();
    const ext = mime.includes('wav') ? '.wav' : mime.includes('ogg') ? '.ogg' : '.webm';
    const rawPath = path.join(recDir, `${segId || 'rec'}-${stamp}${ext}`);
    fs.writeFileSync(rawPath, Buffer.from(bytes));

    progress('score', { phase: 'convert', percent: 10, message: '处理录音' });
    const wavPath = path.join(recDir, `${segId || 'rec'}-${stamp}.wav`);
    await ff.normalizeWav(rawPath, wavPath);

    progress('score', { phase: 'analyze', percent: 25, message: '分析音量与停顿' });
    const audio = await ff.analyze(wavPath);
    const info = await ff.probe(wavPath);

    progress('score', { phase: 'asr', percent: 40, message: '识别你的朗读' });
    const s = settingsWithCache();
    let heard = '';
    // 界面自检：用测试给的「识别结果」，不加载语音模型，也不写进练习记录（免得影响其他界面的断言）
    const smokeHeard = !!process.env.SMOKE_SCRIPT && typeof global.__smokeScoreHeard === 'function';
    if (smokeHeard) heard = global.__smokeScoreHeard(text);
    else try {
      const model = asrModelFor(doc && doc.lang, s.asrModel); // 3.6：非英语素材换多语种模型
      const r = await transcribe(wavPath, {
        model,
        ...(asrLanguageFor(doc && doc.lang) ? { language: asrLanguageFor(doc.lang) } : {}),
        remoteHost: s.modelHost,
        cacheDir: dirs.models,
        localDir: modelLocalDir(model),
        timestamps: false, // 跟读评分只要文字
        onProgress: (m) => {
          if (m.type === 'stage' && m.stage === 'transcribe') {
            progress('score', { phase: 'asr', percent: 70, message: '识别中…' });
          }
        },
      });
      heard = r.text;
    } catch (err) {
      throw new Error('语音识别失败：' + err.message);
    }

    const result = scoreReading({
      target: text,
      hypothesis: heard,
      duration: info.duration,
      referenceDuration: referenceDuration || (seg && seg.ttsDuration) || 0,
      audio,
      wpm: s.wpm,
      ...(doc && doc.lang ? { lang: doc.lang } : {}),
    });
    if (!doc || !doc.lang) annotatePron(result); // 补音标和「哪个音读错了」（规划 2.1.1；音标只有英语）
    // 语速与停顿（规划 2.1.3）：停顿位置按比例估算，失败不影响评分
    try {
      result.pace = analyzePauses({
        silences: audio.silences,
        duration: info.duration,
        target: text,
        referenceDuration: referenceDuration || (seg && seg.ttsDuration) || 0,
        coverage: result.stats && result.stats.coverage != null ? result.stats.coverage / 100 : 1,
        ...(doc && doc.lang ? { lang: doc.lang } : {}),
      });
    } catch (_) {}
    // 音素级评分（规划 2.1.1 第二步，实验功能，默认关）：失败不影响原有评分
    if (s.phonemeScoring) {
      progress('score', { phase: 'phonemes', percent: 85, message: '音素评分' });
      try {
        if (smokeHeard && global.__smokePhonemes) result.phonemes = global.__smokePhonemes(text);
        else
          result.phonemes = await scorePhonemes(wavPath, text, {
            phonemeLogits,
            remoteHost: s.modelHost,
            cacheDir: dirs.models,
            onProgress: (m) => {
              if (m.type === 'progress' && m.stage === 'download') progress('score', { phase: 'phonemes', percent: 85, message: `下载音素模型 ${Math.round(m.progress)}%` });
            },
          });
      } catch (err) {
        result.phonemeError = (err && err.message) || String(err);
      }
    }

    const rec = {
      id: 'r' + stamp,
      at: new Date().toISOString(),
      wavPath,
      rawPath,
      duration: info.duration,
      score: result.score,
      result,
    };

    // 转换成 wav 成功后原始 webm 就没用了，删掉省空间（规划 2.1.5）
    try {
      if (rawPath !== wavPath && fs.existsSync(wavPath)) {
        fs.unlinkSync(rawPath);
        rec.rawPath = null;
      }
    } catch (_) {}

    // 界面自检：global.__smokeKeepHistory 为正数时这几次假识别的评分也写进历史（看趋势图），用一次减一
    const keepSmoke = smokeHeard && global.__smokeKeepHistory > 0;
    if (keepSmoke) global.__smokeKeepHistory--;
    if (doc && seg && (!smokeHeard || keepSmoke)) {
      const saved = history.add(docId, segId, rec);
      try {
        mywords.recordScore(result, { docId, segId, text });
      } catch (_) {}
      seg.attempts = (seg.attempts || 0) + 1;
      seg.lastRec = lastRecOf(saved);
      seg.lastScore = result.score;
      seg.bestScore = Math.max(seg.bestScore || 0, result.score);
      delete seg.recordings;
      store.updateDoc(docId, { segments: doc.segments });
      history.prune(docId, store.getSettings().historyKeep || 10, segId);
    }
    if (activity && !smokeHeard) activity.log('shadow.attempt', { docId, segId, score: result.score });

    progress('score', { phase: 'done', percent: 100, message: '评分完成' });
    return { ...result, recording: rec };
  });

  // ---------------- 导出 ----------------
  ipcMain.handle('export:mp3', async (e, { docId, kind = 'tts', segIds }) => {
    const doc = store.getDoc(docId);
    if (!doc) throw new Error('素材不存在');
    const segs = segIds
      ? doc.segments.filter((x) => segIds.includes(x.id))
      : doc.segments;

    let files = [];
    if (kind === 'tts' || kind === 'both') {
      const missing = segs.filter((x) => !x.ttsFile);
      if (missing.length) {
        const s = { ...store.getSettings() };
        if (s.voice === 'original') s.voice = s.lastVoice || tts.DEFAULT_VOICE;
        for (const seg of missing) {
          const r = await tts.ensure(seg.text, { voice: s.voice, rate: s.rate, pitch: s.pitch, volume: s.volume }, dirs.tts);
          seg.ttsKey = r.key; seg.ttsFile = r.file; seg.ttsDuration = r.duration;
          seg.ttsVoice = s.voice; seg.ttsRate = s.rate; delete seg.ttsStandIn;
        }
        store.updateDoc(docId, { segments: doc.segments });
      }
      files = segs.map((x) => x.ttsFile).filter(Boolean);
    }
    if (kind === 'record' || kind === 'both') {
      // 每句取最近一次跟读（2.1.5 之后存在 seg.lastRec，老数据兜底读 recordings）
      const recs = segs
        .map((x) => (x.lastRec && x.lastRec.wavPath) || ((x.recordings || []).slice(-1)[0] || {}).wavPath)
        .filter((p) => p && fs.existsSync(p));
      files = kind === 'both' ? [...files, ...recs] : recs;
    }

    const safeTitle = String(doc.title || 'export').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    const stamp = new Date().toISOString().slice(0, 10);
    const out = path.join(dirs.export,
      `${safeTitle}_${kind === 'record' ? '跟读' : kind === 'both' ? '配音+跟读' : '配音'}_${stamp}.mp3`);

    const texts = kind === 'record' ? [] : segs.map((x) => x.text);
    progress('export', { phase: 'run', percent: 30, message: '合成 mp3…' });
    const r = await exportMp3(files, out, { gap: store.getSettings().gap, texts });
    progress('export', { phase: 'done', percent: 100, message: '导出完成' });
    return r;
  });

  ipcMain.handle('export:sub', async (e, { docId, format = 'srt' }) => {
    const doc = store.getDoc(docId);
    if (!doc) throw new Error('素材不存在');
    const segs = doc.segments;
    const safeTitle = String(doc.title || 'export').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    const content = format === 'lrc' ? buildLrc(segs, doc.title) : buildSrt(segs);
    const out = path.join(dirs.export, `${safeTitle}.${format}`);
    return writeText(out, content);
  });

  // ---------------- 杂项 ----------------
  ipcMain.handle('shell:reveal', (e, p) => {
    if (p && fs.existsSync(p)) {
      shell.showItemInFolder(p);
      return true;
    }
    shell.openPath(dirs.export);
    return true;
  });
  ipcMain.handle('shell:open', (e, u) => shell.openExternal(u));
  ipcMain.handle('spelling:get', () => store.getSpellingStats());

  // ---------------- 词汇 / 拼写题库 ----------------
  ipcMain.handle('vocab:rank', (e, { docId, limit = 300 }) => {
    const doc = store.getDoc(docId);
    if (!doc) return { list: [], bank: vocab.size() };
    const level = store.getSettings().wordLevel;
    const ranked = rankWords(doc.segments, { limit, level });
    const bank = vocab.all();
    const list = ranked.map((w) => ({
      ...w,
      inBank: !!bank[w.word],
      bankInfo: bank[w.word] || null,
    }));
    // 题库只来自当前选中的文章，保证每一题都能在本篇找到例句
    return { list, bank: Object.keys(bank).length };
  });

  ipcMain.handle('vocab:define', async (e, { word, phrase }) => {
    try {
      activity.log('word.lookup', { word: String(word || '').slice(0, 60), phrase: !!phrase });
      if (!phrase && mywords) mywords.record(word, { source: 'lookup' });
    } catch (_) {}
    const w = String(word || '').trim();
    // 常见习语直接给地道释义，避免免费翻译通道逐词直译
    const IDIOMS = {
      'piece of cake': '小菜一碟',
      'a piece of cake': '小菜一碟',
      'break the ice': '打破僵局；活跃气氛',
      'once in a blue moon': '千载难逢',
      'hit the books': '用功读书',
      'under the weather': '身体不舒服',
      'cost an arm and a leg': '价格昂贵',
      'let the cat out of the bag': '泄露秘密',
      'on the same page': '想法一致',
      "pull someone's leg": '开玩笑',
      'break a leg': '祝你好运',
      'kill two birds with one stone': '一举两得',
      'better late than never': '迟做总比不做好',
      'practice makes perfect': '熟能生巧',
      'rain cats and dogs': '下倾盆大雨',
    };
    const idiom = IDIOMS[w.toLowerCase()];
    if (idiom) return { word: w, phonetic: '', zh: idiom, defs: [], phrase: true };
    // 短语没有词典条目，直接走翻译通道，避免一直卡在「查词中」
    if (phrase || /\s/.test(w)) {
      try {
        const r = await translateTexts([w], store.getSettings(), { llm });
        return { word: w, phonetic: '', zh: r.texts[0] || '', defs: [], phrase: true };
      } catch (_) {
        return { word: w, phonetic: '', zh: '短语翻译失败，请稍后再试', defs: [], phrase: true };
      }
    }
    return dict.lookup(w, store.getSettings(), path.join(dirs.base, 'dict-cache.json'));
  });

  // 背生词：释义 + 例句 + 派生词 + 联想记忆
  ipcMain.handle('vocab:detail', async (e, { word }) => {
    const entry = vocab.get(word) || {};
    const lookupP = dict.lookup(word, store.getSettings(), path.join(dirs.base, 'dict-cache.json'));
    const tatoebaP = dict.tatoebaExample(word).catch(() => null);
    const d = await lookupP;
    const zh = (entry.zh || d.zh || '');
    let example = d.example || '';
    let exampleZh = (d.exampleZh || '');
    if (!example) {
      // 本地词典没有例句：Tatoeba 最多等 3 秒，别让背单词卡在“查词中”（以前有道接口会带例句）
      const t = await Promise.race([tatoebaP, new Promise((r) => setTimeout(() => r(null), 3000))]);
      if (t) { example = t.en; exampleZh = t.zh; }
    }
    return {
      word,
      zh,
      phonetic: d.phonetic || '',
      defs: d.defs || [],
      example,
      exampleZh,
      synonyms: d.synonyms || [],
      family: wordFamily(word),
      mnemonic: mnemonic(word, zh),
      sentence: entry.sentence || '',
      senZh: entry.senZh || '',
      wrong: entry.wrong || 0,
      peek: entry.peek || 0,
    };
  });

  ipcMain.handle('dialog:chooseDir', async (e, { defaultPath = '' } = {}) => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择导出目录',
      defaultPath: defaultPath || dirs['export'] || dirs.base,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    return { ok: true, path: r.filePaths[0] };
  });
  ipcMain.handle('vocab:exportInfo', () => ({ dir: dirs['export'] || dirs.base }));

  /** 给生词库缺音标/中文的词补数据；后台并发 3，慢慢补完 */
  async function enrichVocabWords(words = [], onProgress = null) {
    const settings = store.getSettings();
    const cache = path.join(dirs.base, 'dict-cache.json');
    let i = 0, done = 0, finished = 0;
    const total = words.length || 1;
    const report = () => { if (onProgress) onProgress({ percent: Math.round(95 * finished / total), done: finished, total: words.length }); };
    const worker = async () => {
      while (i < words.length) {
        const w = words[i++];
        const entry = vocab.get(w);
        if (!entry) { finished++; report(); continue; }
        if (entry.zh && entry.phonetic) { finished++; report(); continue; }
        try {
          const d = await dict.lookup(w, settings, cache);
          // 查词期间用户可能已经把词删了，不能再 add 回去
          if (!vocab.get(w)) { finished++; report(); continue; }
          if (d) {
            vocab.add(w, {
              zh: (entry && entry.zh) || d.zh || '',
              phonetic: (entry && entry.phonetic) || d.phonetic || '',
              phoneticUk: (entry && entry.phoneticUk) || d.phoneticUk || '',
              phoneticUs: (entry && entry.phoneticUs) || d.phoneticUs || '',
              defs: (entry && entry.defs) || d.defs || [],
              enrichedAt: new Date().toISOString(),
            });
            done++;
          }
        } catch (_) {}
        finished++;
        if (finished % 5 === 0 || finished >= words.length) report();
      }
    };
    await Promise.all(Array.from({ length: 5 }, () => worker()));
    report();
    return done;
  }

  // 生词库导出：CSV / TXT，内容是「英文单词 + 中文意思」
  ipcMain.handle('vocab:export', async (e, { format = 'csv', rows = [], fields = {}, targetPath = '' }) => {
    const wantPhonetic = !!fields.phonetic;
    const wantMeaning = fields.meaning !== false;
    const stamp = new Date().toISOString().slice(0, 10);
    const ext = format === 'txt' || format === 'anki' ? 'txt' : 'csv';
    const name = format === 'anki' ? `生词本-Anki-${stamp}.txt` : `生词本-${stamp}.${ext}`;
    let outPath = '';
    if (targetPath && String(targetPath).trim()) {
      const p = String(targetPath).trim();
      // 输入的是完整文件名就直接用；是目录就自动拼上默认文件名
      outPath = path.extname(p).toLowerCase() === '.' + ext
        ? p
        : path.join(p, name);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
    } else {
      const r = await dialog.showSaveDialog({
        title: '导出单词本',
        defaultPath: path.join(dirs['export'] || dirs.base, name),
        filters: ext === 'txt' ? [{ name: '文本文件', extensions: ['txt'] }] : [{ name: 'CSV 文件', extensions: ['csv'] }],
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      outPath = r.filePath;
    }
    const list = (rows && rows.length ? rows : Object.values(vocab.all())).map((x) => ({ ...x }));
    // 导出前补齐缺的音标 / 中文，避免用户没点开过生词库就导出空白
    const settings = store.getSettings();
    const cache = path.join(dirs.base, 'dict-cache.json');
    send('vocab-export-progress', { percent: 5, message: '准备导出' });
    let i = 0, finished = 0;
    const total = list.length || 1;
    const worker = async () => {
      while (i < list.length) {
        const it = list[i++];
        if ((!wantMeaning || it.zh) && (!wantPhonetic || it.phonetic)) {
          finished++;
          continue;
        }
        try {
          const d = await dict.lookup(it.word, settings, cache);
          if (d) {
            if (wantMeaning && !it.zh) it.zh = d.zh || '';
            if (wantPhonetic && !it.phonetic) it.phonetic = d.phonetic || '';
          }
        } catch (_) {}
        finished++;
        if (finished % 5 === 0 || finished >= list.length) {
          send('vocab-export-progress', { percent: 5 + Math.round(70 * finished / total), message: `补齐释义 ${finished}/${list.length}` });
        }
      }
    };
    await Promise.all(Array.from({ length: 8 }, () => worker()));
    send('vocab-export-progress', { percent: 80, message: '写入文件' });
    let text;
    const cols = ['word'].concat(wantPhonetic ? ['phonetic'] : []).concat(wantMeaning ? ['meaning'] : []);
    let mediaDir = '';
    let audioCount = 0;
    if (format === 'anki') {
      // 2.3.4：Anki 文本；可选每个词配一个发音 mp3（放在同名 .media 文件夹，要复制到 Anki 的 collection.media）
      const audio = {};
      if (fields.audio) {
        mediaDir = outPath.replace(/\.txt$/i, '') + '.media';
        fs.mkdirSync(mediaDir, { recursive: true });
        let k = 0, n = 0;
        const s = store.getSettings();
        const voice = s.voice === 'original' ? s.lastVoice || tts.DEFAULT_VOICE : s.voice;
        const work = async () => {
          while (k < list.length) {
            const it = list[k++];
            try {
              const r = await tts.ensure(it.word, { voice, rate: 1, pitch: s.pitch, volume: s.volume }, dirs.tts);
              const nameMp3 = anki.soundName(it.word);
              fs.copyFileSync(r.file, path.join(mediaDir, nameMp3));
              audio[it.word] = nameMp3;
              audioCount++;
            } catch (_) {}
            n++;
            if (n % 5 === 0 || n >= list.length) send('vocab-export-progress', { percent: 80 + Math.round((15 * n) / (list.length || 1)), message: `生成发音 ${n}/${list.length}` });
          }
        };
        await Promise.all(Array.from({ length: 4 }, () => work()));
      }
      text = anki.buildAnkiTsv(list.map((x) => ({ ...x, phonetic: wantPhonetic ? x.phonetic : '', zh: wantMeaning ? x.zh : '' })), { audio });
    } else if (format === 'txt') {
      text = list.map((x) => cols.map((c) => String((c === 'word' ? x.word : c === 'phonetic' ? x.phonetic : x.zh) || '').replace(/\t/g, ' ')).join('\t')).join('\n');
    } else {
      const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      text = cols.join(',') + '\n' + list.map((x) => cols.map((c) => esc((c === 'word' ? x.word : c === 'phonetic' ? x.phonetic : x.zh) || '')).join(',')).join('\n');
    }
    // Anki 的文件头要在第一行，不加 BOM
    fs.writeFileSync(outPath, (format === 'anki' ? '' : '\ufeff') + text, 'utf8');
    send('vocab-export-progress', { percent: 100, message: '导出完成' });
    return { ok: true, path: outPath, count: list.length, mediaDir, audioCount };
  });

  /** 从 txt / pdf / docx / csv 里抽英文单词进生词库（重复只留一个） */
  ipcMain.handle('vocab:import', async (e) => {
    const r = await dialog.showOpenDialog(win, {
      title: '导入生词（从文件里提取英文单词）',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '文本 / 表格 / Anki 导出', extensions: ['txt', 'tsv', 'md', 'pdf', 'docx', 'csv'] }],
    });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const texts = [];
    for (const p of r.filePaths) {
      const ext = path.extname(p).toLowerCase();
      let raw = '';
      try {
        if (ext === '.pdf') raw = await readPdf(p);
        else if (ext === '.docx') raw = await readDocx(p);
        else raw = fs.readFileSync(p, 'utf8');
      } catch (err) {
        throw new Error(`读取 ${path.basename(p)} 失败：${err.message}`);
      }
      texts.push(raw);
    }
    // 2.3.4：Anki 导出的纯文本 / TSV 按列读（第一列单词、第二列释义），其余照旧从文本里抽词
    const ankiTexts = texts.filter((t) => anki.looksLikeAnki(t));
    if (ankiTexts.length) {
      const words = [];
      const meanings = {};
      for (const t of ankiTexts) {
        const r = anki.parseAnkiText(t);
        words.push(...r.words);
        Object.assign(meanings, r.meanings);
      }
      const rest = texts.filter((t) => !anki.looksLikeAnki(t));
      const uniq = [...new Set(words.concat(rest.length ? parseWordList(rest) : []))];
      return { ok: true, words: uniq, total: uniq.length, meanings, anki: true };
    }
    const uniq = parseWordList(texts);
    return { ok: true, words: uniq, total: uniq.length };
  });

  ipcMain.handle('vocab:mark', (e, { word, correct = 0, wrong = 0, seen = 0, zh = '', source = '', rating = null }) => {
    // 2.3.1：带评级时先按 FSRS 排下次复习（新词会顺带记下中文和来源）
    if (rating && modules.srs) modules.srs.applyReview({ word, rating, zh, source });
    const payload = {};
    // 从考试词表第一次进生词本的词：记下中文和来源（已有的词不覆盖）
    if (!vocab.get(word)) {
      if (zh) payload.zh = zh;
      if (source) payload.source = source;
    }
    if (correct) payload.correct = correct;
    if (wrong) payload.wrong = wrong;
    if (seen || correct || wrong) payload.seen = seen || 1;
    return vocab.add(word, payload);
  });

  ipcMain.handle('vocab:removeMany', (e, { words = [] } = {}) => {
    for (const w of words) vocab.remove(w);
    return { removed: words.length };
  });

  ipcMain.handle('vocab:add', (e, { word, reason = 'wrong', sentence = '', senZh = '', zh = '' }) => {
    const payload = { sentence, senZh, zh };
    if (reason === 'wrong') payload.wrong = 1;
    else if (reason === 'peek') payload.peek = 1;
    return vocab.add(word, payload);
  });

  ipcMain.handle('vocab:enrich', (e, { words = [] } = {}) => enrichVocabWords(words, (p) => {
    try { e.sender.send('vocab-enrich-progress', p); } catch (_) {}
  }));
  ipcMain.handle('vocab:addMany', (e, { words = [], reason = 'import', meanings = null } = {}) => {
    const n = vocab.addMany(words, reason === 'import' ? {} : {});
    // Anki 导入带来的释义：只补给还没有中文的词
    if (meanings && typeof meanings === 'object') {
      for (const w of words) {
        const k = String(w || '').toLowerCase().trim();
        const zh = meanings[w] || meanings[k];
        const cur = vocab.get(k);
        if (zh && cur && !cur.zh) vocab.add(k, { zh: String(zh).slice(0, 200) });
      }
    }
    return { added: n };
  });
  ipcMain.handle('vocab:remove', (e, word) => vocab.remove(word));
  ipcMain.handle('vocab:clear', () => { vocab.clear(); return true; });
  ipcMain.handle('vocab:list', () => vocab.all());
  ipcMain.handle('vocab:seen', (e, word) => vocab.add(word, { seen: 1 }));
  ipcMain.handle('spelling:set', (e, stats) => { store.setSpellingStats(stats); return stats; });

  // Q17 / Q35：手动保存练习摘要（Markdown）：弹保存对话框，由用户选位置；渲染进程只传文本和建议文件名
  ipcMain.handle('text:save', async (e, { defaultName, text } = {}) => {
    const name = String(defaultName || 'summary.md').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 80) || 'summary.md';
    // 界面自检里没法点系统对话框：测试脚本预先设好保存位置
    const r =
      process.env.SMOKE_SCRIPT && global.__smokeSaveTo
        ? { canceled: false, filePath: global.__smokeSaveTo }
        : await dialog.showSaveDialog(win, {
            title: '保存练习摘要',
            defaultPath: path.join(dirs.export, name),
            filters: [{ name: 'Markdown', extensions: ['md'] }],
          });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, String(text || '').slice(0, 2 * 1024 * 1024), 'utf8');
    return r.filePath;
  });

  ipcMain.handle('dialog:savePath', async (e, { defaultName }) => {
    const r = await dialog.showSaveDialog(win, {
      title: '保存文件',
      defaultPath: path.join(dirs.export, defaultName || 'export.mp3'),
    });
    return r.canceled ? null : r.filePath;
  });
  ipcMain.handle('file:copy', async (e, { from, to }) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    return to;
  });
}
