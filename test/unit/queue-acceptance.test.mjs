/**
 * Q64 专项验收：处理队列的「暂停、取消、重启恢复」整条链路（真队列 + 真的 queue.json 读写 + 退出时的冻结写盘）。
 * 用 `npm run test:queue` 单独跑；界面里的对应检查是 extra-views 里的 queue-pause、queue-restore。
 * 不在这里：B站 / YouTube 片段下载（Q46）、Windows 通知（Q44）、麦克风和对话延迟（Q16 / Q20）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createQueue } = require('../../electron/lib/queue.js');
const store = require('../../electron/lib/queueStore.js');

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const state = (q, id) => q.list().find((j) => j.id === id).state;
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ms-queue-acc-'));

/** 一个「会话」：队列 + 存盘器 + 恢复表（和 main.js 里的接法一样）；run 记录每个任务实际跑了几次、跑到哪一步 */
function session(file, log) {
  let restored = false;
  const q = createQueue({
    limits: { net: 1 },
    onChange: () => saver.schedule(),
  });
  const saver = store.createQueueSaver({
    write: () => store.saveQueue(file, q.pending()),
    delay: 1,
    ready: () => restored,
  });
  const enqueue = (args, o = {}) =>
    q.add({
      kind: 'net',
      title: args.name,
      paused: !!o.paused,
      meta: { restore: { type: 'url', args }, restored: !!o.restored },
      run: async (ctx) => {
        log.push(`${args.name}:start`);
        for (let i = 0; i < 3; i++) {
          await ctx.checkpoint();
          if (ctx.canceled) throw new Error('已取消');
          log.push(`${args.name}:step${i}`);
          await tick();
        }
        log.push(`${args.name}:done`);
        return args.name;
      },
    });
  const restore = () => {
    restored = true;
    const jobs = [];
    for (const spec of store.loadQueue(file)) jobs.push(enqueue(spec.args, { restored: true, paused: spec.paused }));
    return jobs;
  };
  return { q, saver, enqueue, restore, markReady: () => (restored = true) };
}

test('Q64 验收 1：暂停 — 排队的不被取走，运行的在 checkpoint 停下并让出名额，继续后接着跑完', async () => {
  const log = [];
  const s = session(path.join(dir(), 'queue.json'), log);
  s.markReady();
  const a = s.enqueue({ name: 'a' });
  const b = s.enqueue({ name: 'b' });
  await tick();
  assert.equal(state(s.q, a.id), 'running');
  assert.equal(state(s.q, b.id), 'queued'); // net 并发 1
  s.q.pause(b.id);
  s.q.pause(a.id);
  await tick(30);
  assert.equal(state(s.q, a.id), 'paused');
  assert.equal(state(s.q, b.id), 'paused');
  const frozen = log.length;
  await tick(30);
  assert.equal(log.length, frozen, '暂停后不再有进展');
  assert.ok(!log.includes('b:start'), '暂停的排队任务不会被取走');
  s.q.resume(a.id);
  s.q.resume(b.id);
  assert.equal(await a.promise, 'a');
  assert.equal(await b.promise, 'b');
  assert.deepEqual(
    log.filter((x) => /:(start|done)$/.test(x)),
    ['a:start', 'a:done', 'b:start', 'b:done'],
  );
});

test('Q64 验收 2：取消 — 排队的立刻取消、运行中的在下一步停下、暂停中的取消后不会再跑；取消的不会被恢复', async () => {
  const dirp = dir();
  const file = path.join(dirp, 'queue.json');
  const log = [];
  const s = session(file, log);
  s.markReady();
  const run = s.enqueue({ name: 'run' });
  const queued = s.enqueue({ name: 'queued' });
  const paused = s.enqueue({ name: 'paused' });
  s.q.pause(paused.id);
  await tick();
  s.q.cancel(queued.id);
  assert.equal(state(s.q, queued.id), 'canceled');
  await assert.rejects(queued.promise, /已取消/);
  s.q.cancel(paused.id);
  await assert.rejects(paused.promise, /已取消/);
  s.q.cancel(run.id);
  await assert.rejects(run.promise, /已取消/);
  await tick(20);
  assert.deepEqual(
    s.q.list().map((j) => j.state),
    ['canceled', 'canceled', 'canceled'],
  );
  assert.ok(!log.includes('queued:start') && !log.includes('paused:start'), '取消的没有开始过');
  assert.ok(!log.includes('run:done'));
  // 取消后失败 / 取消的可以重试
  const again = s.q.retry(queued.id);
  assert.equal(await again.promise, 'queued');
  // 取消的任务不进 queue.json
  assert.deepEqual(s.q.pending(), []);
  await tick(20);
  assert.equal(fs.existsSync(file), false, '没有要恢复的任务时不留 queue.json');
});

