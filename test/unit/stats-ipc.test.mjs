// 埋点测试（规划 2.4.1 风险项：每个埋点都要有对应测试）
// 用假的 ipcMain 注册真实的 IPC 模块，检查复习、渲染进程事件都写进了活动日志
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';

const { createActivity } = require('../../electron/lib/activity.js');
const { createVocab } = require('../../electron/lib/vocabstore.js');
const srsIpc = require('../../electron/ipc/srs.js');
const statsIpc = require('../../electron/ipc/stats.js');

function fakeIpc() {
  const h = {};
  return { handle: (name, fn) => (h[name] = fn), call: (name, arg) => h[name]({}, arg) };
}

function setup(t) {
  const dir = tmpDir(t);
  const activity = createActivity(path.join(dir, 'activity'));
  const vocab = createVocab(path.join(dir, 'vocab.json'));
  const ipc = fakeIpc();
  const ctx = {
    getVocab: () => vocab,
    getSettings: () => ({ srsNewPerDay: 20 }),
    getActivity: () => activity,
    onEvent: (ev) => activity.log(ev.type, ev),
  };
  srsIpc.register(ipc, ctx);
  statsIpc.register(ipc, ctx);
  t.after(() => activity.flush());
  return { ipc, activity, vocab };
}

test('srs:review 记一次 vocab.review，新词计入 newWords，改判不重复计数', async (t) => {
  const { ipc } = setup(t);
  await ipc.call('srs:review', { word: 'apple', rating: 1, zh: '苹果' });
  await ipc.call('srs:review', { word: 'apple', rating: 3 });
  await ipc.call('srs:regrade', { word: 'apple', rating: 4 });
  const s = await ipc.call('stats:summary', { days: 7 });
  assert.equal(s.today.reviews, 2);
  assert.equal(s.today.newWords, 1);
  assert.equal(s.today.again, 1);
  assert.equal(s.vocab.total, 1);
});

test('activity:log 只接受白名单事件，时间以主进程为准', async (t) => {
  const { ipc, activity } = setup(t);
  assert.equal(await ipc.call('activity:log', { type: 'dictation.answer', ok: true }), true);
  assert.equal(
    await ipc.call('activity:log', { type: 'dictation.answer', ok: false, t: '2001-01-01T00:00:00Z' }),
    true,
  );
  assert.equal(await ipc.call('activity:log', { type: 'shadow.attempt', score: 100 }), false, '跟读分数只能由主进程记');
  assert.equal(await ipc.call('activity:log', null), false);
  const s = activity.summary({ days: 7 });
  assert.equal(s.today.dictation, 2);
  assert.equal(s.today.dictationOk, 1);
  assert.equal(s.today.attempts, 0);
  assert.equal(Object.keys(activity.allDays()).length, 1, '伪造的时间没有生效');
});

test('activity:heartbeat 和 stats:days 可用', async (t) => {
  const { ipc } = setup(t);
  assert.equal(await ipc.call('activity:heartbeat'), 0);
  assert.equal(typeof (await ipc.call('stats:days')), 'object');
});
