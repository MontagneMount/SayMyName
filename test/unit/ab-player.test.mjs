import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSequence, runSequence, leadingSilence, normalizeMode, clampLoops } from '../../src/lib/abPlayer.js';

test('A/B 对比：三种模式的播放序列', () => {
  assert.deepEqual(buildSequence('alternate'), ['ref', 'mine', 'ref']);
  assert.deepEqual(buildSequence('loop', 2), ['ref', 'mine', 'ref', 'mine']);
  assert.deepEqual(buildSequence('overlay'), ['both']);
  assert.deepEqual(buildSequence('bogus'), ['ref', 'mine', 'ref']);
  assert.equal(normalizeMode('x'), 'alternate');
  assert.equal(clampLoops(0), 1);
  assert.equal(clampLoops(99), 10);
  assert.equal(clampLoops('abc'), 3);
});

function fakePlayers(log, { async = false } = {}) {
  const mk = (name) => (onEnd) => {
    log.push(name);
    if (async) setTimeout(onEnd, 1);
    else onEnd();
  };
  return { ref: mk('ref'), mine: mk('mine'), both: mk('both'), stop: () => log.push('stop') };
}

test('A/B 对比：按顺序串起来播，播完回调 onDone', () => {
  const log = [];
  const steps = [];
  let done = 0;
  runSequence(buildSequence('loop', 3), fakePlayers(log), { onStep: (s) => steps.push(s), onDone: () => done++ });
  assert.deepEqual(log, ['ref', 'mine', 'ref', 'mine', 'ref', 'mine']);
  assert.deepEqual(steps, log);
  assert.equal(done, 1);
});

test('A/B 对比：取消后停止播放，迟到的结束回调不再推进', async () => {
  const log = [];
  let done = 0;
  const cancel = runSequence(['ref', 'mine', 'ref'], fakePlayers(log, { async: true }), { onDone: () => done++ });
  cancel();
  cancel();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(log, ['ref', 'stop']);
  assert.equal(done, 1);
});

test('A/B 对比：某一步出错（同步抛错或 Promise 失败）就跳到下一步', async () => {
  const log = [];
  const players = {
    ref: () => {
      log.push('ref');
      throw new Error('x');
    },
    mine: () => {
      log.push('mine');
      return Promise.reject(new Error('y'));
    },
    stop() {},
  };
  await new Promise((resolve) => runSequence(['ref', 'mine'], players, { onDone: resolve }));
  assert.deepEqual(log, ['ref', 'mine']);
});

test('A/B 对比：录音开头静音检测', () => {
  const sr = 1000;
  const a = new Float32Array(2000);
  for (let i = 600; i < 2000; i++) a[i] = i % 2 ? 0.3 : -0.3;
  assert.equal(leadingSilence(a, sr), 0.55);
  assert.equal(leadingSilence(new Float32Array(1000), sr), 0);
  // 开头一下咔哒声（很短）不算开始说话
  const b = new Float32Array(2000);
  b[100] = 0.9;
  for (let i = 1000; i < 2000; i++) b[i] = 0.2;
  assert.equal(leadingSilence(b, sr), 0.95);
  assert.equal(leadingSilence(null, sr), 0);
});
