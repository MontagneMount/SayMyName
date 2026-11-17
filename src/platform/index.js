/**
 * 3.1 / 3.2 平台适配层（第一步）：渲染层通过这里拿到「平台能力」，而不是直接读 window.api。
 * 现在只有 Electron 一种实现（preload 暴露的 window.api）；以后网页版 / 手机端各加一个实现（web.js、capacitor.js），
 * 实现同一组方法即可。哪些方法是渲染层实际在用的，由 test/unit/platform.test.mjs 从源码里扫出来检查。
 */
import { createWebPlatform } from './web.js';

let web = null;
/** 桌面端返回 preload 的 window.api；不在 Electron 里时返回 null（以后网页版构建改成返回 web 实现） */
export function getPlatform() {
  if (typeof window !== 'undefined' && window.api) return window.api;
  if (isWebBuild()) return getWebPlatform(); // 3.2：npm run build:web 打出来的网页版
  return null;
}

/** 网页版构建（vite --mode web）；单元测试在 node 里跑，没有 import.meta.env */
export function isWebBuild() {
  try {
    return !!(import.meta.env && import.meta.env.MODE === 'web');
  } catch (_) {
    return false;
  }
}

/** 网页版占位实现（单例）；现在只有测试和以后的网页版构建会用到 */
export function getWebPlatform() {
  if (!web) web = createWebPlatform();
  return web;
}

export const platformName = () =>
  typeof window !== 'undefined' && window.api ? 'electron' : isWebBuild() ? 'web' : 'none';
