import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';

const { createHistory, migrateStore, reconcileSegments } = require('../../electron/lib/history.js');
const { writeJsonAtomic, readJson } = require('../../electron/lib/jsonfile.js');

function fakeRec(dir, segId, i, score, at) {
  const wavPath = path.join(dir, `${segId}-${i}.wav`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(wavPath, 'x');
  return {
    id: 'r' + i,
    at: at || new Date(Date.UTC(2026, 10, 10, 2, i)).toISOString(),
    wavPath,
    rawPath: null,
    duration: 1,
    score,
    result: { score, breakdown: { accuracy: score, fluency: score, volume: score } },
  };
}

test('迁移：录音条数守恒，store 里不再有 recordings，先备份 store.json', (t) => {
  const base = tmpDir(t);
  const rec = path.join(base, 'recordings');
  const storePath = path.join(base, 'store.json');
  const d1 = path.join(rec, 'd1');
  const state = {
    docs: [
      {
        id: 'd1',
        segments: [
          { id: 's1', text: 'a', recordings: [fakeRec(d1, 's1', 1, 60), fakeRec(d1, 's1', 2, 80)] },
          { id: 's2', text: 'b', recordings: [fakeRec(d1, 's2', 3, 70)] },
        ],
      },
      { id: 'd2', segments: [{ id: 's1', text: 'c' }] },
    ],
  };
  writeJsonAtomic(storePath, state);
  const h = createHistory(rec);
  const m = migrateStore(state, h, { storePath, version: '2.0.0' });
  assert.equal(m.migrated, 3);
  assert.equal(m.docs, 1);
  assert.ok(fs.existsSync(storePath + '.bak-2.0.0'));
  assert.equal(state.schemaVersion, 2);
  assert.ok(!JSON.stringify(state).includes('"recordings"'));
  assert.equal(state.docs[0].segments[0].attempts, 2);
  assert.equal(state.docs[0].segments[0].lastRec.score, 80);
  assert.equal(state.docs[1].segments[0].attempts, 0);
  // 从磁盘重新读：条数守恒，文件存的是相对路径
  const h2 = createHistory(rec);
  assert.equal(h2.count('d1'), 3);
  const raw = readJson(path.join(d1, 'index.json'));
  assert.equal(raw.segs.s1[0].file, 's1-1.wav');
  assert.ok(fs.existsSync(h2.get('d1', 's1')[0].wavPath));
  // 再迁移一次什么都不做
  assert.equal(migrateStore(state, h2, { storePath }).migrated, 0);
});

test('保留策略：每句只留最近 N 条，只删最旧的，并删除对应录音文件', (t) => {
  const rec = path.join(tmpDir(t), 'recordings');
  const h = createHistory(rec);
  const dir = path.join(rec, 'd1');
  const recs = [1, 2, 3, 4, 5].map((i) => fakeRec(dir, 's1', i, 50 + i));
  for (const r of recs) h.add('d1', 's1', r);
  assert.equal(h.prune('d1', 3), 2);
  const left = h.get('d1', 's1');
  assert.deepEqual(
    left.map((r) => r.id),
    ['r3', 'r4', 'r5'],
  );
  assert.ok(!fs.existsSync(recs[0].wavPath));
  assert.ok(fs.existsSync(recs[4].wavPath));
});

test('进步曲线：按本地日期，每天每句取最好分再求平均', (t) => {
  const rec = path.join(tmpDir(t), 'recordings');
  const h = createHistory(rec);
  const dir = path.join(rec, 'd1');
  h.add('d1', 's1', fakeRec(dir, 's1', 1, 60, '2026-11-10T02:00:00Z'));
  h.add('d1', 's1', fakeRec(dir, 's1', 2, 90, '2026-11-10T03:00:00Z'));
  h.add('d1', 's2', fakeRec(dir, 's2', 3, 70, '2026-11-10T04:00:00Z'));
  h.add('d1', 's1', fakeRec(dir, 's1', 4, 95, '2026-11-12T04:00:00Z'));
  h.add('d1', 's2', fakeRec(dir, 's2', 5, 10, 'not-a-date'));
  const p = h.progress('d1');
  assert.equal(p.length, 2);
  assert.deepEqual(p[0], { day: p[0].day, avg: 80, sentences: 2, attempts: 3, wpm: p[0].wpm });
  assert.equal(p[1].avg, 95);
});

test('语速趋势：每天取停顿分析的语速平均，老记录退回整体语速，没有就是 null', (t) => {
  const rec = path.join(tmpDir(t), 'recordings');
  const h = createHistory(rec);
  const dir = path.join(rec, 'd1');
  const withPace = (r, pace, stats) => ({
    ...r,
    result: { score: r.score, ...(pace ? { pace: { wpm: pace } } : {}), ...(stats ? { stats: { wpm: stats } } : {}) },
  });
  h.add('d1', 's1', withPace(fakeRec(dir, 's1', 1, 60, '2026-11-10T02:00:00Z'), 120, 100));
  h.add('d1', 's2', withPace(fakeRec(dir, 's2', 2, 70, '2026-11-10T03:00:00Z'), null, 140));
  h.add('d1', 's1', withPace(fakeRec(dir, 's1', 3, 80, '2026-11-12T03:00:00Z'), 9999, null));
  const p = h.progress('d1');
  assert.equal(p[0].wpm, 130);
  assert.equal(p[1].wpm, null);
});

test('拆句 / 合句 / 删句：清掉对应句子的历史和文件，句子上不留 recordings', (t) => {
  const rec = path.join(tmpDir(t), 'recordings');
  const h = createHistory(rec);
  const dir = path.join(rec, 'd1');
  const a = fakeRec(dir, 's1', 1, 60);
  const b = fakeRec(dir, 's2', 2, 70);
  h.add('d1', 's1', a);
  h.add('d1', 's2', b);
  h.add('d1', 's3', fakeRec(dir, 's3', 3, 80));
  const oldSegs = [{ id: 's1' }, { id: 's2' }, { id: 's3' }];
  const next = [
    { id: 's1', text: 'split', recordings: [], attempts: 1 },
    { id: 's3', attempts: 1, recordings: [{ id: 'stale' }] },
  ];
  const removed = reconcileSegments('d1', oldSegs, next, h);
  assert.equal(removed, 2);
  assert.equal(h.get('d1', 's1').length, 0);
  assert.equal(h.get('d1', 's2').length, 0);
  assert.equal(h.get('d1', 's3').length, 1);
  assert.ok(!fs.existsSync(a.wavPath) && !fs.existsSync(b.wavPath));
  assert.equal(next[0].attempts, 0);
  assert.ok(!('recordings' in next[1]));
});

test('素材 id 里有 ../ 时不会写到 recordings 目录外面', (t) => {
  const rec = path.join(tmpDir(t), 'recordings');
  const h = createHistory(rec);
  assert.equal(path.dirname(h.dirOf('../evil')), rec);
});
