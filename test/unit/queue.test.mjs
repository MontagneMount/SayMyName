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
