/**
 * 3.2 网页版平台实现（占位）：和 Electron 的 window.api 同一组方法名。
 * 现在实现了设置（localStorage）、素材增删改排序（IndexedDB，见 webStore.js）和平台信息，其余方法统一返回
 * 「网页版暂不支持」的失败 Promise；on* 订阅返回空的取消函数。以后逐个换成真正的实现
 * （IndexedDB 存储、WebGPU 识别、代理 TTS 等，见 notes 里 3.2 的方案）。
 */
import { createDocStore } from './webStore.js';
import { buildWebDoc, buildWebFileDoc, WEB_FILE_ACCEPT } from './webImport.js';
import { listVoices } from '../lib/webSpeech.js';
import { exportWebPack, importWebPack, previewWebPack, FORMAT } from './webPack.js';
import { WEB_DEMO_B64 } from './webDemoData.js';

const UNSUPPORTED = '网页版暂不支持这个功能';
const SETTINGS_KEY = 'ms.settings';

function readSettings(storage) {
  try {
    return JSON.parse(storage.getItem(SETTINGS_KEY) || '{}') || {};
  } catch (_) {
    return {};
  }
}

/** 网页版示范素材（只有文字和时间轴）：base64 → 字节 */
export function webDemoBytes() {
  const bin = atob(WEB_DEMO_B64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 地址栏带 ?nodemo 时不导入示范素材（自动测试用） */
const demoAllowed = () => typeof location === 'undefined' || !/[?&]nodemo\b/.test(location.search || '');

export function createWebPlatform({
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  docs,
  demo = demoAllowed(),
} = {}) {
  const mem = new Map();
  const docStore = docs || createDocStore();
  const store = storage || { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  // Q5 / Q60 网页版：第一次打开、浏览器里还没有素材时导入 3 篇示范（只一次；删掉后不再出现，老用户已有素材也不导入）
  let seeding = null;
  const seedDemo = () => {
    if (!demo) return Promise.resolve();
    if (!seeding)
      seeding = (async () => {
        if (readSettings(store).webDemoSeeded) return;
        const have = await docStore.getDocs();
        if (!have.length) {
          const r = importWebPack(webDemoBytes());
          for (const d of r.docs) await docStore.upsertDoc(d);
        }
        store.setItem(SETTINGS_KEY, JSON.stringify({ ...readSettings(store), webDemoSeeded: true }));
      })().catch(() => {});
    return seeding;
  };
  const impl = {
    platform: 'web',
    smoke: false,
    getSettings: async () => readSettings(store),
    setSettings: async (patch) => {
      const next = { ...readSettings(store), ...(patch || {}) };
      store.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    },
    storageBackend: docStore.backend,
    getDocs: async () => {
      await seedDemo();
      return docStore.getDocs();
    },
    getDoc: (id) => docStore.getDoc(id),
    updateDoc: (id, patch) => docStore.updateDoc(id, patch),
    removeDoc: async (id) => {
      await docStore.removeDoc(id);
    },
    reorderDocs: (ids) => docStore.reorderDocs(ids),
    voices: () => listVoices(),
    webRecSave: (req) => docStore.saveRec(req),
    webRecGet: (req) => docStore.getRec(req),
    // 3.2 浏览器存储情况 + 清理无主录音；quota / usage 来自 navigator.storage.estimate（浏览器给的估算，没有就不显示）
    webStorageInfo: async () => {
      const u = await docStore.usage();
      let est = null;
      try {
        if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate)
          est = await navigator.storage.estimate();
      } catch (_) {
        est = null;
      }
      return { ...u, backend: docStore.backend, used: est ? est.usage || 0 : null, quota: est ? est.quota || 0 : null };
    },
    webCleanup: () => docStore.cleanupRecs(),
    // 3.2 粘贴导入：只断句和估算时间轴，存进 IndexedDB（翻译、配音要桌面版）
    importText: async ({ text, title, lang } = {}) => {
      const s = readSettings(store);
      const doc = buildWebDoc(text, {
        title,
        lang: lang || s.learnLang || 'en',
        wpm: s.wpm || 150,
        gap: s.gap ?? 0.35,
      });
      await docStore.upsertDoc(doc);
      return doc;
    },
    // 3.2 文件导入（Q82）：浏览器的选文件框，只收 TXT / SRT / VTT / LRC；返回 { name, text }（toString 是文件名，
    // 界面里按「路径」显示名字的地方不用改）
    pickFiles: () => pickTextFiles(),
    importFile: async (file) => {
      if (!file || typeof file.text !== 'string') throw new Error(UNSUPPORTED);
      const s = readSettings(store);
      const doc = buildWebFileDoc(file, { lang: s.learnLang || 'en', wpm: s.wpm || 150, gap: s.gap ?? 0.35 });
      await docStore.upsertDoc(doc);
      return doc;
    },
    // 3.2 素材包（Q84）：和桌面版同一个 .mspack 格式，只有文字和时间轴（配音、原声、录音不带）；
    // 导出直接让浏览器下载，导入走同一个选文件框
    packExport: async ({ docIds } = {}) => {
      const all = await docStore.getDocs();
      const ids = docIds && docIds.length ? docIds : all.map((d) => d.id);
      const picked = [];
      for (const id of ids) {
        const d = await docStore.getDoc(id);
        if (d) picked.push(d);
      }
      // 导出全部（设置里的备份）用「素材备份_日期」当包名，单篇用素材标题
      const meta = docIds && docIds.length ? {} : { title: `素材备份 ${new Date().toISOString().slice(0, 10)}` };
      const r = exportWebPack(picked, { meta, app: { version: 'web' } });
      downloadBytes(r.bytes, r.name);
      return { file: r.name, bytes: r.bytes.length, docs: r.docs, audio: 0, web: true };
    },
    // 3.2 导入前逐篇预览（Q85）：标出这个浏览器里已经导入过的篇目（同一个包 id + 包内 id）
    packPreview: async (file) => {
      if (!file || !(file.bytes instanceof Uint8Array)) throw new Error(UNSUPPORTED);
      const r = previewWebPack(file.bytes);
      const have = new Set(
        (await docStore.getDocs()).filter((d) => d.pack && d.pack.id).map((d) => `${d.pack.id}/${d.pack.docId}`),
      );
      return { ...r, docs: r.docs.map((d) => ({ ...d, imported: have.has(`${r.pack.id}/${d.id}`) })) };
    },
    packImport: async (file, { only = null } = {}) => {
      if (!file || !(file.bytes instanceof Uint8Array)) throw new Error(UNSUPPORTED);
      const r = importWebPack(file.bytes, { only });
      for (const d of r.docs) await docStore.upsertDoc(d);
      return r;
    },
    queueList: async () => ({ jobs: [], limits: {} }),
    protocolPending: async () => [],
    packPending: async () => [],
  };
  return new Proxy(impl, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      if (/^on[A-Z]/.test(prop)) return () => () => {};
      return () => Promise.reject(new Error(UNSUPPORTED));
    },
  });
}

