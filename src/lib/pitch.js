/**
 * 2.1.2 语调可视化 第一步：音高（F0）估计，纯函数、零依赖。
 * YIN 算法（de Cheveigné & Kawahara 2002）：差分函数 → 累积均值归一化 → 绝对阈值 → 抛物线插值。
 * 每 10 ms 一帧；换算成半音并减去说话人中位数（消除男女声差异），再做中值滤波。
 */

/** 单帧 YIN：返回 Hz，清音 / 静音返回 0 */
export function yinFrame(buf, sampleRate, { threshold = 0.12, minHz = 70, maxHz = 450 } = {}) {
  const maxTau = Math.min(Math.floor(sampleRate / minHz), Math.floor(buf.length / 2));
  const minTau = Math.max(2, Math.floor(sampleRate / maxHz));
  if (maxTau <= minTau) return 0;
  const W = buf.length - maxTau;
  const d = new Float32Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) {
      const x = buf[i] - buf[i + tau];
      s += x * x;
    }
    d[tau] = s;
  }
  // 累积均值归一化差分
  const cmnd = new Float32Array(maxTau + 1);
  cmnd[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    run += d[tau];
    cmnd[tau] = run > 0 ? (d[tau] * tau) / run : 1;
  }
  let tau = -1;
  for (let t = minTau; t <= maxTau; t++) {
    if (cmnd[t] < threshold) {
      while (t + 1 <= maxTau && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return 0;
  // 抛物线插值求更精确的周期
  let better = tau;
  if (tau > 1 && tau < maxTau) {
    const a = cmnd[tau - 1];
    const b = cmnd[tau];
    const c = cmnd[tau + 1];
    const den = a + c - 2 * b;
    if (den !== 0) better = tau + (a - c) / (2 * den);
  }
  return sampleRate / better;
}

function rms(buf, from, len) {
  let s = 0;
  for (let i = from; i < from + len; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / len);
}

/**
 * 整段音高曲线
 * @returns {{ hop:number, hz:number[], energy:number[] }} hop 秒；hz 为 0 表示清音 / 静音
 */
export function pitchTrack(samples, sampleRate, { hopMs = 10, frameMs = 40, silence = 0.01, ...opts } = {}) {
  const hop = Math.round((sampleRate * hopMs) / 1000);
  const frame = Math.round((sampleRate * frameMs) / 1000);
  const hz = [];
  const energy = [];
  for (let start = 0; start + frame <= samples.length; start += hop) {
    const e = rms(samples, start, frame);
    energy.push(e);
    hz.push(e < silence ? 0 : yinFrame(samples.subarray(start, start + frame), sampleRate, opts));
  }
  return { hop: hopMs / 1000, hz, energy };
}

export const hzToSemitone = (hz) => (hz > 0 ? 12 * Math.log2(hz / 100) : null);

export function median(xs) {
  const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return 0;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** 中值滤波（null 保持 null，只用窗口内的有声帧） */
export function medianFilter(xs, k = 5) {
  const h = k >> 1;
  return xs.map((x, i) => (x == null ? null : median(xs.slice(Math.max(0, i - h), i + h + 1))));
}

/** Hz → 相对说话人中位数的半音，平滑；短于 minRun 帧的孤立有声段当噪声去掉 */
export function normalizeContour(hz, { smooth = 5, minRun = 3 } = {}) {
  const st = hz.map(hzToSemitone);
  // 去掉孤立的短有声段（清辅音、噪声造成的跳变）
  for (let i = 0; i < st.length;) {
    if (st[i] == null) {
      i++;
      continue;
    }
    let j = i;
    while (j < st.length && st[j] != null) j++;
    if (j - i < minRun) for (let k = i; k < j; k++) st[k] = null;
    i = j;
  }
  const m = median(st);
  return medianFilter(
    st.map((x) => (x == null ? null : x - m)),
    smooth,
  );
}

/** 句末走向：最后 30% 有声帧的线性斜率（半音 / 秒），> 0.8 升调，< -0.8 降调 */
export function endingTrend(contour, hop = 0.01) {
  const pts = contour.map((y, i) => [i * hop, y]).filter((p) => p[1] != null);
  if (pts.length < 6) return { slope: 0, trend: 'flat' };
  const tail = pts.slice(Math.floor(pts.length * 0.7));
  const n = tail.length;
  const mx = tail.reduce((a, p) => a + p[0], 0) / n;
  const my = tail.reduce((a, p) => a + p[1], 0) / n;
  let num = 0;
  let den = 0;
  for (const [x, y] of tail) {
    num += (x - mx) * (y - my);
    den += (x - mx) ** 2;
  }
  const slope = den ? num / den : 0;
  return { slope: Math.round(slope * 100) / 100, trend: slope > 0.8 ? 'rise' : slope < -0.8 ? 'fall' : 'flat' };
}
