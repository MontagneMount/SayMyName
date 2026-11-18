/**
 * 敏感信息存储（规划 2.2.5 / 约定 D）：API Key 等用 Electron safeStorage 加密后再落盘。
 * 文件：userdata/secrets.json  { schemaVersion: 1, items: { <id>: { v: 'safe', data: '<base64>', bind?: '<接口地址>' } } }
 * - Windows 上 safeStorage 底层是 DPAPI，和当前 Windows 用户绑定：拷到另一台电脑后解不开，需要重新填。
 * - 审查 2026-11-17：safeStorage 不可用时 Key 只放在内存里、本次运行有效，绝不以可逆编码写盘；
 *   老版本留下的 base64 条目读进内存后立即从文件里删掉。
 * - Key 和保存时的接口地址绑定（bind）：服务的地址改了（包括恢复备份带来的同 id、不同地址的服务），旧 Key 不再拿出来用，
 *   要重新填一次，避免把 Key 发到新的地址。
 * 明文 Key 不经过渲染进程：界面只拿到 has(id)。
 */
const { readJson, writeJsonAtomic } = require('./jsonfile');

const SCHEMA = 1;

/** 绑定用的地址：去空格、去结尾斜杠、协议和主机小写 */
function bindKey(url) {
  const s = String(url || '')
    .trim()
    .replace(/\/+$/, '');
  const m = /^([a-z]+:\/\/[^/]+)(.*)$/i.exec(s);
  return m ? m[1].toLowerCase() + m[2] : s;
}

function createSecrets(file, { safeStorage } = {}) {
  let state = readJson(file, null);
  if (!state || typeof state !== 'object' || !state.items) state = { schemaVersion: SCHEMA, items: {} };
  /** 只在内存里的 Key（系统加密不可用时） */
  const mem = new Map();

  const canEncrypt = () => {
    try {
      return !!(safeStorage && safeStorage.isEncryptionAvailable());
    } catch (_) {
      return false;
    }
  };
  const save = () => writeJsonAtomic(file, state);

  // 老版本的 base64 条目：挪进内存，文件里删掉
  let purged = false;
  for (const [id, it] of Object.entries(state.items)) {
    if (it && it.v === 'safe') continue;
    if (it && it.v === 'b64') {
      try {
        mem.set(id, { value: Buffer.from(it.data, 'base64').toString('utf8'), bind: it.bind });
      } catch (_) {}
    }
    delete state.items[id];
    purged = true;
  }
  if (purged) {
    try {
      save();
    } catch (_) {}
  }

  function raw(id) {
    if (mem.has(id)) return mem.get(id);
    const it = state.items[id];
    if (!it) return null;
    try {
      return { value: safeStorage.decryptString(Buffer.from(it.data, 'base64')), bind: it.bind };
    } catch (_) {
      return null; // 换了电脑或 Windows 用户：解不开，当作没填
    }
  }
  /** opts.bind 给了：只有保存时绑定的地址一样才算数（老条目没有 bind 时照旧可用，启动时 bindLegacy 会补上） */
  const matches = (rec, opts) => !opts || opts.bind == null || rec.bind == null || rec.bind === bindKey(opts.bind);

  return {
    set(id, value, { bind } = {}) {
      if (!id) throw new Error('secret id 不能为空');
      const v = String(value == null ? '' : value);
      const b = bind == null ? undefined : bindKey(bind);
      mem.delete(id);
      if (!v) {
        delete state.items[id];
      } else if (canEncrypt()) {
        state.items[id] = {
          v: 'safe',
          data: safeStorage.encryptString(v).toString('base64'),
          ...(b ? { bind: b } : {}),
        };
      } else {
        delete state.items[id];
        mem.set(id, { value: v, bind: b });
      }
      save();
    },
    get(id, opts) {
      const rec = raw(id);
      if (!rec || !rec.value) return '';
      return matches(rec, opts) ? rec.value : '';
    },
    has(id, opts) {
      if (!mem.has(id) && !state.items[id]) return false;
      if (!opts || opts.bind == null) return true;
      const b = (mem.get(id) || state.items[id]).bind;
      return b == null || b === bindKey(opts.bind);
    },
    /** 存了 Key 但地址变了（需要重新填） */
    stale(id, opts) {
      return (mem.has(id) || !!state.items[id]) && !this.has(id, opts);
    },
    /** 启动时：没有绑定的老条目绑到当前服务地址（在任何恢复操作之前调用） */
    bindLegacy(providers) {
      let changed = false;
      for (const p of providers || []) {
        if (!p || !p.id || !p.baseUrl) continue;
        const it = state.items[p.id];
        if (it && it.bind == null) {
          it.bind = bindKey(p.baseUrl);
          changed = true;
        }
        const m = mem.get(p.id);
        if (m && m.bind == null) m.bind = bindKey(p.baseUrl);
      }
      if (changed) save();
      return changed;
    },
    remove(id) {
      mem.delete(id);
      if (state.items[id]) {
        delete state.items[id];
        save();
      }
    },
    status() {
      const encrypted = canEncrypt();
      return { encrypted, sessionOnly: !encrypted, count: Object.keys(state.items).length + mem.size };
    },
  };
}

module.exports = { createSecrets, bindKey };
