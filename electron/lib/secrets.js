/**
 * 敏感信息存储（规划 2.2.5 / 约定 D）：API Key 等用 Electron safeStorage 加密后再落盘。
 * 文件：userdata/secrets.json  { schemaVersion: 1, items: { <id>: { v: 'safe' | 'b64', data: '<base64>' } } }
 * - Windows 上 safeStorage 底层是 DPAPI，和当前 Windows 用户绑定：拷到另一台电脑后解不开，需要重新填。
 * - safeStorage 不可用时（极少数 Linux 环境、单元测试）退回 base64，只防“肉眼一扫就看到”，并在 status() 里标出来。
 * 明文 Key 不经过渲染进程：界面只拿到 has(id)。
 */
const { readJson, writeJsonAtomic } = require('./jsonfile');

const SCHEMA = 1;

function createSecrets(file, { safeStorage } = {}) {
  let state = readJson(file, null);
  if (!state || typeof state !== 'object' || !state.items) state = { schemaVersion: SCHEMA, items: {} };

  const canEncrypt = () => {
    try {
      return !!(safeStorage && safeStorage.isEncryptionAvailable());
    } catch (_) {
      return false;
    }
  };
  const save = () => writeJsonAtomic(file, state);

  return {
    set(id, value) {
      if (!id) throw new Error('secret id 不能为空');
      const v = String(value == null ? '' : value);
      if (!v) {
        delete state.items[id];
      } else if (canEncrypt()) {
        state.items[id] = { v: 'safe', data: safeStorage.encryptString(v).toString('base64') };
      } else {
        state.items[id] = { v: 'b64', data: Buffer.from(v, 'utf8').toString('base64') };
      }
      save();
    },
    get(id) {
      const it = state.items[id];
      if (!it) return '';
      try {
        if (it.v === 'safe') return safeStorage.decryptString(Buffer.from(it.data, 'base64'));
        return Buffer.from(it.data, 'base64').toString('utf8');
      } catch (_) {
        return ''; // 换了电脑或 Windows 用户：解不开，当作没填
      }
    },
    has(id) {
      return !!state.items[id];
    },
    remove(id) {
      if (state.items[id]) {
        delete state.items[id];
        save();
      }
    },
    status() {
      return { encrypted: canEncrypt(), count: Object.keys(state.items).length };
    },
  };
}

module.exports = { createSecrets };
