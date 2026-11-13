import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createQueue } = require('../../electron/lib/queue.js');

const defer = () => {
  let resolve, reject;
  const p = new Promise((a, b) => ((resolve = a), (reject = b)));
  return { p, resolve, reject };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

test('按类别限制并发：识别 1 个，联网 2 个；完成后自动开始下一个', async () => {
  const q = createQueue({ limits: { asr: 1, net: 2 } });
  const ds = [defer(), defer(), defer(), defer()];
  q.add({ kind: 'asr', title: 'a1', run: () => ds[0].p });
  q.add({ kind: 'asr', title: 'a2', run: () => ds[1].p });
  q.add({ kind: 'net', title: 'n1', run: () => ds[2].p });
  q.add({ kind: 'net', title: 'n2', run: () => ds[3].p });
  await tick();
  const st = () => Object.fromEntries(q.list().map((j) => [j.title, j.state]));
  assert.deepEqual(st(), { a1: 'running', a2: 'queued', n1: 'running', n2: 'running' });
  ds[0].resolve('ok');
  await tick();
  await tick();
  assert.equal(st().a1, 'done');
  assert.equal(st().a2, 'running');
});

test('进度和预计剩余时间；失败可以重试，重试成功拿到结果', async () => {
  let t = 0;
  const q = createQueue({ now: () => t });
  let n = 0;
  let ctxRef;
  const job = q.add({
    kind: 'cpu',
    title: 'x',
    run: (ctx) => {
      ctxRef = ctx;
      n++;
      if (n === 1) return Promise.reject(new Error('网络断了'));
      return 'doc';
    },
  });
  await assert.rejects(job.promise, /网络断了/);
  assert.equal(q.list()[0].state, 'failed');
  assert.equal(q.list()[0].error, '网络断了');
  const again = q.retry(job.id);
  assert.equal(await again.promise, 'doc');
  assert.equal(q.list()[0].state, 'done');
  assert.equal(q.list()[0].attempts, 2);
  // ETA：10 秒做了 25%，还要 30 秒
  const q2 = createQueue({ now: () => t });
  const d = defer();
  q2.add({ kind: 'cpu', run: (ctx) => ((ctxRef = ctx), d.p) });
  await tick();
  t = 10000;
  ctxRef.progress(25, '识别中');
  assert.equal(q2.list()[0].eta, 30);
  assert.equal(q2.list()[0].message, '识别中');
  d.resolve();
});

test('取消：排队中的立即取消；运行中的标记取消，跑完后结果丢弃', async () => {
  const q = createQueue({ limits: { asr: 1 } });
  const d = defer();
  let seen;
  const a = q.add({ kind: 'asr', title: 'a', run: (ctx) => ((seen = ctx), d.p) });
  const b = q.add({ kind: 'asr', title: 'b', run: () => 'b' });
  await tick();
  assert.equal(q.cancel(b.id), true);
  await assert.rejects(b.promise, /已取消/);
  assert.equal(q.cancel(a.id), true);
  assert.equal(seen.canceled, true);
  d.resolve('late');
  await assert.rejects(a.promise, /已取消/);
  assert.deepEqual(
    q.list().map((j) => j.state),
    ['canceled', 'canceled'],
  );
  assert.equal(q.cancel('nope'), false);
});

test('2.5.4 翻译 / 配音种类：各自限并发 2，互不占用；取消正在跑的配音后状态为已取消', async () => {
  const q = createQueue({ limits: { asr: 1, net: 3, cpu: 2, translate: 2, tts: 2 } });
  const gates = [];
  const mk = (kind) =>
    q.add({
      kind,
      title: kind,
      run: (ctx) =>
        new Promise((resolve, reject) => {
          gates.push(() => (ctx.canceled ? reject(new Error('已取消')) : resolve(kind)));
        }),
    });
  const jobs = [mk('translate'), mk('translate'), mk('translate'), mk('tts'), mk('tts'), mk('tts')];
  for (const j of jobs) j.promise.catch(() => {});
  await new Promise((r) => setTimeout(r, 10));
  const running = (k) => q.list().filter((j) => j.kind === k && j.state === 'running').length;
  assert.equal(running('translate'), 2);
  assert.equal(running('tts'), 2);
  const tts = q.list().find((j) => j.kind === 'tts' && j.state === 'running');
  q.cancel(tts.id);
  gates.forEach((g) => g());
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(q.list().find((j) => j.id === tts.id).state, 'canceled');
  assert.equal(q.setLimit('tts', 3).tts, 3);
});

test('2.5.4 暂停 / 继续：排队中的暂停后不被取走；运行中的在 checkpoint 停下并让出名额，继续后接着跑', async () => {
  const q = createQueue({ limits: { cpu: 1 } });
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const steps = [];
  const a = q.add({
    kind: 'cpu',
    title: 'a',
    meta: { restore: { type: 'x', args: { n: 1 } } },
    run: async (ctx) => {
      for (let i = 0; i < 3; i++) {
        await ctx.checkpoint();
        steps.push('a' + i);
        await tick();
      }
      return 'A';
    },
  });
  const b = q.add({ kind: 'cpu', title: 'b', run: async () => 'B' });
  q.pause(b.id);
  await tick();
  assert.equal(q.list().find((j) => j.id === b.id).state, 'paused');
  q.pause(a.id);
  await tick();
  await tick();
  const sa = q.list().find((j) => j.id === a.id);
  assert.equal(sa.state, 'paused');
  const before = steps.length;
  assert.ok(before >= 1 && before < 3);
  await tick();
  assert.equal(steps.length, before); // 停住了
  // 重启恢复：暂停中的也要保存，并记下是暂停状态
  assert.deepEqual(q.pending()[0], { type: 'x', args: { n: 1 }, title: 'a', paused: true });
  q.resume(b.id);
  assert.equal(await b.promise, 'B'); // a 让出了名额，b 能跑
  q.resume(a.id);
  assert.equal(await a.promise, 'A');
  assert.deepEqual(steps, ['a0', 'a1', 'a2']);
  assert.deepEqual(q.pending(), []);
});

test('2.5.4 暂停中的任务取消：run 收到已取消；add 可以直接以暂停状态加入（重启恢复时用）', async () => {
  const q = createQueue({ limits: { cpu: 1 } });
  const a = q.add({
    kind: 'cpu',
    run: async (ctx) => {
      await new Promise((r) => setTimeout(r, 5));
      await ctx.checkpoint();
      return 'never';
    },
  });
  q.pause(a.id);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(q.list()[0].state, 'paused');
  q.cancel(a.id);
  await assert.rejects(a.promise, /已取消/);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(q.list()[0].state, 'canceled');
  const p = q.add({ kind: 'cpu', paused: true, run: async () => 1 });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(q.list().find((j) => j.id === p.id).state, 'paused');
  q.resume(p.id);
  assert.equal(await p.promise, 1);
});
