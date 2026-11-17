import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir } from './_helpers.mjs';

const require = createRequire(import.meta.url);
const { scoreReading } = require('../../electron/lib/score.js');
const { analyzePauses } = require('../../electron/lib/pace.js');
const { createHistory } = require('../../electron/lib/history.js');

const TARGET = 'one two three four five six seven eight nine ten';

test('审查（Q81）：10 词只读前 2 词、录音 1 秒、参考 5 秒 → 不再算成 600 词/分、流利度不因为“快”扣分', () => {
  const r = scoreReading({ target: TARGET, hypothesis: 'one two', duration: 1, referenceDuration: 5, audio: {} });
  assert.equal(r.stats.wpm, 120);
  assert.equal(r.stats.coverage, 20);
  assert.ok(r.breakdown.fluency >= 90, 'fluency ' + r.breakdown.fluency);
  assert.ok(!r.suggestions.some((x) => x.includes('语速偏快')), r.suggestions.join('|'));
  assert.ok(r.suggestions.some((x) => x.includes('没读出来')));
});

test('审查（Q81）：读完整句但真的读快了，仍提示偏快', () => {
  const r = scoreReading({ target: TARGET, hypothesis: TARGET, duration: 2, referenceDuration: 5, audio: {} });
  assert.equal(r.stats.wpm, 300);
  assert.ok(r.suggestions.some((x) => x.includes('语速偏快')));
  assert.ok(r.breakdown.fluency < 90);
});

test('审查：停顿分析的语速也只算读到的部分', () => {
  const full = analyzePauses({ silences: [], duration: 2, target: TARGET });
  const part = analyzePauses({ silences: [], duration: 2, target: TARGET, coverage: 0.2 });
  assert.equal(part.wpm, Math.round(full.wpm * 0.2));
});

test('审查：日语进步曲线按字/分（pace.unit = cpm 或 stats.cpm），单位带出来', (t) => {
  const rec = path.join(tmpDir(t), 'recordings');
  const h = createHistory(rec);
  const dir = path.join(rec, 'dj');
  fs.mkdirSync(dir, { recursive: true });
  const mk = (i, result) => {
    const wavPath = path.join(dir, `s${i}-${i}.wav`);
    fs.writeFileSync(wavPath, 'x');
    return { id: 'r' + i, at: '2026-11-10T0' + i + ':00:00Z', wavPath, rawPath: null, duration: 1, score: 80, result };
  };
  h.add('dj', 's1', mk(1, { score: 80, pace: { unit: 'cpm', wpm: 520 }, stats: { wpm: 90, cpm: 500 } }));
  h.add('dj', 's2', mk(2, { score: 80, stats: { wpm: 80, cpm: 480 } }));
  const p = h.progress('dj');
  assert.equal(p[0].unit, 'cpm');
  assert.equal(p[0].wpm, 500); // 520 和 480 的平均；520 超过英语的 400 上限也不丢
});

test('审查：趋势图日语用字/分和日语参考速度', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../src/components/PlayerPanel.jsx', import.meta.url), 'utf8');
  assert.match(src, /paceJa \? JA_REF_CPM/);
  assert.match(src, /paceJa \? tr\(' 字\/分'\)/);
  const hist = fs.readFileSync(new URL('../../electron/lib/history.js', import.meta.url), 'utf8');
  assert.match(hist, /unit: 'cpm'/);
});
