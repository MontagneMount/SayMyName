/**
 * AI 模型设置 IPC（规划 2.2.5）
 * llm:presets ()                         → 预设服务商列表
 * llm:list    ()                         → { providers: [{ …, hasKey }], routes, secrets: { encrypted } }
 * llm:save    ({ provider, apiKey? })    → 新增或修改一个服务；apiKey 传字符串才改（'' 表示清除），不传就保留原来的
 * llm:remove  (id)                       → 删除服务和它的 Key，指向它的用途改回默认
 * llm:routes  (routes)                   → 设置用途路由 { translate, explain, chat, generate, default }
 * llm:test    (id)                       → { ok, text, ms, model }
 * llm:usage   ()                         → 今日 / 近 30 天请求数和 token 用量
 * 明文 Key 只进不出：渲染进程永远拿不到已保存的 Key。
 */
const { PRESETS, ROUTES, normalizeProvider, defaultProvider } = require('../lib/llm');

function register(ipcMain, ctx) {
  const llm = () => ctx.getLlm();
  const secrets = () => ctx.getSecrets();
  const settings = () => ctx.getSettings() || {};
  const listOf = () => (Array.isArray(settings().llmProviders) ? settings().llmProviders.map(normalizeProvider) : []);

  function view() {
    return {
      providers: listOf().map((p) => ({
        ...p,
        hasKey: secrets().has(p.id, { bind: p.baseUrl }),
        keyStale: secrets().stale(p.id, { bind: p.baseUrl }),
      })),
      routes: { ...(settings().llmRoutes || {}) },
      defaultId: (defaultProvider(listOf()) || {}).id || null,
      routeNames: ROUTES,
      secrets: secrets().status(),
    };
  }

  ipcMain.handle('llm:presets', () => PRESETS);
  ipcMain.handle('llm:list', () => view());

  ipcMain.handle('llm:save', (e, { provider, apiKey } = {}) => {
    if (!provider || typeof provider !== 'object') throw new Error('缺少服务配置');
    const p = normalizeProvider(provider);
    if (p.baseUrl && !/^https?:\/\//i.test(p.baseUrl)) throw new Error('接口地址要以 http:// 或 https:// 开头');
    const list = listOf();
    const i = list.findIndex((x) => x.id === p.id);
    if (i >= 0) list[i] = p;
    else list.push(p);
    if (typeof apiKey === 'string') secrets().set(p.id, apiKey.trim(), { bind: p.baseUrl });
    ctx.setSettings({ llmProviders: list });
    return { ...view(), saved: p.id };
  });

  ipcMain.handle('llm:remove', (e, id) => {
    const list = listOf().filter((p) => p.id !== id);
    const routes = { ...(settings().llmRoutes || {}) };
    for (const k of Object.keys(routes)) if (routes[k] === id) delete routes[k];
    secrets().remove(id);
    ctx.setSettings({ llmProviders: list, llmRoutes: routes });
    return view();
  });

  ipcMain.handle('llm:routes', (e, routes) => {
    const ids = new Set(listOf().map((p) => p.id));
    const out = {};
    for (const k of [...Object.keys(ROUTES), 'default']) {
      const v = routes && routes[k];
      if (v && (ids.has(v) || v === 'off')) out[k] = v;
    }
    ctx.setSettings({ llmRoutes: out });
    return view();
  });

  ipcMain.handle('llm:test', async (e, id) => llm().test(id));
  ipcMain.handle('llm:usage', () => llm().usage());
}

module.exports = { register };
