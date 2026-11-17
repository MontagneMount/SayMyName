/**
 * 3.2 网页版平台实现（占位）：和 Electron 的 window.api 同一组方法名。
 * 现在实现了设置（localStorage）、素材增删改排序（IndexedDB，见 webStore.js）和平台信息，其余方法统一返回
 * 「网页版暂不支持」的失败 Promise；on* 订阅返回空的取消函数。以后逐个换成真正的实现
 * （IndexedDB 存储、WebGPU 识别、代理 TTS 等，见 notes 里 3.2 的方案）。
 */
import { createDocStore } from './webStore.js';
import { buildWebDoc, buildWebFileDoc, WEB_FILE_ACCEPT } from './webImport.js';
import { listVoices } from '../lib/webSpeech.js';

const UNSUPPORTED = '网页版暂不支持这个功能';
const SETTINGS_KEY = 'ms.settings';

function readSettings(storage) {
  try {
    return JSON.parse(storage.getItem(SETTINGS_KEY) || '{}') || {};
  } catch (_) {
    return {};
  }
}

export function createWebPlatform({ storage = typeof localStorage !== 'undefined' ? localStorage : null, docs } = {}) {
  const mem = new Map();
  const docStore = docs || createDocStore();
  const store = storage || { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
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
    getDocs: () => docStore.getDocs(),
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
    input.accept = WEB_FILE_ACCEPT;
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

export { UNSUPPORTED };
