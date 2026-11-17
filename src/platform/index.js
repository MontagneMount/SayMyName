/**
 * 3.1 / 3.2 平台适配层（第一步）：渲染层通过这里拿到「平台能力」，而不是直接读 window.api。
 * 现在只有 Electron 一种实现（preload 暴露的 window.api）；以后网页版 / 手机端各加一个实现（web.js、capacitor.js），
 * 实现同一组方法即可。哪些方法是渲染层实际在用的，由 test/unit/platform.test.mjs 从源码里扫出来检查。
 */
export function getPlatform() {
  if (typeof window !== 'undefined' && window.api) return window.api;
  return null;
}

export const platformName = () => (typeof window !== 'undefined' && window.api ? 'electron' : 'none');
