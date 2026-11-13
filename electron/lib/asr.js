/**
 * 语音识别入口：音频转成 16k float32 后交给常驻 worker（基础件 F1，见 asrworker.js）。
 * transcribe(audioPath, { model, remoteHost, cacheDir, localDir, language, timestamps, threads, onProgress, signal })
 *   → { text, chunks, duration, ms }
 * warm(opts)：提前加载模型（比如打开对话陪练的语音模式时），之后第一句也不用等加载。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { toFloat32 } = require('./ffmpeg');
const { createAsrWorker } = require('./asrworker');

let worker = null;
const getWorker = () => (worker = worker || createAsrWorker());

function jobOf(opts = {}) {
  return {
    model: opts.model || 'Xenova/whisper-base.en',
    remoteHost: opts.remoteHost || 'https://hf-mirror.com',
    cacheDir: opts.cacheDir || '',
    localDir: opts.localDir || '',
    language: opts.language || 'en',
    timestamps: opts.timestamps !== false,
    threads: opts.threads || 0,
  };
}

async function transcribe(audioPath, opts = {}) {
  const f32 = path.join(os.tmpdir(), `ss-${Date.now()}-${Math.round(Math.random() * 1e6)}.f32`);
  await toFloat32(audioPath, f32);
  try {
    return await getWorker().run(
      { type: 'transcribe', f32, ...jobOf(opts) },
      { onMessage: opts.onProgress, signal: opts.signal },
    );
  } finally {
    try {
      fs.unlinkSync(f32);
    } catch (_) {}
  }
}

/** 预热：加载模型但不识别。失败不抛错（真正识别时再报） */
async function warm(opts = {}) {
  try {
    return await getWorker().run({ type: 'load', ...jobOf(opts) }, { onMessage: opts.onProgress });
  } catch (e) {
    return { error: e.message };
  }
}

function stopWorker() {
  if (worker) worker.stop();
}

const workerStats = () => (worker ? worker.stats() : { running: false, starts: 0, jobs: 0, queued: 0 });

module.exports = { transcribe, warm, stopWorker, workerStats };
