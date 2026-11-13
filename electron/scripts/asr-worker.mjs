/**
 * 常驻 ASR worker（基础件 F1）：模型只加载一次，按行收发 JSON。
 * stdin  一行一个任务：{ id, type: 'transcribe', f32, model, remoteHost, cacheDir, localDir, language }
 *                      { id, type: 'load', ...同上不含 f32 }（预热）| { id, type: 'ping' } | { type: 'cancel', target } | { type: 'exit' }
 * stdout 一行一条消息：{ id, type: 'start'|'stage'|'progress'|'result'|'error', ... }；启动后先输出 { type: 'ready' }
 * 任务串行执行；取消由主进程负责（排队中的直接丢弃，执行中的结束进程重启）。
 */
import fs from 'fs';
import readline from 'readline';

const send = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const pipes = new Map(); // key → Promise<pipeline>
let tf = null;

async function getPipeline(job) {
  const model = job.model || 'Xenova/whisper-base.en';
  let hasLocal = false;
  try {
    hasLocal = !!(job.localDir && fs.existsSync(job.localDir + '/' + model + '/config.json'));
  } catch (_) {}
  const key = `${model}|${hasLocal ? job.localDir : ''}|${job.remoteHost || ''}`;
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
  const opts = { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true };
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
  return { text: String(out.text || '').trim(), chunks, duration: f32.length / 16000, ms: Date.now() - t0 };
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
