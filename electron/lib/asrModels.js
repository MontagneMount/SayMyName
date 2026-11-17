/**
 * 识别模型列表（审查 2026-11-17 高优先级 d）：设置页只在模型文件真的随包带着时才写「内置」。
 * status：builtin 安装包里有 / downloaded 已下载到数据目录 / download 本机还没有，第一次用要联网下载 / custom 自己放的
 */
const DEFAULT_MODELS = [
  { id: 'Xenova/whisper-small.en', name: 'whisper-small.en', size: 250 * 1024 * 1024 },
  { id: 'Xenova/whisper-tiny.en', name: 'whisper-tiny.en', size: 42 * 1024 * 1024 },
];
const isDefault = (id) => DEFAULT_MODELS.some((m) => m.id === id);

/**
 * @param {{ id, name, size, root: 'bundle' | 'user' }[]} found 扫描到的模型（目录里有 config.json）
 * @returns {{ id, name, size, builtin: boolean, status: string }[]}
 */
function describeModels(found) {
  const out = [];
  const seen = new Set();
  for (const m of found || []) {
    if (!m || seen.has(m.id)) continue;
    seen.add(m.id);
    const status = m.root === 'bundle' ? 'builtin' : isDefault(m.id) ? 'downloaded' : 'custom';
    out.push({ id: m.id, name: m.name, size: m.size || 0, builtin: status === 'builtin', status });
  }
  for (const d of DEFAULT_MODELS) {
    if (seen.has(d.id)) continue;
    out.push({ ...d, builtin: false, status: 'download' });
  }
  return out;
}

module.exports = { DEFAULT_MODELS, describeModels };
