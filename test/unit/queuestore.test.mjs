import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { saveQueue, loadQueue } = require('../../electron/lib/queueStore.js');
const { createQueue } = require('../../electron/lib/queue.js');

test('2.5.4 重启恢复：没做完的任务存盘，读回来后文件删掉；坏文件 / 未知类型被忽略', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-q-'));
  const file = path.join(dir, 'queue.json');
  const q = createQueue({ limits: { asr: 1 } });
  const hang = () => new Promise(() => {});
  q.add({
    kind: 'asr',
    title: 'a.mp3',
    meta: { restore: { type: 'file', args: { filePath: 'C:/a.mp3', opts: {} } } },
    run: hang,
  });
  const b = q.add({
    kind: 'asr',
    title: 'b.mp3',
    meta: { restore: { type: 'file', args: { filePath: 'C:/b.mp3', opts: { range: '0:10-0:20' } } } },
    run: hang,
  });
  q.add({ kind: 'asr', title: 'no-restore', run: hang });
  q.pause(b.id);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(saveQueue(file, q.pending()), 2);
  const back = loadQueue(file);
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(back, [
    { type: 'file', args: { filePath: 'C:/a.mp3', opts: {} }, title: 'a.mp3', paused: false },
    { type: 'file', args: { filePath: 'C:/b.mp3', opts: { range: '0:10-0:20' } }, title: 'b.mp3', paused: true },
  ]);
  fs.writeFileSync(file, '{ broken');
  assert.deepEqual(loadQueue(file), []);
  fs.writeFileSync(
    file,
    JSON.stringify({
      jobs: [
        { type: 'evil', args: {} },
        { type: 'web', args: 'x' },
        { type: 'web', args: { url: 'http://a' } },
      ],
    }),
  );
  assert.deepEqual(loadQueue(file), [{ type: 'web', args: { url: 'http://a' }, title: '', paused: false }]);
  assert.equal(saveQueue(file, []), 0);
  assert.equal(fs.existsSync(file), false);
});
