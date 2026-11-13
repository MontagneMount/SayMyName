// F1 常驻 ASR 实测：同一段音频识别 3 次，看第一次（含加载模型）和之后的耗时。
// 用法：node test/bench/asr-bench.mjs [模型名，默认 Xenova/whisper-small.en]
// 需要 ffmpeg 和本地模型（resources/models 下）或能访问 hf-mirror；不进 CI。
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tts = require('../../electron/lib/tts.js');
const asr = require('../../electron/lib/asr.js');

const model = process.argv[2] || 'Xenova/whisper-small.en';
const localDir = path.join(ROOT, 'resources', 'models');
const cacheDir = path.join(os.tmpdir(), 'ms-bench-models');
fs.mkdirSync(cacheDir, { recursive: true });
const text = 'I went to the park yesterday with my friends, and we played football until it got dark.';
const a = await tts.ensure(text, { voice: 'en-US-AriaNeural', rate: 1 }, path.join(os.tmpdir(), 'ms-bench-tts'));
const opts = { model, localDir, cacheDir, remoteHost: 'https://hf-mirror.com', timestamps: false };
const times = [];
for (let i = 0; i < 3; i++) {
  const t0 = Date.now();
  const r = await asr.transcribe(a.file, opts);
  times.push(Date.now() - t0);
  console.log(`#${i + 1} ${times[i]} ms（推理 ${r.ms} ms）  "${r.text}"`);
}
const st = asr.workerStats();
console.log(
  JSON.stringify({
    model,
    first: times[0],
    warm: Math.round((times[1] + times[2]) / 2),
    starts: st.starts,
    jobs: st.jobs,
  }),
);
asr.stopWorker();
