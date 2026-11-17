import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enqueuePick, nextPick } from '../../src/lib/packQueue.js';

test('审查：一次选两个素材包，两个都排上队，按顺序弹出', () => {
  let st = { packPick: null, packQueue: [] };
  st = { ...st, ...enqueuePick(st, { file: 'a.mspack' }) };
  st = { ...st, ...enqueuePick(st, { file: 'b.mspack' }) };
  st = { ...st, ...enqueuePick(st, { file: 'c.mspack' }) };
  assert.equal(st.packPick.file, 'a.mspack');
  assert.deepEqual(
    st.packQueue.map((p) => p.file),
    ['b.mspack', 'c.mspack'],
  );
  st = { ...st, ...nextPick(st) };
  assert.equal(st.packPick.file, 'b.mspack');
  st = { ...st, ...nextPick(st) };
  st = { ...st, ...nextPick(st) };
  assert.equal(st.packPick, null);
  assert.deepEqual(st.packQueue, []);
});

test('审查：store 用队列而不是直接覆盖 packPick', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../src/store.js', import.meta.url), 'utf8');
  assert.match(src, /enqueuePick\(st, \{ file: p/);
  assert.doesNotMatch(src, /packPick: \{ file: p, \.\.\.preview \}/);
});
