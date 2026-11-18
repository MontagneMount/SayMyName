import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebPlatform, webDemoBytes } from '../../src/platform/web.js';
import { createDocStore, createMemoryBackend } from '../../src/platform/webStore.js';
import { importWebPack } from '../../src/platform/webPack.js';
import { WEB_DEMO_DOCS } from '../../src/platform/webDemoData.js';

const mk = (opts = {}) => {
  const docs = createDocStore(createMemoryBackend());
  return { docs, p: createWebPlatform({ storage: null, docs, ...opts }) };
};

test('网页版示范素材：3 篇（A1 / A2 / B1），只有文字，CC0，句子都有英文和中文', () => {
  const r = importWebPack(webDemoBytes());
  assert.equal(r.docs.length, WEB_DEMO_DOCS);
  assert.equal(r.docs.length, 3);
  assert.deepEqual(r.docs.map((d) => d.level).sort(), ['A1', 'A2', 'B1']);
  assert.equal(r.skippedAudio, 0);
  for (const d of r.docs) {
    assert.ok(d.segments.length >= 5, d.title);
    assert.ok(
      d.segments.every((s) => s.text && s.zh && !s.audio),
      d.title,
    );
    assert.equal(d.pack.license, 'CC0-1.0');
  }
});

test('网页版第一次打开：空的浏览器里导入示范，只导入一次', async () => {
  const { p, docs } = mk();
  const first = await p.getDocs();
  assert.equal(first.length, 3);
  assert.equal((await p.getSettings()).webDemoSeeded, true);
  // 全部删掉后再打开，不会又冒出来
  for (const d of first) await docs.removeDoc(d.id);
  const again = createWebPlatform({ storage: null, docs });
  assert.equal((await p.getDocs()).length, 0);
  assert.equal((await again.getDocs()).length, 3); // 另一个 storage：没有标记，等同新浏览器
});

test('网页版示范：标记存在就不再导入；已有素材的浏览器不导入、只记一笔；?nodemo / demo:false 关闭', async () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const docs = createDocStore(createMemoryBackend());
  const p1 = createWebPlatform({ storage, docs });
  const seeded = await p1.getDocs();
  for (const d of seeded) await docs.removeDoc(d.id);
  const p2 = createWebPlatform({ storage, docs });
  assert.equal((await p2.getDocs()).length, 0, '有标记，删除后不再导入');

  const b = mk();
  await b.docs.upsertDoc({ id: 'mine', title: 'mine', segments: [], createdAt: '2026-01-01' });
  assert.equal((await b.p.getDocs()).length, 1);
  assert.equal((await b.p.getSettings()).webDemoSeeded, true);

  const off = mk({ demo: false });
  assert.deepEqual(await off.p.getDocs(), []);
  assert.equal((await off.p.getSettings()).webDemoSeeded, undefined);
});
