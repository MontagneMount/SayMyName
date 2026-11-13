/**
 * 2.1.4 A/B 对比播放：纯逻辑部分（不碰音频设备，方便单元测试）
 *   交替   原声 → 我的 → 原声
 *   循环   (原声 → 我的) × N
 *   叠加   两段同时起播（我的录音去掉开头静音后再对齐）
 */
export const AB_MODES = [
  { key: 'alternate', label: '交替', help: '原声 → 我的 → 原声' },
  { key: 'loop', label: '循环交替', help: '原声 → 我的，重复 N 次' },
  { key: 'overlay', label: '叠加', help: '同时播放，原声居中、我的偏右' },
];

export function normalizeMode(mode) {
  return AB_MODES.some((m) => m.key === mode) ? mode : 'alternate';
}

export function clampLoops(n) {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.max(1, Math.min(10, v)) : 3;
}

/** 播放步骤：'ref' 原声，'mine' 我的录音，'both' 叠加 */
export function buildSequence(mode, loops = 3) {
  const m = normalizeMode(mode);
  if (m === 'overlay') return ['both'];
  if (m === 'loop') {
    const out = [];
    for (let i = 0; i < clampLoops(loops); i++) out.push('ref', 'mine');
    return out;
  }
  return ['ref', 'mine', 'ref'];
}

/**
 * 录音开头的静音长度（秒）：找第一段持续 minRun 秒都超过阈值的位置，往前留一点余量。
 * 整段都很安静时返回 0（不裁）。
 */
export function leadingSilence(samples, sampleRate, { threshold = 0.02, minRun = 0.02, pad = 0.05 } = {}) {
  if (!samples || !samples.length || !sampleRate) return 0;
  const need = Math.max(1, Math.round(minRun * sampleRate));
  let run = 0;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= threshold) {
      run++;
      if (run >= need) {
        const start = (i - run + 1) / sampleRate - pad;
        return Math.max(0, Math.round(start * 1000) / 1000);
      }
    } else run = 0;
  }
  return 0;
}

/**
 * 依次执行步骤。players: { ref(onEnd), mine(onEnd), both(onEnd), stop() }，每个播放函数播完调用 onEnd。
 * 返回 cancel()；cancel 之后迟到的 onEnd 不会再推进。
 */
export function runSequence(steps, players, { onStep, onDone } = {}) {
  let i = -1;
  let cancelled = false;
  const next = () => {
    if (cancelled) return;
    i++;
    if (i >= steps.length) {
      cancelled = true;
      if (onDone) onDone();
      return;
    }
    const step = steps[i];
    if (onStep) onStep(step, i);
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      next();
    };
    try {
      const r = players[step](end);
      if (r && typeof r.catch === 'function') r.catch(end);
    } catch (_) {
      end();
    }
  };
  next();
  return () => {
    if (cancelled) return;
    cancelled = true;
    if (players.stop) players.stop();
    if (onDone) onDone();
  };
}