test('Q64 验收 3：重启恢复 — 运行中 / 排队 / 暂停中的任务在新会话里回来（暂停的仍是暂停），做完的不回来', async () => {
  const dirp = dir();
  const file = path.join(dirp, 'queue.json');
  const log1 = [];
  const s1 = session(file, log1);
  s1.markReady();
  const done = s1.enqueue({ name: 'done' });
  assert.equal(await done.promise, 'done');
  const running = s1.enqueue({ name: 'running' });
  const queued = s1.enqueue({ name: 'queued' });
  const paused = s1.enqueue({ name: 'paused' });
  s1.q.pause(paused.id);
  await tick(8);
  assert.equal(state(s1.q, running.id), 'running');
  // 退出：同步写最后一份并冻结
  assert.equal(s1.saver.flushAndFreeze(), true);
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(
    onDisk.jobs.map((j) => [j.args.name, j.paused]),
    [
      ['running', false],
      ['queued', false],
      ['paused', true],
    ],
  );
  // 退出过程中任务被打断引起的变化，不能再覆盖这一份
  s1.q.cancel(running.id);
  s1.q.cancel(queued.id);
  await tick(20);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).jobs.length, 3, '冻结后不再写盘');

  // —— 重启 ——
  const log2 = [];
  const s2 = session(file, log2);
  const jobs = s2.restore();
  assert.equal(jobs.length, 3);
  await tick(10);
  const names = Object.fromEntries(s2.q.list().map((j) => [j.title, j]));
  assert.equal(names.done, undefined, '做完的不恢复');
  assert.ok(['running', 'queued'].includes(names.running.state));
  assert.equal(names.paused.state, 'paused', '暂停的恢复后仍是暂停');
  // 恢复后按新状态重新存盘（再次重启还能恢复）
  assert.deepEqual(
    JSON.parse(fs.readFileSync(file, 'utf8'))
      .jobs.map((j) => j.args.name)
      .sort(),
    ['paused', 'queued', 'running'],
  );
  assert.equal(names.running.meta.restored, true);
  assert.equal(await jobs[0].promise, 'running');
  assert.equal(await jobs[1].promise, 'queued');
  assert.ok(!log2.includes('paused:start'), '暂停的恢复后不会自己跑');
  s2.q.resume(jobs[2].id);
  assert.equal(await jobs[2].promise, 'paused');
  assert.deepEqual(s2.q.pending(), []);
});

test('Q64 验收 4：恢复前不写盘（不会把上次没读回来的任务覆盖掉）；坏文件当作没有；读回后文件被清掉', async () => {
  const file = path.join(dir(), 'queue.json');
  store.saveQueue(file, [{ type: 'url', args: { name: 'keep' }, title: 'keep', paused: false }]);
  const s = session(file, []);
  // 还没恢复（ready 为假）：新任务变化触发的存盘不会写
  const x = s.enqueue({ name: 'x' });
  await tick(15);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).jobs[0].args.name, 'keep');
  s.q.cancel(x.id);
  await assert.rejects(x.promise, /已取消/);
  // 恢复：读回并删除文件，之后按新状态重新保存
  const jobs = s.restore();
  assert.equal(jobs.length, 1);
  assert.equal(await jobs[0].promise, 'keep');
  // 坏文件、未知类型、非对象参数
  fs.writeFileSync(file, '{ not json');
  assert.deepEqual(store.loadQueue(file), []);
  fs.writeFileSync(
    file,
    JSON.stringify({
      jobs: [
        { type: 'evil', args: {} },
        { type: 'url', args: 'x' },
        { type: 'url', args: { ok: 1 }, title: 'ok' },
      ],
    }),
  );
  const l = store.loadQueue(file);
  assert.equal(l.length, 1);
  assert.equal(l[0].title, 'ok');
  assert.equal(fs.existsSync(file), false);
});
