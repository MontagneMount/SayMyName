import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { require, FIX, ROOT } from './_helpers.mjs';

const { createAsrWorker } = require('../../electron/lib/asrworker.js');
const FAKE = path.join(FIX, 'fake-asr-worker.mjs');
const mk = (o = {}) => createAsrWorker({ script: FAKE, env: process.env, ...o });

test('常驻 ASR：一个进程跑多个任务，按顺序返回，进度消息转给 onMessage', async (t) => {
  const w = mk();
  t.after(() => w.stop());
  const stages = [];
  const [a, b, c] = await Promise.all([
    w.run({ type: 'transcribe', f32: 'a', delay: 30 }, { onMessage: (m) => stages.push(m.stage) }),
    w.run({ type: 'transcribe', f32: 'b' }),
    w.run({ type: 'load' }),
  ]);
  assert.equal(a.text, 'a');
  assert.equal(b.text, 'b');
  assert.equal(a.pid, b.pid, '同一个进程');
  assert.equal(c.loads, 1);
  assert.deepEqual(stages, ['transcribe']);
  assert.equal(w.stats().starts, 1);
  assert.equal(w.stats().jobs, 3);
  await assert.rejects(w.run({ type: 'transcribe', fail: true }), /boom/);
  assert.equal(w.stats().starts, 1, '任务报错不会重启进程');
});

test('常驻 ASR：取消排队中的任务不影响正在执行的；取消执行中的任务会重启进程，后面的继续', async (t) => {
  const w = mk();
  t.after(() => w.stop());
  const ac1 = new AbortController();
  const ac2 = new AbortController();
  let started;
  const isStarted = new Promise((r) => (started = r));
  const first = w.run(
    { type: 'transcribe', f32: 'long', delay: 600 },
    { signal: ac1.signal, onMessage: () => started() },
  );
  const queued = w.run({ type: 'transcribe', f32: 'queued' }, { signal: ac2.signal });
  const after = w.run({ type: 'transcribe', f32: 'after' });
  await isStarted; // 等子进程真正开始执行第一个任务（Windows 上进程启动较慢）
  ac2.abort();
  await assert.rejects(queued, (e) => e.code === 'ABORTED');
  ac1.abort();
  await assert.rejects(first, (e) => e.code === 'ABORTED');
  const r = await after;
  assert.equal(r.text, 'after');
  assert.equal(w.stats().starts, 2);
  await assert.rejects(w.run({ type: 'ping' }, { signal: AbortSignal.abort() }), (e) => e.code === 'ABORTED');
});

test('常驻 ASR：进程崩溃时当前任务报错，排队的任务在新进程里完成', async (t) => {
  const w = mk();
  t.after(() => w.stop());
  const crash = w.run({ type: 'transcribe', crash: true });
  const next = w.run({ type: 'transcribe', f32: 'survivor' });
  await assert.rejects(crash, /意外退出/);
  assert.equal((await next).text, 'survivor');
  assert.equal(w.stats().starts, 2);
});

test('常驻 ASR：超时报错；空闲一段时间后自动退出，下次用到再启动', async (t) => {
  // Windows 上杀掉超时进程再重启要 1–2 秒，超时设 1.5 秒时第二个任务（含重启）偶尔也被判超时
  const w = mk({ timeoutMs: 4000, idleMs: 50 });
  t.after(() => w.stop());
  await assert.rejects(w.run({ type: 'transcribe', delay: 10000 }), /超时/);
  const r = await w.run({ type: 'transcribe', f32: 'ok' });
  assert.equal(r.text, 'ok');
  await new Promise((r2) => setTimeout(r2, 300));
  assert.equal(w.stats().running, false);
  assert.equal((await w.run({ type: 'transcribe', f32: 'again' })).text, 'again');
  assert.equal(w.stats().running, true);
});

test('常驻 ASR：stop 让未完成的任务报错', async () => {
  const w = mk();
  const p = w.run({ type: 'transcribe', delay: 3000 });
  await new Promise((r) => setTimeout(r, 30));
  w.stop();
  await assert.rejects(p, /已停止/);
  assert.equal(w.stats().running, false);
});

test('真实 worker 脚本：不加载模型也能应答 ping、拒绝未知任务', async (t) => {
  const w = createAsrWorker({ script: path.join(ROOT, 'electron', 'scripts', 'asr-worker.mjs'), env: process.env });
  t.after(() => w.stop());
  assert.deepEqual(await w.run({ type: 'ping' }), { pong: true, models: 0 });
  await assert.rejects(w.run({ type: 'nope' }), /未知任务类型/);
});
