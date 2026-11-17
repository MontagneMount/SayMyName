#!/usr/bin/env node
// Q5 / Q60：新手引导用的示范素材 resources/demo/demo.mspack —— 一篇短文，每句都带预先合成好的配音，
// 第一次启动自动导入，不联网也能马上点句子播放。源文件 content/demo/welcome.md（格式同 content/packs）。
// 用法：node scripts/build-demo.mjs   （需要联网，用 Edge TTS 默认音色 Sonia、1.0 倍速合成；只在改了示范文本时跑一次）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArticle, checkArticle, buildDoc } from './build-packs.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'content', 'demo', 'welcome.md');
const OUT = path.join(ROOT, 'resources', 'demo', 'demo.mspack');
const tts = require('../electron/lib/tts.js');
const { exportPack } = require('../electron/lib/packs.js');
const { DEMO_PACK_ID } = require('../electron/lib/demo.js');

async function main() {
  const art = parseArticle(fs.readFileSync(SRC, 'utf8'));
  const r = checkArticle(art);
  if (r.errors.length) throw new Error(r.errors.join('；'));
  const doc = buildDoc(DEMO_PACK_ID, SRC, art);
  doc.id = 'welcome';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-demo-'));
  let t = 0;
  for (const s of doc.segments) {
    const out = path.join(tmp, `${s.id}.mp3`);
    const a = await tts.synth(s.text, { voice: tts.DEFAULT_VOICE, rate: 1 }, out);
    if (a.truncated) throw new Error(`第 ${s.idx + 1} 句配音不完整`);
    s.ttsFile = out;
    s.ttsVoice = tts.DEFAULT_VOICE;
    s.ttsRate = 1;
    s.ttsDuration = a.duration;
    s.start = Math.round(t * 100) / 100;
    t += a.duration;
    s.end = Math.round(t * 100) / 100;
    t += 0.4;
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const res = exportPack([doc], {
    out: OUT,
    withAudio: true,
    meta: {
      id: DEMO_PACK_ID,
      title: '新手示范',
      description: '第一次打开时自动导入的示范素材，每句都带配音，可以直接播放和跟读',
      license: 'CC0-1.0',
      source: 'original',
    },
    app: { name: 'build-demo', version: '1' },
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`→ ${path.relative(ROOT, OUT)}（${(res.bytes / 1024).toFixed(1)} KB，${res.audio} 句配音）`);
}

main().catch((e) => {
  console.error(e && e.message ? e.message : e);
  process.exit(1);
});
