/**
 * 常驻 ASR worker（基础件 F1）：模型只加载一次，按行收发 JSON。
 * stdin  一行一个任务：{ id, type: 'transcribe', f32, model, remoteHost, cacheDir, localDir, language }
 *                      （可选 threads：推理线程数；timestamps: false 表示短录音不要时间轴）
 *                      { id, type: 'phonemes', f32, out, model, remoteHost, cacheDir, localDir }：音素识别模型（规划 2.1.1），
 *                        逐帧 logits 以 float32 写到 out 文件，返回 { T, V, vocab, ms }
 *                      { id, type: 'load', ...同上不含 f32 }（预热）| { id, type: 'ping' } | { type: 'cancel', target } | { type: 'exit' }
 * stdout 一行一条消息：{ id, type: 'start'|'stage'|'progress'|'result'|'error', ... }；启动后先输出 { type: 'ready' }
 * 任务串行执行；取消由主进程负责（排队中的直接丢弃，执行中的结束进程重启）。
 */
import fs from 'fs';
import os from 'os';
import readline from 'readline';

// 实测（Core Ultra 5 125H）：4 个推理线程最快，线程再多反而变慢；稍微提高进程优先级也有帮助
const DEFAULT_THREADS = Math.max(1, Math.min(4, (os.cpus() || []).length || 4));
try {
  os.setPriority(os.constants.priority.PRIORITY_ABOVE_NORMAL);
} catch (_) {}

const send = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const pipes = new Map(); // key → Promise<pipeline>
let tf = null;

async function getPipeline(job) {
  const model = job.model || 'Xenova/whisper-base.en';
  let hasLocal = false;
  try {
    hasLocal = !!(job.localDir && fs.existsSync(job.localDir + '/' + model + '/config.json'));
  } catch (_) {}
  const threads = Number(job.threads) > 0 ? Math.round(job.threads) : DEFAULT_THREADS;
  const key = `${model}|${hasLocal ? job.localDir : ''}|${job.remoteHost || ''}|${threads}`;
  if (pipes.has(key)) return { asr: await pipes.get(key), model, cached: true };
  if (!tf) tf = await import('@huggingface/transformers');
  const { pipeline, env } = tf;
  if (job.cacheDir) env.cacheDir = job.cacheDir;
  if (job.remoteHost) env.remoteHost = job.remoteHost;
  if (hasLocal) {
    env.localModelPath = job.localDir;
    env.allowLocalModels = true;
    env.allowRemoteModels = false;
  } else {
    env.allowLocalModels = false;
    env.allowRemoteModels = true;
  }
  send({ id: job.id, type: 'stage', stage: 'load-model', model });
  const p = pipeline('automatic-speech-recognition', model, {
    dtype: 'q8',
    device: 'cpu',
    session_options: { intraOpNumThreads: threads, interOpNumThreads: 1 },
    progress_callback: (ev) => {
      if (ev && ev.status === 'progress' && typeof ev.progress === 'number') {
        send({ id: job.id, type: 'progress', stage: 'download', file: ev.file, progress: ev.progress });
      } else if (ev && ev.status === 'done') {
        send({ id: job.id, type: 'progress', stage: 'download', file: ev.file, progress: 100 });
      }
    },
  });
  pipes.set(key, p);
  try {
    return { asr: await p, model, cached: false };
  } catch (e) {
    pipes.delete(key);
    throw e;
  }
}

async function transcribe(job) {
  const { asr, model } = await getPipeline(job);
  send({ id: job.id, type: 'stage', stage: 'decode' });
  const buf = fs.readFileSync(job.f32);
  const f32 = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  send({ id: job.id, type: 'stage', stage: 'transcribe' });
  // 短录音（跟读、对话）不需要分块和时间戳，直接整段识别更快；长音频导入仍然分块并返回时间轴
  const duration = f32.length / 16000;
  const opts =
    job.timestamps === false && duration <= 28
      ? {}
      : { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true };
  if (!/\.en$/.test(model)) {
    opts.language = job.language || 'en';
    opts.task = 'transcribe';
  }
  const t0 = Date.now();
  const out = await asr(f32, opts);
  const chunks = (out.chunks || [])
    .map((c) => ({
      start: Array.isArray(c.timestamp) ? (c.timestamp[0] ?? 0) : 0,
      end: Array.isArray(c.timestamp) ? (c.timestamp[1] ?? c.timestamp[0] ?? 0) : 0,
      text: String(c.text || '').trim(),
    }))
    .filter((c) => c.text);
  return { text: String(out.text || '').trim(), chunks, duration, ms: Date.now() - t0 };
}

