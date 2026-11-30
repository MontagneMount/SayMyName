#!/usr/bin/env node
// Q5 / Q60：新手引导用的示范素材 resources/demo/demo.mspack —— 一篇短文，每句都带预先合成好的配音，
// 第一次启动自动导入，不联网也能马上点句子播放。源文件 content/demo/welcome.md（格式同 content/packs）。
// 2026-11-30：配音改用开源 Piper TTS + 音色 en_US-ljspeech-high（训练数据 LJ Speech 为公有领域），
// 生成的音频可以随安装包再分发（之前用的 Edge 神经音色不能确定可再分发）。
// 用法：PIPER_MODEL=/path/en_US-ljspeech-high.onnx [PIPER_BIN=piper] node scripts/build-demo.mjs
// （只在改了示范文本时跑一次；需要装好 piper-tts，ffmpeg 用 ffmpeg-static 自带的）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArticle, checkArticle, buildDoc } from './build-packs.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'content', 'demo', 'welcome.md');
const OUT = path.join(ROOT, 'resources', 'demo', 'demo.mspack');
const tts = require('../electron/lib/tts.js');
const ffmpeg = require('ffmpeg-static');
const PIPER_BIN = process.env.PIPER_BIN || 'piper';
const PIPER_MODEL = process.env.PIPER_MODEL || '';
// 写进每句的 ttsVoice，并在 THIRD_PARTY_NOTICES.md / 素材包署名里注明
const PIPER_VOICE = 'piper:en_US-ljspeech-high';

// 合成一句：Piper 出 wav，ffmpeg 转成 24 kHz 单声道 48 kbps mp3（和应用里 Edge TTS 的格式一致，包体小）
function synthPiper(text, out) {
  const wav = out.replace(/\.mp3$/, '.wav');
  execFileSync(PIPER_BIN, ['-m', PIPER_MODEL, '-f', wav], { input: text, stdio: ['pipe', 'ignore', 'ignore'] });
  execFileSync(ffmpeg, [
    '-y',
    '-loglevel',
    'error',
    '-i',
    wav,
    '-af',
    'volume=-1dB',
    '-ac',
    '1',
    '-ar',
    '24000',
    '-b:a',
    '48k',
    out,
  ]);
  fs.rmSync(wav, { force: true });
}

function durationOf(file) {
  let txt = '';
  try {
    execFileSync(ffmpeg, ['-hide_banner', '-i', file], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    txt = String(e.stderr || '');
  }
  const m = txt.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (!m) throw new Error(`读不到时长：${file}`);
  return Math.round((+m[1] * 3600 + +m[2] * 60 + +m[3]) * 100) / 100;
}
const { exportPack } = require('../electron/lib/packs.js');
const { DEMO_PACK_ID } = require('../electron/lib/demo.js');

async function main() {
  if (!PIPER_MODEL || !fs.existsSync(PIPER_MODEL)) throw new Error('请用 PIPER_MODEL 指向 en_US-ljspeech-high.onnx');
  const art = parseArticle(fs.readFileSync(SRC, 'utf8'));
  const r = checkArticle(art);
  if (r.errors.length) throw new Error(r.errors.join('；'));
  const doc = buildDoc(DEMO_PACK_ID, SRC, art);
  doc.id = 'welcome';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-demo-'));
  let t = 0;
  for (const s of doc.segments) {
    const out = path.join(tmp, `${s.id}.mp3`);
    synthPiper(s.text, out);
    const duration = durationOf(out);
    s.ttsFile = out;
    s.ttsVoice = PIPER_VOICE;
    // 预录配音：用户还在用默认音色时直接播放这份（不联网也能播），换了音色就按新音色重新合成
    s.ttsStandIn = tts.DEFAULT_VOICE;
    s.ttsRate = 1;
    s.ttsDuration = duration;
    s.start = Math.round(t * 100) / 100;
    t += duration;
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
      author: '文本：M-shadow Studio（CC0）；配音：Piper TTS 音色 en_US-ljspeech-high（训练数据 LJ Speech，公有领域）',
    },
    app: { name: 'build-demo', version: '2' },
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`→ ${path.relative(ROOT, OUT)}（${(res.bytes / 1024).toFixed(1)} KB，${res.audio} 句配音）`);
}

main().catch((e) => {
  console.error(e && e.message ? e.message : e);
  process.exit(1);
});
