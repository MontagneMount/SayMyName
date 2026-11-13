/**
 * 按序播放的音频队列（规划 2.2.1 分句 TTS）：片段可能乱序到达（idx），按 idx 从小到大依次播放，
 * 缺的那一句没到就等；某一句配音失败（src 为空）就跳过它。
 * createAudioQueue({ play(src, done), stop(), onStart(idx), onIdle() })
 *   .add(idx, src) / .finish(total)（告诉它一共有几句，播完最后一句触发 onIdle）/ .reset() / .playing
 */
export function createAudioQueue({ play, stop, onStart, onIdle } = {}) {
  let items = new Map();
  let next = 0;
  let total = null;
  let playing = false;
  let gen = 0;

  function pump() {
    if (playing) return;
    while (items.has(next) && !items.get(next)) next++; // 跳过失败的
    if (items.has(next)) {
      const idx = next;
      const src = items.get(idx);
      items.delete(idx);
      next++;
      playing = true;
      const g = gen;
      if (onStart) onStart(idx);
      play(src, () => {
        if (g !== gen) return;
        playing = false;
        pump();
      });
      return;
    }
    if (total != null && next >= total && onIdle) {
      const cb = onIdle;
      total = null;
      cb();
    }
  }

  return {
    add(idx, src) {
      items.set(idx, src || '');
      pump();
    },
    finish(n) {
      total = n;
      pump();
    },
    reset() {
      gen++;
      items = new Map();
      next = 0;
      total = null;
      if (playing && stop) stop();
      playing = false;
    },
    get playing() {
      return playing;
    },
  };
}