// 音素识别（规划 2.1.1 第二步）：wav2vec2 CTC 模型，输出 espeak 风格 IPA 记号的逐帧 logits
const ctcs = new Map();
async function getCtc(job) {
  const model = job.model || 'onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX';
  const threads = Number(job.threads) > 0 ? Math.round(job.threads) : DEFAULT_THREADS;
  const key = `${model}|${job.remoteHost || ''}|${threads}`;
  if (!ctcs.has(key)) {
    if (!tf) tf = await import('@huggingface/transformers');
    const { AutoProcessor, AutoModelForCTC, env } = tf;
    if (job.cacheDir) env.cacheDir = job.cacheDir;
    if (job.remoteHost) env.remoteHost = job.remoteHost;
    env.allowLocalModels = false;
    env.allowRemoteModels = true;
    send({ id: job.id, type: 'stage', stage: 'load-model', model });
    const progress_callback = (ev) => {
      if (ev && ev.status === 'progress' && typeof ev.progress === 'number')
        send({ id: job.id, type: 'progress', stage: 'download', file: ev.file, progress: ev.progress });
    };
    const p = Promise.all([
      AutoProcessor.from_pretrained(model, { progress_callback }),
      AutoModelForCTC.from_pretrained(model, {
        dtype: 'q8',
        device: 'cpu',
        session_options: { intraOpNumThreads: threads, interOpNumThreads: 1 },
        progress_callback,
      }),
      loadVocab(job, model),
    ]).then(([processor, net, vocab]) => ({ processor, net, vocab }));
    ctcs.set(key, p);
    p.catch(() => ctcs.delete(key));
  }
  return { ...(await ctcs.get(key)), model };
}

// 这个模型没有 tokenizer.json，只有 vocab.json（记号 → id），自己下载并缓存
async function loadVocab(job, model) {
  const file = job.cacheDir ? `${job.cacheDir}/${model}/vocab.json` : '';
  if (file && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const host = String(job.remoteHost || 'https://huggingface.co').replace(/\/+$/, '');
  const res = await fetch(`${host}/${model}/resolve/main/vocab.json`);
  if (!res.ok) throw new Error(`下载音素词表失败（HTTP ${res.status}）`);
  const text = await res.text();
  const vocab = JSON.parse(text);
  if (file) {
    fs.mkdirSync(file.replace(/\/vocab\.json$/, ''), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return vocab;
}

async function phonemes(job) {
  const { processor, net, vocab, model } = await getCtc(job);
  const buf = fs.readFileSync(job.f32);
  const f32 = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  send({ id: job.id, type: 'stage', stage: 'phonemes' });
  const t0 = Date.now();
  const inputs = await processor(f32);
  const { logits } = await net(inputs);
  const [, T, V] = logits.dims;
  const data = logits.data instanceof Float32Array ? logits.data : Float32Array.from(logits.data);
  fs.writeFileSync(job.out, Buffer.from(data.buffer, data.byteOffset, T * V * 4));
  return { T, V, vocab, model, duration: f32.length / 16000, ms: Date.now() - t0 };
}

const queue = [];
let busy = false;
async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const job = queue.shift();
    send({ id: job.id, type: 'start' });
    try {
      if (job.type === 'transcribe') send({ id: job.id, type: 'result', value: await transcribe(job) });
      else if (job.type === 'phonemes') send({ id: job.id, type: 'result', value: await phonemes(job) });
      else if (job.type === 'load') {
        const r = await getPipeline(job);
        send({ id: job.id, type: 'result', value: { loaded: r.model, cached: r.cached } });
      } else if (job.type === 'ping') send({ id: job.id, type: 'result', value: { pong: true, models: pipes.size } });
      else send({ id: job.id, type: 'error', message: `未知任务类型 ${job.type}` });
    } catch (err) {
      send({ id: job.id, type: 'error', message: err && err.message ? err.message : String(err) });
    }
  }
  busy = false;
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let job;
  try {
    job = JSON.parse(line);
  } catch (_) {
    return;
  }
  if (job.type === 'exit') process.exit(0);
  if (job.type === 'cancel') {
    // 还在排队的直接丢掉；已经开始的由主进程结束进程
    const k = queue.findIndex((j) => j.id === job.target);
    if (k >= 0) queue.splice(k, 1);
    return;
  }
  queue.push(job);
  pump();
});
rl.on('close', () => process.exit(0));
send({ type: 'ready', pid: process.pid });
