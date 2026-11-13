/**
 * 常驻 ASR worker 管理（基础件 F1）
 * createAsrWorker({ script, execPath, env, idleMs, timeoutMs, spawn })
 *   .run(job, { onMessage, signal }) → Promise<value>    发一个任务（transcribe / load / ping），子进程里串行执行
 *   .stop()                                              结束子进程
 *   .stats()                                             { running, pid, starts, jobs, queued }
 * - 子进程第一次用到时才启动；空闲 idleMs（默认 10 分钟）后自动退出释放内存，下次再启动。
 * - 取消：排队中的任务通知子进程丢掉；执行中的任务结束子进程（推理无法中途打断），其余任务在新进程里继续。
 * - 子进程意外退出：执行中的任务报错，其余任务自动重启进程继续。
 */
const { spawn: realSpawn } = require('child_process');
const path = require('path');

const DEFAULT_SCRIPT = path.join(__dirname, '..', 'scripts', 'asr-worker.mjs');

function cancelError() {
  const e = new Error('已取消');
  e.code = 'ABORTED';
  return e;
}

function createAsrWorker({
  script = DEFAULT_SCRIPT,
  execPath = process.execPath,
  env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  idleMs = 10 * 60 * 1000,
  timeoutMs = 15 * 60 * 1000,
  spawn = realSpawn,
} = {}) {
  let child = null;
  let current = null; // 子进程正在执行的任务 id
  let seq = 0;
  let starts = 0;
  let jobs = 0;
  let idleTimer = null;
  const pending = new Map(); // id → { job, resolve, reject, onMessage, timer, cancelled }

  function write(c, obj) {
    try {
      c.stdin.write(JSON.stringify(obj) + '\n');
    } catch (_) {}
  }

  function start() {
    starts++;
    current = null;
    let buf = '';
    let stderr = '';
    const c = spawn(execPath, [script], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    c.stdout.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line.trim() && c === child) onLine(line);
      }
    });
    c.stderr.on('data', (d) => {
      stderr = (stderr + d.toString()).slice(-2000);
    });
    let exited = false;
    const exit = (reason) => {
      if (exited) return;
      exited = true;
      onExit(c, reason);
    };
    c.on('error', (e) => exit(e.message));
    c.on('close', (code) => exit(stderr.trim().slice(-500) || `退出码 ${code}`));
    child = c;
    return c;
  }

  function onLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch (_) {
      return;
    }
    if (msg.type === 'start') {
      current = msg.id;
      return;
    }
    const p = msg.id != null && pending.get(msg.id);
    if (!p) return;
    if (msg.type === 'result' || msg.type === 'error') {
      if (current === msg.id) current = null;
      settle(msg.id, msg.type === 'error' ? new Error(msg.message || '语音识别失败') : null, msg.value);
      armIdle();
    } else if (p.onMessage) {
      try {
        p.onMessage(msg);
      } catch (_) {}
    }
  }

  function settle(id, err, value) {
    const p = pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(id);
    if (err) p.reject(err);
    else p.resolve(value);
  }

  function onExit(c, reason) {
    if (c !== child) return; // 主动 stop 掉的旧进程
    child = null;
    clearTimeout(idleTimer);
    const head = current;
    current = null;
    if (head != null && pending.has(head)) {
      const p = pending.get(head);
      settle(
        head,
        p.cancelled ? cancelError() : p.timedOut ? timeoutError() : new Error(`语音识别进程意外退出：${reason}`),
      );
    }
    // 其余还没结束的任务交给新进程
    if (pending.size) {
      const c2 = start();
      for (const p of pending.values()) write(c2, p.job);
    }
  }

  function timeoutError() {
    return new Error('语音识别超时（首次使用需下载模型，请检查网络或切换模型源）');
  }

  function armIdle() {
    clearTimeout(idleTimer);
    if (pending.size || !child || !idleMs) return;
    idleTimer = setTimeout(() => {
      if (!pending.size) stop();
    }, idleMs);
    if (idleTimer.unref) idleTimer.unref();
  }

  function killChild() {
    if (!child) return;
    try {
      child.kill();
    } catch (_) {}
  }

  function abortJob(id, kind) {
    const p = pending.get(id);
    if (!p) return;
    if (current === id && child) {
      p[kind] = true;
      killChild(); // onExit 里结束它，其余任务换新进程
    } else {
      if (child) write(child, { type: 'cancel', target: id });
      settle(id, kind === 'cancelled' ? cancelError() : timeoutError());
      armIdle();
    }
  }

  function run(job, { onMessage, signal } = {}) {
    if (signal && signal.aborted) return Promise.reject(cancelError());
    const id = ++seq;
    jobs++;
    clearTimeout(idleTimer);
    const full = { ...job, id };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => abortJob(id, 'timedOut'), timeoutMs);
      pending.set(id, { job: full, resolve, reject, onMessage, timer });
      if (signal) signal.addEventListener('abort', () => abortJob(id, 'cancelled'), { once: true });
      write(child || start(), full);
    });
  }

  function stop() {
    clearTimeout(idleTimer);
    const c = child;
    child = null;
    current = null;
    for (const id of [...pending.keys()]) settle(id, new Error('语音识别进程已停止'));
    if (!c) return;
    write(c, { type: 'exit' });
    const t = setTimeout(() => {
      try {
        c.kill();
      } catch (_) {}
    }, 1500);
    if (t.unref) t.unref();
  }

  return {
    run,
    stop,
    stats: () => ({ running: !!child, pid: child ? child.pid : null, starts, jobs, queued: pending.size }),
  };
}

module.exports = { createAsrWorker, DEFAULT_SCRIPT };
