import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  yinFrame,
  pitchTrack,
  normalizeContour,
  endingTrend,
  medianFilter,
  hzToSemitone,
} from '../../src/lib/pitch.js';
import { dtw, warpTo } from '../../src/lib/dtw.js';

const SR = 16000;

/** 频率按 f(t) 变化的正弦（相位积分，避免跳变） */
function sweep(f0, f1, seconds) {
  const n = Math.round(SR * seconds);
  const out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const f = f0 + ((f1 - f0) * i) / n;
    ph += (2 * Math.PI * f) / SR;
    out[i] = 0.5 * Math.sin(ph) + 0.15 * Math.sin(2 * ph); // 带一点二次谐波，更像人声
  }
  return out;
}

test('YIN：固定频率正弦估计误差 < 3%', () => {
  for (const f of [110, 220, 330]) {
    const hz = yinFrame(sweep(f, f, 0.04), SR);
    assert.ok(Math.abs(hz - f) / f < 0.03, `${f} Hz 估成了 ${hz}`);
  }
  // 静音 / 白噪声没有音高
  assert.equal(yinFrame(new Float32Array(640), SR), 0);
});

test('音高曲线：220 Hz 升到 330 Hz，每帧误差 < 3%，句末判为升调', () => {
  const sig = sweep(220, 330, 1);
  const { hz, hop } = pitchTrack(sig, SR);
  assert.ok(hz.length > 90);
  hz.forEach((h, i) => {
    const t = (i * hop + 0.02) / 1;
    const expect = 220 + 110 * t;
    assert.ok(Math.abs(h - expect) / expect < 0.03, `第 ${i} 帧 ${h} vs ${expect}`);
  });
  const c = normalizeContour(hz);
  assert.equal(endingTrend(c, hop).trend, 'rise');
  assert.equal(endingTrend(normalizeContour(pitchTrack(sweep(330, 200, 1), SR).hz), hop).trend, 'fall');
});

test('半音归一化消除男女声差异：同一走向的 110→165 和 220→330 曲线几乎重合', () => {
  const a = normalizeContour(pitchTrack(sweep(110, 165, 0.8), SR).hz);
  const b = normalizeContour(pitchTrack(sweep(220, 330, 0.8), SR).hz);
  const diffs = a.map((x, i) => (x != null && b[i] != null ? Math.abs(x - b[i]) : 0));
  assert.ok(Math.max(...diffs) < 0.6);
  assert.ok(Math.abs(hzToSemitone(200) - 12) < 1e-9);
});

test('清辅音之类的孤立短有声段被去掉；中值滤波去掉单点跳变', () => {
  const hz = [0, 0, 200, 0, 0, 200, 200, 200, 400, 200, 200, 0];
  const c = normalizeContour(hz, { smooth: 3 });
  assert.equal(c[2], null);
  assert.ok(c.slice(5, 11).every((x) => x != null && Math.abs(x) < 0.01));
  assert.deepEqual(medianFilter([1, 9, 1, null, 2], 3), [5, 1, 5, null, 2]);
});

test('DTW：同一条曲线拉伸 1.3 倍后能对齐回来', () => {
  const a = Array.from({ length: 100 }, (_, i) => Math.sin(i / 8) * 3 + i / 30);
  const b = Array.from({ length: 130 }, (_, j) => {
    const x = j / 1.3;
    const i = Math.floor(x);
    const f = x - i;
    const y0 = a[Math.min(99, i)];
    const y1 = a[Math.min(99, i + 1)];
    return y0 + (y1 - y0) * f;
  });
  const { path, cost } = dtw(a, b);
  assert.ok(cost < 0.1, `平均代价 ${cost}`); // 曲线幅度约 ±3，插值误差带来的代价
  assert.deepEqual(path[0], [0, 0]);
  assert.deepEqual(path[path.length - 1], [99, 129]);
  // 路径上 j ≈ 1.3 i
  for (const [i, j] of path) assert.ok(Math.abs(j - 1.3 * i) <= 3, `${i} → ${j}`);
  const warped = warpTo(path, b, a.length);
  const err = warped.reduce((s, y, i) => s + Math.abs(y - a[i]), 0) / a.length;
  assert.ok(err < 0.05);
  assert.deepEqual(dtw([], [1]).path, []);
});
