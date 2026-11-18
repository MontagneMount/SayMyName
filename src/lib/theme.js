/**
 * 2.6.2 主题：白天 / 夜晚 / 护眼 / 高对比 + 主题色（青绿 / 蓝 / 紫）+ 跟随系统深浅色
 */
export const THEMES = [
  { key: 'light', label: '白天' },
  { key: 'dark', label: '夜晚' },
  { key: 'sepia', label: '护眼（暖色）' },
  { key: 'contrast', label: '高对比' },
];
export const ACCENTS = [
  { key: 'teal', label: '青绿（默认）' },
  { key: 'blue', label: '蓝' },
  { key: 'purple', label: '紫' },
];

/** 实际生效的主题：跟随系统时只在白天 / 夜晚之间切 */
export function resolveTheme(settings = {}, systemDark = false) {
  if (settings.themeFollowSystem) return systemDark ? 'dark' : 'light';
  return THEMES.some((t) => t.key === settings.theme) ? settings.theme : 'light';
}

export function applyTheme(settings = {}) {
  const mq =
    typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const t = resolveTheme(settings, !!(mq && mq.matches));
  document.documentElement.setAttribute('data-theme', t);
  const a = ACCENTS.some((x) => x.key === settings.accent) ? settings.accent : 'teal';
  if (a === 'teal') document.documentElement.removeAttribute('data-accent');
  else document.documentElement.setAttribute('data-accent', a);
  return t;
}

/** WCAG 对比度（测试和自检用） */
export function contrast(hex1, hex2) {
  const lum = (hex) => {
    const n = hex.replace('#', '');
    const v = [0, 2, 4]
      .map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const [a, b] = [lum(hex1), lum(hex2)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}
