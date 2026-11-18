/**
 * 2.1.2 第二步：原声和你的录音的音高对比（纯函数，界面在 PitchChart.jsx）
 * 两段各自估音高 → 去掉首尾静音帧 → 半音归一化 → 用对数能量包络做 DTW，把你的曲线映射到原声时间轴
 * → 找出差异最大的 0.3 秒区间，比较句末升降调。
 */
import { pitchTrack, normalizeContour, endingTrend } from './pitch.js';
import { dtw, warpTo } from './dtw.js';

const TREND_ZH = { rise: '升调', fall: '降调', flat: '平调' };

/** 能量最大值 5% 以上的第一帧和最后一帧 */
export function speechSpan(energy) {
  const max = Math.max(0, ...energy);
  if (!max) return [0, 0];
  const thr = max * 0.05;
  let a = energy.findIndex((e) => e >= thr);
  let b = energy.length - 1;
  while (b > a && energy[b] < thr) b--;
  return [Math.max(0, a), b + 1];
}

function zscore(xs) {
  const n = xs.length || 1;
  const m = xs.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / n) || 1;
  return xs.map((x) => (x - m) / sd);
}

/** 滑动窗口找平均差最大的一段（两边都有声的帧至少一半） */
export function worstWindow(ref, mine, win = 30) {
  let best = null;
  for (let i = 0; i + win <= ref.length; i += 5) {
    let s = 0;
    let n = 0;
    for (let k = i; k < i + win; k++) {
      if (ref[k] == null || mine[k] == null) continue;
      s += Math.abs(ref[k] - mine[k]);
      n++;
    }
    if (n < win / 2) continue;
    const d = s / n;
    if (!best || d > best.diff) best = { from: i, to: i + win, diff: Math.round(d * 10) / 10 };
  }
  return best;
}

/**
 * @param {Float32Array} refSamples 原声（单声道）
 * @param {Float32Array} mineSamples 你的录音
 * @param {number} sampleRate 建议 16000（YIN 的计算量和采样率成正比）
 */
export function comparePitch(refSamples, mineSamples, sampleRate) {
  const a = pitchTrack(refSamples, sampleRate);
  const b = pitchTrack(mineSamples, sampleRate);
  const [a0, a1] = speechSpan(a.energy);
  const [b0, b1] = speechSpan(b.energy);
  if (a1 - a0 < 20 || b1 - b0 < 20) return { ok: false, reason: '音频太短或太安静，画不出音高曲线' };
  const ref = normalizeContour(a.hz.slice(a0, a1));
  const mineRaw = normalizeContour(b.hz.slice(b0, b1));
  const voiced = (c) => c.filter((x) => x != null).length / c.length;
  if (voiced(ref) < 0.15 || voiced(mineRaw) < 0.15)
    return { ok: false, reason: '有声段太少（可能是噪声或耳语），画不出音高曲线' };
  const ea = zscore(a.energy.slice(a0, a1).map((e) => Math.log(e + 1e-4)));
  const eb = zscore(b.energy.slice(b0, b1).map((e) => Math.log(e + 1e-4)));
  const { path } = dtw(ea, eb);
  const mine = warpTo(path, mineRaw, ref.length);
  const refTrend = endingTrend(ref, a.hop);
  const mineTrend = endingTrend(mine, a.hop);
  const worst = worstWindow(ref, mine);
  let message;
  if (refTrend.trend !== mineTrend.trend && refTrend.trend !== 'flat' && mineTrend.trend !== 'flat') {
    message = `原声句末是${TREND_ZH[refTrend.trend]}，你读成了${TREND_ZH[mineTrend.trend]}`;
  } else if (refTrend.trend !== 'flat' && mineTrend.trend === 'flat') {
    message = `原声句末是${TREND_ZH[refTrend.trend]}，你的句末比较平，可以读得更明显些`;
  } else if (worst && worst.diff >= 3) {
    message = `标出的这一段和原声差得最多（平均约 ${worst.diff} 个半音），对照着再听一遍`;
  } else {
    message = '整体语调走向和原声接近';
  }
  return {
    ok: true,
    hop: a.hop,
    ref,
    mine,
    worst: worst && worst.diff >= 1.5 ? worst : null,
    refTrend: refTrend.trend,
    mineTrend: mineTrend.trend,
    message,
    duration: Math.round((a1 - a0) * a.hop * 100) / 100,
  };
}
