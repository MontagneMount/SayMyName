// 测试用假 ASR worker：协议和 electron/scripts/asr-worker.mjs 一样，但不加载模型
import readline from 'readline';
const send = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const queue = [];
let busy = false;
let loads = 0;
async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const job = queue.shift();
    send({ id: job.id, type: 'start' });
    if (job.crash) process.exit(3);
    if (job.type === 'load') loads++;
    send({ id: job.id, type: 'stage', stage: 'transcribe' });
    await new Promise((r) => setTimeout(r, job.delay || 5));
    if (job.fail) send({ id: job.id, type: 'error', message: 'boom' });
    else send({ id: job.id, type: 'result', value: { text: String(job.f32 || ''), pid: process.pid, loads } });
  }
  busy = false;
}
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const job = JSON.parse(line);
  if (job.type === 'exit') process.exit(0);
  if (job.type === 'cancel') {
    const k = queue.findIndex((j) => j.id === job.target);
    if (k >= 0) queue.splice(k, 1);
    return;
  }
  queue.push(job);
  pump();
});
send({ type: 'ready' });
