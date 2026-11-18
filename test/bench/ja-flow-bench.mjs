// 3.6 日语桌面流程实测（和主进程 import:text → 配音 → score:run 同一套函数）：
// 粘贴一篇日语 → 断句 → Nanami 配音 → 用另一个音色（Keita，0.9 倍速）当「我的录音」→ 转 16k wav、分析音量停顿 →
// 多语种 Whisper 识别 → 按日语评分；再故意漏读一句的后半，看准确度会不会降。
// 用法：node test/bench/ja-flow-bench.mjs；需要 ffmpeg、网络（配音 + 第一次下载模型）；不进 CI。
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tts = require('../../electron/lib/tts.js');
const asr = require('../../electron/lib/asr.js');
const ff = require('../../electron/lib/ffmpeg.js');
const { importText } = require('../../electron/lib/import.js');
const { asrModelFor, asrLanguageFor, voiceFor } = require('../../electron/lib/lang.js');
const { scoreReading } = require('../../electron/lib/score.js');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-ja-flow-'));
const cacheDir = process.env.MS_MODEL_CACHE || path.join(os.tmpdir(), 'ms-bench-models');
const ttsDir = path.join(os.tmpdir(), 'ms-bench-tts');
const settings = { wpm: 150, gap: 0.35, asrModel: 'Xenova/whisper-small.en', voice: 'en-GB-SoniaNeural' };
const text = '日本語を勉強しています。毎日少しずつ練習するのが大切です。「明日は晴れるかな？」と友達が言いました。';
const doc = await importText(text, { settings, dirs: { media: work }, title: '日本語フロー', lang: 'ja' });
console.log(`素材：lang=${doc.lang}，${doc.segments.length} 句`);
const model = asrModelFor(doc.lang, settings.asrModel);
const rows = [];
async function scoreOne(seg, spoken, tag) {
  const ref = await tts.ensure(seg.text, { voice: voiceFor(doc.lang, settings.voice), rate: 1 }, ttsDir);
  const rec = await tts.ensure(spoken, { voice: 'ja-JP-KeitaNeural', rate: 0.9 }, ttsDir);
  const wav = path.join(work, `${seg.id}-${tag}.wav`);
  await ff.normalizeWav(rec.file, wav);
  const audio = await ff.analyze(wav);
  const info = await ff.probe(wav);
  const t0 = Date.now();
  const r = await asr.transcribe(wav, {
    model,
    language: asrLanguageFor(doc.lang),
    cacheDir,
    remoteHost: 'https://hf-mirror.com',
    timestamps: false,
  });
  const res = scoreReading({
    target: seg.text,
    hypothesis: r.text,
    duration: info.duration,
    referenceDuration: ref.duration,
    audio,
    wpm: settings.wpm,
    lang: doc.lang,
  });
  const row = {
    seg: seg.id,
    tag,
    heard: r.text,
    asrMs: Date.now() - t0,
    score: res.score,
    ...res.breakdown,
    tips: (res.tips || res.suggestions || []).slice(0, 2),
  };
  rows.push(row);
  console.log(
    `${seg.id} ${tag.padEnd(7)} 总分 ${row.score} 准确 ${row.accuracy} 流利 ${row.fluency}  ${row.asrMs} ms  「${seg.text}」→「${r.text}」`,
  );
}
for (const seg of doc.segments) await scoreOne(seg, seg.text, 'full');
const last = doc.segments[doc.segments.length - 1];
await scoreOne(last, last.text.slice(0, Math.ceil(last.text.length / 2)) + '。', 'partial');
const full = rows.find((r) => r.seg === last.id && r.tag === 'full');
const part = rows.find((r) => r.tag === 'partial');
console.log(
  JSON.stringify({ model, segments: doc.segments.length, rows, partialLower: part.accuracy < full.accuracy }),
);
asr.stopWorker();
fs.rmSync(work, { recursive: true, force: true });
