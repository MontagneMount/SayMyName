import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocStore, createMemoryBackend, createIdbBackend } from '../../src/platform/webStore.js';
import { createWebPlatform } from '../../src/platform/web.js';

/** 极简 IndexedDB 假实现：只覆盖 webStore 用到的 open / 升级 / getAll / get / put / delete */
function fakeIdb() {
  const dbs = new Map();
  const req = (fn) => {
    const r = {};
    queueMicrotask(() => {
      try {
        r.result = fn();
        r.onsuccess && r.onsuccess();
      } catch (e) {
        r.error = e;
        r.onerror && r.onerror();
      }
    });
    return r;
  };
  return {
    opened: 0,
    open(name) {
      this.opened++;
      const r = {};
      queueMicrotask(() => {
        let fresh = false;
        if (!dbs.has(name)) {
          dbs.set(name, new Map());
          fresh = true;
        }
        const stores = dbs.get(name);
        r.result = {
          objectStoreNames: { contains: (n) => stores.has(n) },
          createObjectStore: (n) => stores.set(n, new Map()),
          transaction: (n) => ({
            objectStore: () => {
              const m = stores.get(n);
              const c = (x) => (x === undefined ? undefined : structuredClone(x));
              return {
                getAll: () => req(() => [...m.values()].map(c)),
                getAllKeys: () => req(() => [...m.keys()]),
                get: (id) => req(() => c(m.get(id))),
                put: (v) => req(() => m.set(v.id, c(v)) && v.id),
                delete: (id) => req(() => void m.delete(id)),
              };
            },
          }),
        };
        if (fresh && r.onupgradeneeded) r.onupgradeneeded();
        r.onsuccess && r.onsuccess();
      });
      return r;
    },
  };
}

async function exercise(store) {
  assert.deepEqual(await store.getDocs(), []);
  await store.upsertDoc({ id: 'a', title: 'A', segments: [] });
  await store.upsertDoc({ id: 'b', title: 'B', segments: [] });
  assert.deepEqual(
    (await store.getDocs()).map((d) => d.id),
    ['b', 'a'],
    '新素材排最前',
  );
  await store.upsertDoc({ id: 'a', title: 'A2', segments: [] });
  assert.deepEqual(
    (await store.getDocs()).map((d) => d.id),
    ['b', 'a'],
    '覆盖不改变位置',
  );
  assert.equal((await store.updateDoc('a', { title: 'A3' })).title, 'A3');
  assert.equal(await store.updateDoc('zz', { title: 'x' }), null);
  assert.equal('_order' in (await store.getDoc('a')), false, '内部排序字段不外露');
  await store.upsertDoc({ id: 'c', title: 'C', segments: [] });
  assert.deepEqual(
    (await store.reorderDocs(['a', 'c'])).map((d) => d.id),
    ['a', 'c', 'b'],
    '没列出的补在后面',
  );
  assert.deepEqual(
    (await store.getDocs()).map((d) => d.id),
    ['a', 'c', 'b'],
  );
  await store.removeDoc('c');
  assert.deepEqual(
    (await store.getDocs()).map((d) => d.id),
    ['a', 'b'],
  );
  assert.equal(await store.getDoc('c'), null);
  await assert.rejects(store.upsertDoc({ title: 'no id' }));
}

test('3.2 网页版存储：内存后端和桌面端 store 行为一致', async () => {
  await exercise(createDocStore(createMemoryBackend()));
});

test('3.2 网页版存储：IndexedDB 后端（建表、读写、重开后数据还在）', async () => {
  const idb = fakeIdb();
  await exercise(createDocStore(createIdbBackend(idb, 't1')));
  const again = createDocStore(createIdbBackend(idb, 't1'));
  assert.equal(again.backend, 'indexeddb');
  assert.deepEqual(
    (await again.getDocs()).map((d) => d.title),
    ['A3', 'B'],
  );
});

test('3.2 网页版平台：素材方法走存储，其余仍提示暂不支持', async () => {
  const p = createWebPlatform({ demo: false, docs: createDocStore(createMemoryBackend()) });
  assert.equal(p.storageBackend, 'memory');
  assert.deepEqual(await p.getDocs(), []);
  assert.equal(await p.updateDoc('x', {}), null);
  await assert.rejects(p.importFile('x'), /网页版暂不支持/);
});

test('3.2 网页版入口：node 里（非 web 构建、没有 window.api）getPlatform 仍是 null', async () => {
  const { getPlatform, isWebBuild, platformName } = await import('../../src/platform/index.js');
  assert.equal(isWebBuild(), false);
  assert.equal(getPlatform(), null);
  assert.equal(platformName(), 'none');
});

test('3.2 网页版录音：每句存最近一条，内存和 IndexedDB 后端都能读回', async () => {
  for (const backend of [createMemoryBackend(), createIdbBackend(fakeIdb(), 'recs1')]) {
    const st = createDocStore(backend);
    assert.equal(await st.getRec({ docId: 'd', segId: 's1' }), null);
    await st.saveRec({ docId: 'd', segId: 's1', bytes: new Uint8Array([1, 2, 3]), mime: 'audio/webm' });
    await st.saveRec({ docId: 'd', segId: 's1', bytes: new Uint8Array([4, 5]), mime: 'audio/ogg' });
    const r = await st.getRec({ docId: 'd', segId: 's1' });
    assert.deepEqual([...r.bytes], [4, 5]);
    assert.equal(r.mime, 'audio/ogg');
  }
});

test('3.2 网页版删素材：连同它的跟读录音一起删，别的素材的录音不动', async () => {
  for (const backend of [createMemoryBackend(), createIdbBackend(fakeIdb(), 'recs2')]) {
    const st = createDocStore(backend);
    await st.upsertDoc({ id: 'a', title: 'A', segments: [] });
    await st.upsertDoc({ id: 'b', title: 'B', segments: [] });
    await st.saveRec({ docId: 'a', segId: 's1', bytes: new Uint8Array([1]) });
    await st.saveRec({ docId: 'a', segId: 's2', bytes: new Uint8Array([2]) });
    await st.saveRec({ docId: 'b', segId: 's1', bytes: new Uint8Array([3]) });
    await st.removeDoc('a');
    assert.deepEqual(
      (await st.getDocs()).map((d) => d.id),
      ['b'],
    );
    assert.equal(await st.getRec({ docId: 'a', segId: 's1' }), null);
    assert.equal(await st.getRec({ docId: 'a', segId: 's2' }), null);
    assert.deepEqual([...(await st.getRec({ docId: 'b', segId: 's1' })).bytes], [3]);
  }
});

test('3.2 网页版存储情况和清理无主录音', async () => {
  for (const backend of [createMemoryBackend(), createIdbBackend(fakeIdb(), 'recs3')]) {
    const st = createDocStore(backend);
    await st.upsertDoc({ id: 'a', title: 'A', segments: [] });
    await st.saveRec({ docId: 'a', segId: 's1', bytes: new Uint8Array(10) });
    // 模拟老版本：素材删了录音还在
    await st.saveRec({ docId: 'gone', segId: 's1', bytes: new Uint8Array(30) });
    await st.saveRec({ docId: 'gone', segId: 's2', bytes: new Uint8Array(5) });
    assert.deepEqual(await st.usage(), { docs: 1, recs: 3, recBytes: 45 });
    assert.deepEqual(await st.cleanupRecs(), { removed: 2, bytes: 35 });
    assert.deepEqual(await st.usage(), { docs: 1, recs: 1, recBytes: 10 });
    assert.deepEqual(await st.cleanupRecs(), { removed: 0, bytes: 0 });
  }
});
