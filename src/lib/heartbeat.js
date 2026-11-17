import * as player from './player.js';
import { getPlatform } from '../platform/index.js';

/** 最近 90 秒内有键盘/鼠标操作，或者正在播放音频，才算"在学习" */
const IDLE_MS = 90 * 1000;
const BEAT_MS = 30 * 1000;

/** 启动学习时长心跳（规划 2.4.1），返回停止函数 */
export function startHeartbeat({ api = getPlatform(), now = () => Date.now() } = {}) {
  if (!api || !api.activityHeartbeat) return () => {};
  let last = now();
  const touch = () => {
    last = now();
  };
  const evs = ['keydown', 'pointerdown', 'wheel'];
  evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
  const tick = () => {
    const active = now() - last <= IDLE_MS || safePlaying();
    if (active && !document.hidden) api.activityHeartbeat().catch(() => {});
  };
  tick();
  const id = setInterval(tick, BEAT_MS);
  return () => {
    clearInterval(id);
    evs.forEach((e) => window.removeEventListener(e, touch));
  };
}

function safePlaying() {
  try {
    return player.isPlaying();
  } catch (_) {
    return false;
  }
}
