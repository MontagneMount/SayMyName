/**
 * 全局播放引擎（单实例，供各组件复用）
 * 2.5.2：默认用一个隐藏的 Audio；学习页挂上视频区域后（setVideo），播放该视频地址时改用页面上的 <video>，
 * 接口不变：play({ src, start, end, rate })。
 */

const audio = new Audio();
audio.preload = 'auto';
let el = audio;
let video = null;
let current = null;

function fire() {
  const c = current;
  current = null;
  if (c && c.onEnd) c.onEnd();
}

function bind(m) {
  m.addEventListener('timeupdate', () => {
    if (m === el && current && current.stopAt != null && m.currentTime >= current.stopAt - 0.01) {
      m.pause();
      fire();
    }
  });
  m.addEventListener('ended', () => { if (m === el) fire(); });
  m.addEventListener('error', () => {
    if (m === el && current && current.onError) {
      const c = current;
      current = null;
      c.onError(m.error);
    }
  });
}
bind(audio);

/** 挂上 / 摘下页面上的视频元素；src 是这个视频的 media:// 地址 */
export function setVideo(v, src = '') {
  if (video && video !== v && el === video) { try { video.pause(); } catch (_) {} el = audio; current = null; }
  video = v || null;
  if (video) {
    video.dataset.src = src;
    if (!video.__msBound) { bind(video); video.__msBound = true; }
  }
}

export function hasVideo(src) { return !!(video && video.dataset.src && (!src || video.dataset.src === src)); }
export function videoSrc() { return video ? video.dataset.src || '' : ''; }

function pick(src) {
  const target = video && video.dataset.src === src ? video : audio;
  if (target !== el) { try { el.pause(); } catch (_) {} el = target; }
  return el;
}

/**
 * @param {object} p { src, start, end, rate, onEnd, onError, volume }
 */
export function play({ src, start = 0, end = null, rate = 1, volume = 1, onEnd = null, onError = null }) {
  if (!src) return Promise.resolve();
  pick(src);
  current = { onEnd, onError, stopAt: end };
  el.volume = volume;
  el.playbackRate = rate || 1;
  const sameSrc = el.src === src || el.getAttribute('src') === src;
  if (!sameSrc) el.src = src;
  if (start > 0 || !sameSrc) {
    try { el.currentTime = start; } catch (_) {}
  } else {
    try { el.currentTime = 0; } catch (_) {}
  }
  return el.play().catch((e) => {
    if (onError) onError(e);
  });
}

export function pause() {
  el.pause();
  current = null;
}

export function stop() {
  el.pause();
  current = null;
}

export function isPlaying() { return !el.paused; }

export function setRate(r) { el.playbackRate = r || 1; }

/** 预热音频源：换篇时先把文件挂上去，点播放就没有等加载的迟滞 */
export function warm(src) {
  if (!src) return;
  if (video && video.dataset.src === src) return;
  if (audio.src === src || audio.getAttribute('src') === src) return;
  if (!audio.paused) return;
  try {
    audio.src = src;
    audio.load();
  } catch (_) {}
}

export function getElement() { return el; }

export function currentTime() { return el.currentTime; }
