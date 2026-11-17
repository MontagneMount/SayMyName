/**
 * 3.2 网页版平台实现（占位）：和 Electron 的 window.api 同一组方法名。
 * 现在实现了设置（localStorage）、素材增删改排序（IndexedDB，见 webStore.js）和平台信息，其余方法统一返回
 * 「网页版暂不支持」的失败 Promise；on* 订阅返回空的取消函数。以后逐个换成真正的实现
 * （IndexedDB 存储、WebGPU 识别、代理 TTS 等，见 notes 里 3.2 的方案）。
 */
import { createDocStore } from './webStore.js';
import { buildWebDoc } from './webImport.js';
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

export { UNSUPPORTED };
