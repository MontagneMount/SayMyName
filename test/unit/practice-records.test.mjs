import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRecords, MAX_RECORDS, MAX_SUMMARY } = require('../../electron/lib/practiceRecords.js');
const practiceIpc = require('../../electron/ipc/practice.js');
const backup = require('../../electron/lib/backup.js');

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ms-pr-')), 'practice-records.json');

test('Q90 练习记录：保存日期、类型、主题和摘要；新的在前；能重新读取、删除；重启后还在', () => {
  const file = tmp();
  let n = 0;
  const mk = () => createRecords(file, { now: () => new Date(Date.UTC(2026, 10, 18, 8, n++)), makeId: () => 'id' + n });
  const r = mk();
  const a = r.add({ type: 'retell', topic: '  My   Morning ', summary: '# 复述练习\n- 时间：x' });
  const b = r.add({ type: 'chat', topic: '咖啡店店员', summary: '# 对话练习' });
  assert.equal(a.topic, 'My Morning');
  assert.deepEqual(
    r.list().map((x) => [x.type, x.topic]),
    [
      ['chat', '咖啡店店员'],
      ['retell', 'My Morning'],
    ],
  );
  assert.ok(!('summary' in r.list()[0]), '列表不带正文');
  assert.match(r.get(a.id).summary, /^# 复述练习/);
  assert.equal(r.get(b.id).at, '2026-11-18T08:01:00.000Z');
  // 重新打开文件
  const r2 = createRecords(file);
  assert.equal(r2.list().length, 2);
  assert.equal(r2.remove(a.id), true);
  assert.equal(r2.remove(a.id), false);
  assert.equal(createRecords(file).list().length, 1);
  assert.equal(r2.get('nope'), null);
});

test('Q90 练习记录：类型和摘要要合法；摘要有长度上限；最多留 500 条', () => {
  const r = createRecords(tmp());
  assert.throws(() => r.add({ type: 'x', summary: 'a' }), /练习类型/);
  assert.throws(() => r.add({ type: 'chat', summary: '   ' }), /摘要是空的/);
  const big = r.add({ type: 'chat', topic: 't', summary: 'a'.repeat(MAX_SUMMARY + 50) });
  assert.equal(big.chars, MAX_SUMMARY);
  for (let i = 0; i < MAX_RECORDS + 5; i++) r.add({ type: 'retell', topic: 'n' + i, summary: 's' });
  const l = r.list();
  assert.equal(l.length, MAX_RECORDS);
  assert.equal(l[0].topic, 'n' + (MAX_RECORDS + 4));
  assert.ok(!l.some((x) => x.chars === MAX_SUMMARY), '最旧的先被丢掉');
});

test('Q90 practice:* IPC 和备份清单', async () => {
  const handlers = {};
  const dir = path.dirname(tmp());
  practiceIpc.register({ handle: (n, f) => (handlers[n] = f) }, { getDirs: () => ({ base: dir }) });
  const a = await handlers['practice:add']({}, { type: 'chat', topic: '医生', summary: '# s' });
  assert.equal((await handlers['practice:list']({})).length, 1);
  assert.equal((await handlers['practice:get']({}, { id: a.id })).summary, '# s');
  assert.equal(await handlers['practice:remove']({}, { id: a.id }), true);
  assert.deepEqual(await handlers['practice:list']({}), []);
  await assert.rejects(async () => handlers['practice:add']({}, { type: 'oops', summary: 'x' }), /练习类型/);
  assert.ok(fs.existsSync(path.join(dir, 'practice-records.json')));
  // 备份里带上练习记录（只有文字，不含密钥）
  const src = fs.readFileSync(new URL('../../electron/lib/backup.js', import.meta.url), 'utf8');
  assert.match(src, /name: 'practice-records\.json'/);
  assert.ok(typeof backup === 'object');
});

test('Q90：复述和对话的「保存练习摘要」写进练习记录（不再弹保存框），AI 练习页有入口', () => {
  const read = (f) => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  assert.match(read('src/components/RetellPanel.jsx'), /practiceAdd\(\{\s*type: 'retell'/);
  assert.match(read('src/components/ai/ChatPanel.jsx'), /practiceAdd\(\{\s*type: 'chat'/);
  assert.match(read('src/components/AiView.jsx'), /pr-open/);
  const pre = read('electron/preload.js');
  for (const n of ['practiceAdd', 'practiceList', 'practiceGet', 'practiceRemove'])
    assert.match(pre, new RegExp(`${n}:`));
});
