/**
 * 3.2 网页版存储（Q73 默认先做存储）：素材列表存在浏览器的 IndexedDB 里，和桌面端 store.js 的
 * getDocs / getDoc / upsertDoc / updateDoc / removeDoc / reorderDocs 行为一致（新素材排在最前面、
 * reorder 时没列出的素材补在后面不丢）。没有 IndexedDB 的环境（测试、隐私模式）退回内存。
 * 只存素材文字和时间轴；音频、录音以后另放（Cache Storage / OPFS），不在这里。
 */
const DB_NAME = 'm-shadow';
const DB_VERSION = 2; // 2：加 recs 表（网页版跟读录音）
const DOCS = 'docs';
const RECS = 'recs';

const req2p = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/** IndexedDB 后端：一个 docs 表，主键 id */
export function createIdbBackend(idb, name = DB_NAME) {
  let dbp = null;
  const db = () => {
    if (!dbp) {
      const r = idb.open(name, DB_VERSION);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(DOCS)) r.result.createObjectStore(DOCS, { keyPath: 'id' });
        if (!r.result.objectStoreNames.contains(RECS)) r.result.createObjectStore(RECS, { keyPath: 'id' });
      };
      dbp = req2p(r);
    }
    return dbp;
  };
  const txOn = async (name, mode, fn) => fn((await db()).transaction(name, mode).objectStore(name));
  const tx = (mode, fn) => txOn(DOCS, mode, fn);
  return {
    kind: 'indexeddb',
    getAll: () => tx('readonly', (s) => req2p(s.getAll())),
    get: (id) => tx('readonly', (s) => req2p(s.get(id))),
    put: (rec) => tx('readwrite', (s) => req2p(s.put(rec))),
    delete: (id) => tx('readwrite', (s) => req2p(s.delete(id))),
    putRec: (rec) => txOn(RECS, 'readwrite', (s) => req2p(s.put(rec))),
    getRec: (id) => txOn(RECS, 'readonly', (s) => req2p(s.get(id))),
    deleteRec: (id) => txOn(RECS, 'readwrite', (s) => req2p(s.delete(id))),
    recKeys: () => txOn(RECS, 'readonly', (s) => req2p(s.getAllKeys())),
  };
}

/** 内存后端（测试 / 没有 IndexedDB 时） */
export function createMemoryBackend() {
  const m = new Map();
  const recs = new Map(); // 录音是二进制，不走 JSON 克隆
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  return {
    kind: 'memory',
    getAll: async () => [...m.values()].map(clone),
    get: async (id) => clone(m.get(id)),
    put: async (rec) => void m.set(rec.id, clone(rec)),
    delete: async (id) => void m.delete(id),
    putRec: async (rec) => void recs.set(rec.id, rec),
    getRec: async (id) => recs.get(id),
    deleteRec: async (id) => void recs.delete(id),
    recKeys: async () => [...recs.keys()],
  };
}

export function defaultBackend() {
  try {
    if (typeof indexedDB !== 'undefined' && indexedDB) return createIdbBackend(indexedDB);
  } catch (_) {
    /* 隐私模式等打不开就用内存 */
  }
  return createMemoryBackend();
}

const strip = (rec) => {
  if (!rec) return null;
  const { _order, ...doc } = rec;
  return doc;
};

/** 和桌面端 store.js 同一组素材方法 */
export function createDocStore(backend = defaultBackend()) {
  const sorted = async () => (await backend.getAll()).sort((a, b) => (a._order ?? 0) - (b._order ?? 0));
  return {
    backend: backend.kind,
    async getDocs() {
      return (await sorted()).map(strip);
    },
    async getDoc(id) {
      return strip(await backend.get(id));
    },
    async upsertDoc(doc) {
      if (!doc || !doc.id) throw new Error('素材缺少 id');
      const old = await backend.get(doc.id);
      let order = old ? old._order : undefined;
      if (order === undefined) {
        const all = await backend.getAll();
        order = all.length ? Math.min(...all.map((d) => d._order ?? 0)) - 1 : 0;
      }
      await backend.put({ ...doc, _order: order });
      return doc;
    },
    async updateDoc(id, patch) {
      const old = await backend.get(id);
      if (!old) return null;
      const next = { ...old, ...(patch || {}), id, _order: old._order };
      await backend.put(next);
      return strip(next);
    },
    /** 删素材时把它的跟读录音一起删掉（录音 id = 素材id:句子id） */
    async removeDoc(id) {
      await backend.delete(id);
      if (backend.recKeys) {
        const keys = (await backend.recKeys()).filter((k) => String(k).startsWith(`${id}:`));
        for (const k of keys) await backend.deleteRec(k);
      }
    },
    /** 网页版跟读录音：每句只留最近一条（id = 素材id:句子id） */
    async saveRec({ docId, segId, bytes, mime }) {
      const rec = {
        id: `${docId}:${segId}`,
        docId,
        segId,
        mime: mime || 'audio/webm',
        bytes: new Uint8Array(bytes),
        at: Date.now(),
      };
      await backend.putRec(rec);
      return { id: rec.id, size: rec.bytes.byteLength };
    },
    async getRec({ docId, segId }) {
      return (await backend.getRec(`${docId}:${segId}`)) || null;
    },
    /** 3.2 存储情况：素材篇数、录音条数和大小（只算录音字节） */
    async usage() {
      const docs = await backend.getAll();
      const keys = backend.recKeys ? await backend.recKeys() : [];
      let recBytes = 0;
      for (const k of keys) {
        const r = await backend.getRec(k);
        if (r && r.bytes) recBytes += r.bytes.byteLength || r.bytes.length || 0;
      }
      return { docs: docs.length, recs: keys.length, recBytes };
    },
    /** 3.2 清理：删掉素材已经不在的录音（老版本删素材时没连带删），返回删了几条 */
    async cleanupRecs() {
      if (!backend.recKeys) return { removed: 0, bytes: 0 };
      const ids = new Set((await backend.getAll()).map((d) => d.id));
      let removed = 0;
      let bytes = 0;
      for (const k of await backend.recKeys()) {
        const docId = String(k).split(':')[0];
        if (ids.has(docId)) continue;
        const r = await backend.getRec(k);
        bytes += (r && r.bytes && (r.bytes.byteLength || r.bytes.length)) || 0;
        await backend.deleteRec(k);
        removed++;
      }
      return { removed, bytes };
    },
    async reorderDocs(ids) {
      const all = await sorted();
      if (!Array.isArray(ids) || !ids.length) return all.map(strip);
      const map = new Map(all.map((d) => [d.id, d]));
      const next = ids.map((id) => map.get(id)).filter(Boolean);
      all.forEach((d) => {
        if (!ids.includes(d.id)) next.push(d);
      });
      for (let i = 0; i < next.length; i++) {
        if (next[i]._order !== i) await backend.put({ ...next[i], _order: i });
      }
      return next.map(strip);
    },
  };
}
