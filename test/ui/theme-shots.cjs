// 界面自检：明暗两种主题下逐个界面截图，并在页面里计算关键文字的对比度（WCAG）。
// 由 electron/main.js 的 SMOKE_SCRIPT 钩子在主进程里加载执行；用法见 run-theme-shots.ps1。
const path = require('path');

const OUT = process.env.SHOT_DIR || path.join(__dirname, 'screenshots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 在渲染进程里执行：给一组选择器算前景色和实际背景色的对比度
const CONTRAST_JS = (selectors) => `(() => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { const layers = []; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } } let base = { r: 255, g: 255, b: 255 }; for (let i = layers.length - 1; i >= 0; i--) { const c = layers[i]; base = { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a) }; } return base; };
  const out = {};
  for (const sel of ${JSON.stringify(selectors)}) {
    const el = document.querySelector(sel);
    if (!el) { out[sel] = null; continue; }
    const fg = parse(getComputedStyle(el).color); const bg = bgOf(el);
    const L1 = lum(fg), L2 = lum(bg);
    out[sel] = Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100;
  }
  return out;
})()`;

const WAIT_JS = (cond, ms = 8000) =>
  `(async () => { const t0 = Date.now(); while (Date.now() - t0 < ${ms}) { if (${cond}) return true; await new Promise((r) => setTimeout(r, 100)); } return false; })()`;

// 每个界面：怎么进入（JS）、截图名、要检查对比度的选择器
const VIEWS = [
  {
    name: 'study',
    go: `document.querySelectorAll('.tab')[0].click()`,
    check: [
      '.lib-title',
      '.lib-meta',
      '.lib-item:not(.active) .lib-icon',
      '.btn.primary',
      '.tab.active',
      '.mode-btn:not(.on)',
      '.mode-btn.on',
      '.row-zh',
      '.sidebar-title',
    ],
  },
  {
    name: 'spelling',
    go: `document.querySelectorAll('.tab')[1].click()`,
    check: ['.seg-tab.active', '.seg-tab:not(.active)', '.spell-input'],
  },
  {
    name: 'vocab',
    go: `document.querySelectorAll('.tab')[2].click()`,
    check: ['.btn.primary', '.modal-hint, .vocab-empty, .empty-hint'],
  },
  {
    name: 'settings',
    go: `document.querySelector('.iconb[title="设置"]') && document.querySelector('.iconb[title="设置"]').click()`,
    check: ['.field label, .set-label', '.btn'],
  },
];
// 后续新增的界面在 extra-views.cjs 里追加（文件存在才加载）
try {
  VIEWS.push(...require('./extra-views.cjs'));
} catch (_) {}

module.exports = async ({ capture, eval: rawEv }) => {
  const result = { shots: [], contrast: {}, errors: [] };
  // 界面脚本抛错时把错误信息带回来（不然只有 Script failed to execute）；包不起来的语句脚本按原样执行
  const ev = async (code) => {
    let r;
    try {
      r = await rawEv(`(async () => { try { return { ok: await (${code}\n) }; } catch (e) { return { err: String((e && e.message) || e) }; } })()`);
    } catch (_) {
      return rawEv(code);
    }
    if (r && r.err !== undefined) throw new Error(r.err);
    return r && r.ok;
  };
  // 只跑部分界面：SHOT_ONLY=sources,queue-pause（调试用）
  const only = (process.env.SHOT_ONLY || '').split(',').filter(Boolean);
  const views = only.length ? VIEWS.filter((v) => only.includes(v.name)) : VIEWS;
  // 有人在用这台电脑、别的窗口在前台时，测试窗口拿不到系统焦点，:focus 样式和键盘操作会失效；用 CDP 让页面始终当作有焦点
  try {
    const wc = require('electron').webContents.getAllWebContents()[0];
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
    await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  } catch (_) {
    /* 拿不到调试接口就按原样跑 */
  }
  await ev(WAIT_JS(`document.querySelector('.lib-item')`));
  for (const theme of ['light', 'dark']) {
    const cur = await ev(`document.documentElement.getAttribute('data-theme') || 'light'`);
    if (cur !== theme) {
      await ev(`[...document.querySelectorAll('.iconb')].find((b) => (b.title || '').includes('模式')).click()`);
      await ev(WAIT_JS(`document.documentElement.getAttribute('data-theme') === '${theme}'`));
    }
    await sleep(400);
    const c = (result.contrast[theme] = {});
    for (const v of views) {
      let afterDone = false;
      try {
        // go 可以是函数：先在主进程里做准备（比如起假 AI 服务），再返回要在界面里执行的 JS
        await ev(typeof v.go === 'function' ? await v.go() : v.go);
        await sleep(v.wait || 900);
        result.shots.push(await capture(path.join(OUT, `${theme}-${v.name}.png`)));
        if (v.check && v.check.length) c[v.name] = await ev(CONTRAST_JS(v.check));
        // 功能断言：表达式为假就记一条错误
        if (v.expect && !(await ev(v.expect))) {
          const diag = await ev(`window.__diag || ''`).catch(() => '');
          result.errors.push(`${theme}/${v.name}: 断言失败 ${v.expect}${diag ? ' ｜ ' + diag : ''}`);
        }
        await ev(`delete window.__diag`).catch(() => {});
        afterDone = true;
        if (v.after) await ev(v.after);
      } catch (e) {
        result.errors.push(`${theme}/${v.name}: ${e.message}`);
        // 断言或脚本失败也要收尾（比如把界面语言改回中文），免得拖累后面的界面
        if (v.after && !afterDone) await ev(v.after).catch(() => {});
      }
    }
    // 删除确认弹窗（ConfirmDialog）：右键素材 → 删除 → 截图 → 取消
    try {
      await ev(`document.querySelectorAll('.tab')[0].click()`);
      await sleep(500);
      await ev(
        `document.querySelector('.lib-item').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 90, clientY: 210 }))`,
      );
      await ev(WAIT_JS(`document.querySelector('.lib-menu')`));
      await sleep(200);
      result.shots.push(await capture(path.join(OUT, `${theme}-lib-menu.png`)));
      c['lib-menu'] = await ev(CONTRAST_JS(['.lib-menu button', '.lib-menu button.danger']));
      await ev(`document.querySelector('.lib-menu button.danger').click()`);
      await ev(WAIT_JS(`document.querySelector('.confirm-modal')`));
      await sleep(300);
      result.shots.push(await capture(path.join(OUT, `${theme}-confirm.png`)));
      c.confirm = await ev(
        CONTRAST_JS([
          '.confirm-modal .modal-title',
          '.confirm-modal .modal-hint',
          '.confirm-modal .modal-foot .btn:not(.primary)',
          '.confirm-modal .btn.primary.danger',
        ]),
      );
      // 键盘焦点要看得见
      c.confirmFocusRing = await ev(
        `(() => { const b = document.activeElement; const s = getComputedStyle(b); return { focused: b.className, outline: s.outlineStyle + ' ' + s.outlineWidth, shadow: s.boxShadow }; })()`,
      );
      await ev(`document.querySelector('.confirm-modal .modal-foot .btn:not(.primary)').click()`);
      await sleep(300);
    } catch (e) {
      result.errors.push(`${theme}/confirm: ${e.message}`);
    }
  }
  return result;
};
