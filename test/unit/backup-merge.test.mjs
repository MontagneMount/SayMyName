import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createBackup } = require('../../electron/lib/backup.js');
const { mergeBackup, mergeVocab, mergeLines, mergeDaily, mergeMistakes } = require('../../electron/lib/backupMerge.js');
const { usage, planCleanup, runCleanup } = require('../../electron/lib/storage.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'msm-'));
const put = (base, rel, data) => {
  const p = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data));
};
const read = (base, rel) => JSON.parse(fs.readFileSync(path.join(base, ...rel.split('/')), 'utf8'));

test('生词本冲突：取 updatedAt 新的那条，FSRS 取复习次数多的', () => {
  const cur = {
    words: {
      a: { word: 'a', zh: '新释义', updatedAt: '2026-11-10', fsrs: { reps: 2 } },
      b: { word: 'b', updatedAt: '2026-11-01' },
    },
  };
  const bak = {
    words: { a: { word: 'a', zh: '旧释义', updatedAt: '2026-11-01', fsrs: { reps: 9 } }, c: { word: 'c' } },
  };
  const r = mergeVocab(cur, bak);
  assert.equal(r.words.a.zh, '新释义');
  assert.equal(r.words.a.fsrs.reps, 9);
  assert.ok(r.words.b && r.words.c);
});

test('事件日志按行去重并按时间排序；每日汇总逐项取大；错题按目标合并', () => {
  const a = '{"type":"x","t":"2026-11-02T00:00:00Z"}\n{"type":"y","t":"2026-11-03T00:00:00Z"}\n';
  const b = '{"type":"w","t":"2026-11-01T00:00:00Z"}\n{"type":"x","t":"2026-11-02T00:00:00Z"}\n';
  assert.equal(mergeLines(a, b).trim().split('\n').length, 3);
  assert.match(mergeLines(a, b), /^\{"type":"w"/);
  const d = mergeDaily(
    { days: { d1: { seconds: 100, attempts: 5 } } },
    { days: { d1: { seconds: 300, attempts: 2 }, d2: { seconds: 1 } } },
  );
  assert.deepEqual(d.days.d1, { seconds: 300, attempts: 5 });
  assert.ok(d.days.d2);
  const m = mergeMistakes(
    { items: [{ kind: 'word', target: 'Journey', count: 2, lastAt: '2026-11-02' }] },
    {
      items: [
        { kind: 'word', target: 'journey', count: 5, lastAt: '2026-11-01' },
        { kind: 'word', target: 'quiet', count: 1 },
      ],
    },
  );
  assert.equal(m.items.length, 2);
  assert.equal(m.items[0].count, 5);
  assert.equal(m.items[0].lastAt, '2026-11-02');
});

test('合并恢复：素材按 id 合并、设置保持当前、已有录音不覆盖、缺的文件补上；先做保险备份', () => {
  const src = tmp();
  put(src, 'store.json', {
    settings: { theme: 'dark' },
    docs: [
      { id: 'd1', title: '旧' },
      { id: 'd2', title: '只在备份里' },
    ],
  });
  put(src, 'recordings/d1/history.json', 'BACKUP');
  put(src, 'recordings/d2/history.json', 'D2');
  put(src, 'activity/2026-11.jsonl', '{"type":"a","t":"2026-11-01T00:00:00Z"}\n');
  const file = path.join(tmp(), 'b.msbackup');
  createBackup(src, file, { recordings: true });
  const dst = tmp();
  put(dst, 'store.json', { settings: { theme: 'light' }, docs: [{ id: 'd1', title: '当前' }] });
  put(dst, 'recordings/d1/history.json', 'CURRENT');
  put(dst, 'activity/2026-11.jsonl', '{"type":"b","t":"2026-11-05T00:00:00Z"}\n');
  let n = 0;
  const r = mergeBackup(dst, file, { before: () => ++n });
  assert.equal(n, 1);
  const s = read(dst, 'store.json');
  assert.deepEqual(
    s.docs.map((d) => d.title),
    ['当前', '只在备份里'],
  );
  assert.equal(s.settings.theme, 'light');
  assert.equal(fs.readFileSync(path.join(dst, 'recordings/d1/history.json'), 'utf8'), 'CURRENT');
  assert.equal(fs.readFileSync(path.join(dst, 'recordings/d2/history.json'), 'utf8'), 'D2');
  assert.equal(fs.readFileSync(path.join(dst, 'activity/2026-11.jsonl'), 'utf8').trim().split('\n').length, 2);
  assert.ok(r.added >= 1 && r.skipped >= 1);
});

test('磁盘清理：只列出孤立的媒体 / 录音、没人用的配音缓存和临时文件，按类别删除', () => {
  const b = tmp();
  put(b, 'media/d1/audio.wav', 'x'.repeat(10));
  put(b, 'media/d_gone/audio.wav', 'x'.repeat(20));
  put(b, 'recordings/d_gone/a.wav', 'x'.repeat(5));
  put(b, 'tts/used.mp3', 'u');
  put(b, 'tts/orphan.mp3', 'o'.repeat(7));
  put(b, 'tmp/junk.bin', 'j');
  put(b, 'recordings/misc/x.wav', 'm');
  put(b, 'store.json', '{}');
  const docs = [{ id: 'd1', segments: [{ ttsFile: path.join(b, 'tts', 'used.mp3') }] }];
  const plan = planCleanup(b, docs);
  assert.deepEqual(plan.groups.map((g) => g.kind).sort(), ['media', 'recordings', 'tmp', 'tts']);
  assert.equal(plan.groups.find((g) => g.kind === 'media').bytes, 20);
  const u = usage(b);
  assert.equal(u.areas.find((a) => a.key === 'media').bytes, 30);
  const r = runCleanup(b, docs, ['media', 'tts']);
  assert.equal(r.count, 2);
  assert.ok(!fs.existsSync(path.join(b, 'media/d_gone')));
  assert.ok(fs.existsSync(path.join(b, 'media/d1/audio.wav')));
  assert.ok(fs.existsSync(path.join(b, 'tts/used.mp3')));
  assert.ok(fs.existsSync(path.join(b, 'recordings/d_gone')), '没勾选的类别不删');
  assert.ok(!plan.items.some((x) => x.path.includes('misc')), 'misc 不算孤立');
});
