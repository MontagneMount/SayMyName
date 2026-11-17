import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { exportWebPack, importWebPack } from '../../src/platform/webPack.js';

const require = createRequire(import.meta.url);
const packs = require('../../electron/lib/packs.js');

const ATTR = { author: 'Alice', source: 'https://example.org/talks', license: 'CC-BY-4.0' };
const fromPack = (id, attr = ATTR) => ({
  id,
  title: 'Tea talk ' + id,
  sourceType: 'text',
  createdAt: '2026-11-17T00:00:00Z',
  segments: [{ id: 's0', text: 'I like tea.', start: 0, end: 2 }],
  pack: { id: 'p_orig', title: 'Original', version: 1, docId: 'x' + id, ...attr },
});

test('审查：网页版「导入 → 导出 → 再导入」保留作者、来源、许可证', () => {
  const r = exportWebPack([fromPack('w1')], { meta: { createdAt: '2026-11-17T00:00:00Z' } });
  assert.equal(r.manifest.author, 'Alice');
  assert.equal(r.manifest.license, 'CC-BY-4.0');
  assert.equal(r.manifest.source, ATTR.source);
  const back = importWebPack(r.bytes);
  assert.deepEqual(
    { author: back.docs[0].pack.author, source: back.docs[0].pack.source, license: back.docs[0].pack.license },
    ATTR,
  );
  assert.equal(back.docs[0].attribution, undefined, '署名只放在 doc.pack 上');
});

test('审查：几篇来自不同来源时 manifest 留空，但每篇的原始署名都保留', () => {
  const other = { author: 'Bob', source: 'own', license: 'CC0-1.0' };
  const r = exportWebPack([fromPack('w1'), fromPack('w2', other)], {});
  assert.equal(r.manifest.author, '');
  const back = importWebPack(r.bytes);
  const by = Object.fromEntries(back.docs.map((d) => [d.title, d.pack.author]));
  assert.equal(by['Tea talk w1'], 'Alice');
  assert.equal(by['Tea talk w2'], 'Bob');
});

test('审查：桌面版素材包同样保留每篇署名', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'attr-'));
  const out = path.join(dir, 'a.mspack');
  packs.exportPack([fromPack('d1')], { out, withAudio: false });
  const dirs = { media: path.join(dir, 'media'), tts: path.join(dir, 'tts') };
  const { manifest, docs } = packs.importPack(out, { dirs });
  assert.equal(manifest.author, 'Alice');
  assert.equal(docs[0].pack.license, 'CC-BY-4.0');
  assert.equal(docs[0].pack.source, ATTR.source);
  fs.rmSync(dir, { recursive: true, force: true });
});
