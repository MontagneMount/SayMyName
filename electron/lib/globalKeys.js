/**
 * 2.6.1 全局快捷键：应用在后台也能用。默认用不容易冲突的 Ctrl+Alt 组合；注册失败（被别的程序占用）的会报告出来。
 */
const DEFAULT_GLOBAL = {
  play: 'Ctrl+Alt+Space',
  next: 'Ctrl+Alt+Right',
  prev: 'Ctrl+Alt+Left',
  record: 'Ctrl+Alt+R',
  mini: 'Ctrl+Alt+M',
};
const LABELS = {
  play: '播放当前句',
  next: '下一句',
  prev: '上一句',
  record: '开始 / 停止跟读',
  mini: '打开 / 关闭迷你窗',
};

const KEY_ALIASES = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  win: 'Super',
  super: 'Super',
  cmd: 'Command',
  command: 'Command',
  space: 'Space',
  left: 'Left',
  right: 'Right',
  up: 'Up',
  down: 'Down',
  '→': 'Right',
  '←': 'Left',
  '↑': 'Up',
  '↓': 'Down',
};
const MODS = new Set(['Ctrl', 'Alt', 'Shift', 'Super', 'Command']);

/** 'ctrl + alt + →' → 'Ctrl+Alt+Right'；必须至少一个修饰键加一个普通键，否则返回 null（单键全局快捷键会抢走正常输入） */
function normalizeAccel(s) {
  const parts = String(s || '')
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => KEY_ALIASES[p.toLowerCase()] || (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)));
  if (parts.length < 2) return null;
  const mods = parts.slice(0, -1);
  const key = parts[parts.length - 1];
  if (!mods.every((m) => MODS.has(m)) || MODS.has(key)) return null;
  if (
    !/^([A-Z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Left|Right|Up|Down|Home|End|PageUp|PageDown|Insert|Delete|Enter|Tab|Backspace|[,./;'[\]\\`=-])$/.test(
      key,
    )
  )
    return null;
  const order = ['Ctrl', 'Command', 'Alt', 'Shift', 'Super'];
  return [...new Set(mods)]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .concat(key)
    .join('+');
}

/** 合并用户配置和默认值；重复的组合只保留第一个 */
function resolveGlobal(user = {}) {
  const out = {};
  const used = new Set();
  for (const k of Object.keys(DEFAULT_GLOBAL)) {
    const a = normalizeAccel(user[k] != null ? user[k] : DEFAULT_GLOBAL[k]);
    if (!a || used.has(a)) continue;
    used.add(a);
    out[k] = a;
  }
  return out;
}

/** 注册：gs 是 electron 的 globalShortcut；返回 { ok:[], failed:[{action, accel}] } */
function registerAll(gs, map, onAction) {
  gs.unregisterAll();
  const ok = [];
  const failed = [];
  for (const [action, accel] of Object.entries(map)) {
    let done = false;
    try {
      done = gs.register(accel, () => onAction(action));
    } catch (_) {
      done = false;
    }
    (done ? ok : failed).push({ action, accel, label: LABELS[action] });
  }
  return { ok, failed };
}

module.exports = { DEFAULT_GLOBAL, LABELS, normalizeAccel, resolveGlobal, registerAll };
