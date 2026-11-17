/**
 * 打包前检查：resources/bin 里的 ffmpeg / yt-dlp、离线词典和示范素材包必须在，缺了直接报错退出（非零退出码）。
 * resources/models 是可选的，没有模型只提示，不阻止打包。
 * 用法：npm run check:res（dist:win / pack:dir 前会自动跑）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.CHECK_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const platform = process.env.TARGET_PLATFORM || 'win32';
const exe = platform === 'win32' ? '.exe' : '';
const MIN = 1024 * 1024;

const required = [
  { file: path.join('resources', 'bin', `ffmpeg${exe}`), why: '音频处理（导入、评分、导出都要用）' },
  { file: path.join('resources', 'bin', `yt-dlp${exe}`), why: '视频链接导入' },
  { file: path.join('resources', 'dict', 'ecdict-lite.json.gz'), why: '离线词典和考试词表（npm run build:dict 生成）' },
  {
    file: path.join('resources', 'dict', 'cmudict.tsv.gz'),
    why: '音标词典（跟读评分的音标和音素对比，scripts/build-cmudict.mjs 生成）',
    min: 512 * 1024,
  },
  {
    file: path.join('resources', 'packs', 'cefr-a2.mspack'),
    why: '素材库 A2 分级包（npm run build:packs 生成）',
    min: 4 * 1024,
  },
  {
    file: path.join('resources', 'packs', 'cefr-b1.mspack'),
    why: '素材库 B1 分级包（npm run build:packs 生成）',
    min: 4 * 1024,
  },
  {
    file: path.join('resources', 'packs', 'cefr-b2.mspack'),
    why: '素材库 B2 分级包（npm run build:packs 生成）',
    min: 4 * 1024,
  },
  {
    file: path.join('resources', 'packs', 'scenes.mspack'),
    why: '素材库场景对话包（1.1.3，npm run build:packs 生成）',
    min: 4 * 1024,
  },
];

let missing = 0;
for (const r of required) {
  const p = path.join(ROOT, r.file);
  let size = 0;
  try {
    size = fs.statSync(p).size;
  } catch (_) {}
  if (size < (r.min || MIN)) {
    missing++;
    console.error(`  缺少 ${r.file}（${r.why}）`);
  } else {
    console.log(
      `  OK   ${r.file}（${size >= MIN ? (size / MIN).toFixed(1) + ' MB' : (size / 1024).toFixed(1) + ' KB'}）`,
    );
  }
}

const modelsDir = path.join(ROOT, 'resources', 'models');
// 审查 2026-11-17 高优先级 d：逐个检查默认识别模型，缺了就明确警告（不默认打包大模型，Q5 / Q30）
const DEFAULT_MODELS = ['whisper-small.en', 'whisper-tiny.en'];
const bundled = DEFAULT_MODELS.filter((n) => fs.existsSync(path.join(modelsDir, 'Xenova', n, 'config.json')));
const absent = DEFAULT_MODELS.filter((n) => !bundled.includes(n));
for (const n of bundled) console.log(`  OK   resources/models/Xenova/${n}（会作为「内置」模型打包）`);
if (absent.length) {
  console.warn(`\n  ⚠ 警告：resources/models 里没有 ${absent.join('、')}。`);
  console.warn(
    '    这样打出来的安装包不带这些识别模型，设置页会显示「未下载」，第一次跟读评分要联网下载；没网时评分用不了。',
  );
  console.warn('    需要离线可用就先运行 npm run prepare:models；只是自己用、能联网可以忽略这条。');
  if (process.argv.includes('--require-models')) {
    console.error('  --require-models：缺少内置模型，停止打包。');
    process.exit(1);
  }
}

if (missing) {
  console.error('\n打包前资源不齐。运行 npm run prepare:bin 自动下载，或手动把文件放进 resources\\bin\\。');
  process.exit(1);
}
console.log('\n打包资源检查通过。');
