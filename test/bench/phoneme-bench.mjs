// 2.1.1 第二步实测：音素识别模型的下载、加载、推理耗时，以及读对 / 故意读错时的音素分。
// 用法：node test/bench/phoneme-bench.mjs（需要 ffmpeg、能访问 hf-mirror；第一次会下载约 318 MB）；不进 CI。
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tts = require('../../electron/lib/tts.js');
const asr = require('../../electron/lib/asr.js');
const { scoreFromLogits } = require('../../electron/lib/pron/scorer.js');

const cacheDir = process.env.PHONEME_CACHE || path.join(os.tmpdir(), 'ms-bench-models');
fs.mkdirSync(cacheDir, { recursive: true });
const ttsDir = path.join(os.tmpdir(), 'ms-bench-tts');
const target = 'I think three things are very important.';
const cases = [
  ['读对', target],
  ['th→s、v→w', 'I sink sree sings are wery important.'],
];
let last = 0;
const opts = {
  cacheDir,
  onProgress: (m) => {
    if (m.type === 'progress' && m.stage === 'download' && m.progress - last >= 20) {
      last = m.progress;
      console.log(`  下载 ${m.file} ${Math.round(m.progress)}%`);
    }
  },
};
for (const [label, spoken] of cases) {
  const a = await tts.ensure(spoken, { voice: 'en-US-AriaNeural', rate: 1 }, ttsDir);
  for (let i = 0; i < 2; i++) {
    const t0 = Date.now();
    const out = await asr.phonemeLogits(a.file, opts);
    const r = scoreFromLogits(out, target);
    const ms = Date.now() - t0;
    if (i === 1 || label === '读对')
      console.log(
        `[${label}] #${i + 1} 总 ${ms} ms（推理 ${out.ms} ms，T=${out.T} V=${out.V} 词表 ${Object.keys(out.vocab).length}）总分 ${r.score}\n  ` +
          r.words
            .map(
              (w) =>
                `${w.word}:${w.score ?? '-'}[${w.phones.map((p) => `${p.ipa}${p.level === 'good' ? '' : p.level === 'skip' ? '?' : '!' + (p.heard || '')}`).join(' ')}]`,
            )
            .join('  '),
      );
  }
}
asr.stopWorker();