/** 打开浏览器的选文件框，读成文字；取消返回 [] */
function pickTextFiles() {
  if (typeof document === 'undefined') return Promise.resolve([]);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = WEB_FILE_ACCEPT + ',.' + FORMAT;
    input.className = 'web-file-input';
    input.style.display = 'none';
    let done = false;
    const finish = async () => {
      if (done) return;
      done = true;
      const files = [...(input.files || [])];
      input.remove();
      const out = [];
      for (const f of files) {
        if (f.name.toLowerCase().endsWith('.' + FORMAT)) {
          const bytes = new Uint8Array(await f.arrayBuffer());
          out.push({ name: f.name, bytes, toString: () => f.name });
          continue;
        }
        const text = await f.text();
        out.push({ name: f.name, text, toString: () => f.name });
      }
      resolve(out);
    };
    input.addEventListener('change', finish);
    input.addEventListener('cancel', finish);
    document.body.appendChild(input);
    input.click();
  });
}

/** 让浏览器把字节下载成文件（测试时把最后一次下载记在 window.__lastDownload） */
function downloadBytes(bytes, name) {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return;
  const blob = new Blob([bytes], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (typeof window !== 'undefined') window.__lastDownload = { name, size: bytes.length, bytes };
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export { UNSUPPORTED };
