import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createQueueSaver } = require('../../electron/lib/queueStore.js');

test('审查：刚加任务就退出，退出时同步写出最后一份队列', () => {
  const writes = [];
  let jobs = [];
  const saver = createQueueSaver({ write: () => writes.push(jobs.slice()), delay: 10000 });
  jobs = ['a'];
  saver.schedule();
  jobs = ['a', 'b'];
  saver.schedule();
  assert.equal(writes.length, 0, '还在延迟里');
  assert.equal(saver.flushAndFreeze(), true);
  assert.deepEqual(writes, [['a', 'b']]);
  assert.equal(saver.pending(), false);
});

test('审查：冻结后退出过程中的变化不再覆盖', async () => {
  const writes = [];
  const saver = createQueueSaver({ write: () => writes.push('w'), delay: 5 });
  saver.flushAndFreeze();
  saver.schedule();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(writes.length, 1);
  assert.equal(saver.flushAndFreeze(), false);
});

test('审查：还没读回上次的队列时退出也不写（免得覆盖）', () => {
  let n = 0;
  const saver = createQueueSaver({ write: () => n++, ready: () => false });
  saver.schedule();
  assert.equal(saver.flushAndFreeze(), false);
  assert.equal(n, 0);
});

test('审查：main.js 在 before-quit 里先写队列再停识别', () => {
  const src = fs.readFileSync(new URL('../../electron/main.js', import.meta.url), 'utf8');
  const bq = src.slice(src.indexOf("app.on('before-quit'"), src.indexOf("app.on('will-quit'"));
  assert.ok(bq.indexOf('flushQueue()') > -1 && bq.indexOf('flushQueue()') < bq.indexOf('stopAsr()'));
});
