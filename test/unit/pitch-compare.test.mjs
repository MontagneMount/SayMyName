import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparePitch, speechSpan, worstWindow } from '../../src/lib/pitchCompare.js';

const SR = 16000;

/** 一段「人声」：前后各有静音，中间按 f(t) 变频，振幅包络有起伏 */
function voice(fn, seconds, { lead = 0.2, tail = 0.2, amp = 0.4 } = {}) {
  const n = Math.round(SR * (lead + seconds + tail));
  const out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR - lead;
    if (t < 0 || t > seconds) continue;
    const f = fn(t / seconds);
    ph += (2 * Math.PI * f) / SR;
    const env = 0.6 + 0.4 * Math.sin(Math.PI * 3 * (t / seconds)) ** 2;
    out[i] = amp * env * (Math.sin(ph) + 0.3 * Math.sin(2 * ph));
  }
  return out;
}

const fall = (x) => 240 - 80 * x; // 句末降调
const rise = (x) => 180 + 100 * x; // 句末升调

test('音高对比：原声降调、你升调 → 提示读成了升调', () => {
  const r = comparePitch(voice(fall, 1), voice(rise, 1.2, { lead: 0.4 }), SR);
  assert.equal(r.ok, true);
  assert.equal(r.refTrend, 'fall');
  assert.equal(r.mineTrend, 'rise');
  assert.match(r.message, /降调.*升调/);
  assert.ok(r.worst && r.worst.diff > 1.5);
  assert.equal(r.ref.length, r.mine.length);
});

test('音高对比：同一走向、男女声不同、语速不同 → 接近', () => {
  const r = comparePitch(
    voice(fall, 1),
    voice((x) => fall(x) / 2, 1.3),
    SR,
  );
  assert.equal(r.ok, true);
  assert.equal(r.mineTrend, 'fall');
  assert.equal(r.message, '整体语调走向和原声接近');
  assert.equal(r.worst, null);
});

test('音高对比：太短或静音时给出原因', () => {
  const r = comparePitch(new Float32Array(SR), voice(fall, 1), SR);
  assert.equal(r.ok, false);
  assert.ok(r.reason);
});

test('辅助：说话区间和最大差异窗口', () => {
  assert.deepEqual(speechSpan([0, 0, 1, 2, 1, 0]), [2, 5]);
  assert.deepEqual(speechSpan([0, 0]), [0, 0]);
  const ref = new Array(60).fill(0);
  const mine = ref.map((_, i) => (i >= 30 && i < 60 ? 4 : 0));
  assert.deepEqual(worstWindow(ref, mine), { from: 30, to: 60, diff: 4 });
});
