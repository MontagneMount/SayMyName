// 3.6 日语识别端到端实测：Edge 日语音色读一句 → 多语种 Whisper（language=ja）识别 → 按日语评分。
// 用法：node test/bench/ja-asr-bench.mjs [模型名，默认 lang.js 里 ja 的 asrModel]
// 需要 ffmpeg、网络（配音 + 第一次下载模型，走 hf-mirror）；不进 CI。
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tts = require('../../electron/lib/tts.js');
const asr = require('../../electron/lib/asr.js');
const { asrModelFor, asrLanguageFor } = require('../../electron/lib/lang.js');
const { scoreReading } = require('../../electron/lib/score.js');

const model = process.argv[2] || asrModelFor('ja', 'Xenova/whisper-small.en');
const cacheDir = process.env.MS_MODEL_CACHE || path.join(os.tmpdir(), 'ms-bench-models');
fs.mkdirSync(cacheDir, { recursive: true });
const sentences = [
  '今日はとても良い天気ですね。',
  '駅までどのくらいかかりますか？',
  '昨日、友達と一緒に映画を見に行きました。',
];
const rows = [];
for (const text of sentences) {
  const a = await tts.ensure(text, { voice: 'ja-JP-NanamiNeural', rate: 1 }, path.join(os.tmpdir(), 'ms-bench-tts'));
  const t0 = Date.now();
  const r = await asr.transcribe(a.file, {
    model,
    language: asrLanguageFor('ja'),
    localDir: path.join(ROOT, 'resources', 'models'),
    cacheDir,
    remoteHost: 'https://hf-mirror.com',
    timestamps: false,
  });
  const s = scoreReading({
    target: text,
    hypothesis: r.text,
    duration: a.duration,
    referenceDuration: a.duration,
    lang: 'ja',
  });
  rows.push({ text, heard: r.text, ms: Date.now() - t0, accuracy: s.breakdown.accuracy, score: s.score });
  console.log(`${Date.now() - t0} ms  准确度 ${s.breakdown.accuracy}  "${text}" → "${r.text}"`);
}
console.log(JSON.stringify({ model, rows }));
asr.stopWorker();
