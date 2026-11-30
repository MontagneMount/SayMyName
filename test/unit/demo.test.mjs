import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { seedDemo, demoPackFile, DEMO_PACK_ID } = require('../../electron/lib/demo.js');
const packs = require('../../electron/lib/packs.js');
const { DEFAULT_SETTINGS } = require('../../electron/lib/store.js');
const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

function harness(docs = [], settings = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-demo-test-'));
  const dirs = { media: path.join(base, 'media'), tts: path.join(base, 'tts') };
  const st = { settings: { ...settings }, docs: [...docs] };
  return {
    base,
    st,
    ctx: {
      dirs,
      getSettings: () => st.settings,
      setSettings: (p) => Object.assign(st.settings, p),
      getDocs: () => st.docs,
      onImported: (d) => st.docs.push(d),
    },
  };
}

test('示范素材包随安装包分发，每句都有配音、译文，预录配音顶替默认音色（不联网也能直接播）', () => {
  const file = demoPackFile({ resourcesPath: null });
  assert.ok(file && fs.existsSync(file), '缺少 resources/demo/demo.mspack');
  const { manifest, json, entries } = packs.readPack(file);
  assert.equal(manifest.id, DEMO_PACK_ID);
  assert.equal(manifest.docs.length, 1);
  const doc = json(manifest.docs[0].file);
  assert.ok(doc.segments.length >= 4);
  for (const s of doc.segments) {
    assert.ok(s.zh, `${s.id} 没有译文`);
    assert.ok(s.audio && entries[s.audio] && entries[s.audio].length > 2048, `${s.id} 没有配音`);
    // 2026-11-30：配音改用开源 Piper（en_US-ljspeech-high，训练数据公有领域），顶替默认音色播放
    assert.equal(s.ttsVoice, 'piper:en_US-ljspeech-high');
    assert.equal(s.ttsStandIn, DEFAULT_SETTINGS.voice);
    assert.equal(s.ttsRate, DEFAULT_SETTINGS.rate);
    assert.ok(s.ttsDuration > 0);
  }
  assert.ok(
    pkg.build.extraResources.some((r) => r.from === 'resources/demo' && r.to === 'demo'),
    '安装包里要带上 resources/demo',
  );
});

test('第一次启动（没有素材）导入示范，只导入一次，配音文件落到 tts 目录', () => {
  const h = harness();
  const a = seedDemo(h.ctx);
  assert.equal(a.seeded, true);
  assert.equal(h.st.docs.length, 1);
  assert.equal(h.st.settings.demoSeeded, true);
  const doc = h.st.docs[0];
  assert.equal(doc.pack.id, DEMO_PACK_ID);
  assert.equal(doc.ttsDone, doc.segments.length);
  for (const s of doc.segments) assert.ok(fs.existsSync(s.ttsFile));
  // 删掉示范之后再启动也不会再导入
  h.st.docs.length = 0;
  assert.deepEqual(seedDemo(h.ctx), { seeded: false, reason: 'done' });
  assert.equal(h.st.docs.length, 0);
  fs.rmSync(h.base, { recursive: true, force: true });
});

test('老用户已经有素材：不导入示范，只记一笔', () => {
  const h = harness([{ id: 'd1', segments: [] }]);
  assert.deepEqual(seedDemo(h.ctx), { seeded: false, reason: 'has-docs' });
  assert.equal(h.st.docs.length, 1);
  assert.equal(h.st.settings.demoSeeded, true);
  fs.rmSync(h.base, { recursive: true, force: true });
});

test('找不到示范包时不报错、也不标记（下次装好了还能导入）', () => {
  const h = harness();
  assert.deepEqual(seedDemo({ ...h.ctx, file: path.join(h.base, 'nope.mspack') }), {
    seeded: false,
    reason: 'missing',
  });
  assert.equal(h.st.settings.demoSeeded, undefined);
  fs.rmSync(h.base, { recursive: true, force: true });
});

test('示范素材包注明配音来源（Piper + LJ Speech 公有领域），包体保持小巧', () => {
  const file = demoPackFile({ resourcesPath: null });
  const { manifest } = packs.readPack(file);
  assert.match(manifest.author, /Piper/);
  assert.match(manifest.author, /en_US-ljspeech-high/);
  assert.match(manifest.author, /公有领域/);
  assert.ok(fs.statSync(file).size < 160 * 1024, '示范素材包应该很小');
  const notices = fs.readFileSync(new URL('../../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8');
  assert.match(notices, /en_US-ljspeech-high/);
  assert.doesNotMatch(notices, /demo[^\n]*不属于 CC0/);
});
