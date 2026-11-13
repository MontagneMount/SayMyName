/** 2.6.3 字体字号与无障碍：纯函数部分（单元测试覆盖） */

export const READING_SIZES = [13, 14, 15, 17, 19]; // 1–5 档，第 3 档 = 原来的 15px
export const READING_LEADINGS = { normal: 1.55, relaxed: 1.8, loose: 2.1 };
export const READING_FONTS = {
  sans: 'inherit',
  serif: 'Georgia, "Times New Roman", "Noto Serif", serif',
  // 阅读障碍友好：装了 OpenDyslexic / Lexend 就用；没装时退到字形区分度较高的 Verdana
  dyslexic: '"OpenDyslexic", "Lexend", "Atkinson Hyperlegible", Verdana, Tahoma, sans-serif',
};

export function readingVars({ readingSize = 3, readingLeading = 'normal', readingFont = 'sans' } = {}) {
  const i = Math.min(5, Math.max(1, Math.round(Number(readingSize) || 3))) - 1;
  return {
    '--reading-size': `${READING_SIZES[i]}px`,
    '--reading-line': String(READING_LEADINGS[readingLeading] || READING_LEADINGS.normal),
    '--reading-font': READING_FONTS[readingFont] || READING_FONTS.sans,
  };
}

export function applyReading(el, settings) {
  const vars = readingVars(settings);
  for (const k of Object.keys(vars)) el.style.setProperty(k, vars[k]);
  return vars;
}

/** 没有可见文字、也没有 aria-label 的按钮，用 title 补上 aria-label */
export function labelButton(b) {
  if (!b || b.getAttribute('aria-label')) return false;
  const title = b.getAttribute('title');
  if (!title || (b.textContent || '').trim()) return false;
  b.setAttribute('aria-label', title);
  return true;
}

export function labelIconButtons(root) {
  const run = () => root.querySelectorAll('button[title]:not([aria-label])').forEach(labelButton);
  run();
  if (typeof MutationObserver === 'undefined') return undefined;
  let t = null;
  const mo = new MutationObserver(() => {
    if (t) return;
    t = setTimeout(() => {
      t = null;
      run();
    }, 120);
  });
  mo.observe(root, { childList: true, subtree: true });
  return () => mo.disconnect();
}
