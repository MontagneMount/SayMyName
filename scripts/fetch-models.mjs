/**
 * 可选：把 Whisper 模型下载到 resources/models/，打包后跟读评分可以离线使用。
 * 用法：npm run prepare:models               （默认 Xenova/whisper-small.en，q8 量化）
 *       set ASR_MODEL=Xenova/whisper-base.en && npm run prepare:models
 * 模型源默认 https://hf-mirror.com，可用 MODEL_HOST 覆盖。ONNX 文件按 Hub 给出的 LFS SHA256 校验。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { download, fetchText } from './_download.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const model = process.env.ASR_MODEL || 'Xenova/whisper-small.en';
const host = (process.env.MODEL_HOST || 'https://hf-mirror.com').replace(/\/$/, '');
const force = process.argv.includes('--force');
const dir = path.join(ROOT, 'resources', 'models', ...model.split('/'));

const FILES = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'special_tokens_map.json',
  'added_tokens.json',
  'vocab.json',
  'merges.txt',
  'normalizer.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
];

async function lfsHashes() {
  try {
    const list = JSON.parse(await fetchText(`${host}/api/models/${model}/tree/main/onnx`));
    const out = {};
    for (const f of list) if (f.lfs && f.lfs.oid) out[f.path] = f.lfs.oid;
    return out;
  } catch (e) {
    console.log(`拿不到 LFS 校验值（${e.message}），ONNX 文件将不做校验`);
    return {};
  }
}

const hashes = await lfsHashes();
let failed = false;
for (const f of FILES) {
  const dest = path.join(dir, ...f.split('/'));
  if (!force && fs.existsSync(dest) && fs.statSync(dest).size > 0) {
    console.log(`已存在，跳过 ${f}`);
    continue;
  }
  try {
    await download(`${host}/${model}/resolve/main/${f}`, dest, { sha256: hashes[f] || '', label: f });
    console.log(`OK ${f}`);
  } catch (e) {
    // 部分小文件在某些模型里不存在，不算致命
    const fatal = f === 'config.json' || f.endsWith('.onnx') || f === 'tokenizer.json';
    console[fatal ? 'error' : 'log'](`${fatal ? '失败' : '跳过'} ${f}：${e.message.split('\n')[0]}`);
    if (fatal) failed = true;
  }
}
if (failed) process.exit(1);
console.log(`\n模型已放到 ${dir}`);
