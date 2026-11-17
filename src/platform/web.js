/**
 * 3.2 网页版平台实现（占位）：和 Electron 的 window.api 同一组方法名。
 * 现在只实现了不需要本机能力的几个（设置存 localStorage、平台信息），其余方法统一返回
 * 「网页版暂不支持」的失败 Promise；on* 订阅返回空的取消函数。以后逐个换成真正的实现
 * （IndexedDB 存储、WebGPU 识别、代理 TTS 等，见 notes 里 3.2 的方案）。
 */
const UNSUPPORTED = '网页版暂不支持这个功能';
const SETTINGS_KEY = 'ms.settings';

function readSettings(storage) {
  try {
    return JSON.parse(storage.getItem(SETTINGS_KEY) || '{}') || {};
  } catch (_) {
    return {};
  }
}

export function createWebPlatform({ storage = typeof localStorage !== 'undefined' ? localStorage : null } = {}) {
  const mem = new Map();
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
    getDocs: async () => [],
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
