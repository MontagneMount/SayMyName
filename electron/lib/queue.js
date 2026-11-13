/**
 * 2.5.4 处理队列（第一步）：导入、识别等后台任务统一排队，按类别限制并发（识别默认 1 个、联网任务默认 3 个），
 * 报告每个任务的阶段、进度、预计剩余时间；排队中的可以取消，失败的可以重试。
 * 正在运行的任务取消是“协作式”的：run(ctx) 里检查 ctx.canceled（现有的识别流程还不能中途停，会跑完后丢弃结果）。
 * 暂停（第二步）：排队中的任务暂停后不会被取走；正在运行的任务在下一个 ctx.checkpoint() 处停下（让出并发名额），
 * 继续后等有空位再接着跑。识别这种不能中途停的步骤，做完当前步骤才会停。
 * 重启恢复：任务的 meta.restore（{ type, args }，可序列化）由调用方保存，重启后按 type 重新入队。
 */
let seq = 0;

function createQueue({
  limits = { asr: 1, net: 3, cpu: 2 },
  onChange = () => {},
  now = () => Date.now(),
  keepDone = 20,
} = {}) {
  const jobs = [];
  const lim = { ...limits };

  const view = (j) => ({
    id: j.id,
    kind: j.kind,
    title: j.title,
    state: j.state,
    percent: j.percent,
    message: j.message,
    error: j.error,
    eta: j.eta,
    attempts: j.attempts,
    createdAt: j.createdAt,
    startedAt: j.startedAt,
    endedAt: j.endedAt,
    meta: j.meta,
  });
  const list = () => jobs.map(view);
  const changed = () => {
    try {
      onChange(list());
    } catch (_) {}
  };

  function prune() {
    const finished = jobs.filter((j) => ['done', 'failed', 'canceled'].includes(j.state));
    while (finished.length > keepDone) {
      const old = finished.shift();
      jobs.splice(jobs.indexOf(old), 1);
    }
  }

  function pump() {
    for (const j of jobs) {
      if (j.state !== 'queued') continue;
      const running = jobs.filter((x) => x.state === 'running' && x.kind === j.kind).length;
      if (running >= (lim[j.kind] || 1)) continue;
      start(j);
    }
  }

  function start(j) {
    if (j.resumeWaiting) {
      // 从 checkpoint 处继续：不重新执行 run
      const go = j.resumeWaiting;
      j.resumeWaiting = null;
      j.state = 'running';
      j.message = '继续';
      changed();
      go();
      return;
    }
    j.state = 'running';
    j.startedAt = now();
    j.attempts++;
    j.percent = 0;
    j.eta = null;
    const ctx = {
      get canceled() {
        return j.cancelRequested;
      },
      /** 步骤之间调用：被要求暂停时在这里等，继续后返回；被取消时抛错 */
      checkpoint() {
        if (j.cancelRequested) return Promise.reject(new Error('已取消'));
        if (!j.pauseRequested) return Promise.resolve();
        return new Promise((resolve, reject) => {
          j.pauseRequested = false;
          j.state = 'paused';
          j.message = '已暂停';
          j.eta = null;
          j.abortWait = reject;
          j.resumeWaiting = () => {
            j.abortWait = null;
            resolve();
          };
          changed();
          pump(); // 让出名额
        });
      },
      progress(percent, message) {
        if (typeof percent === 'number') j.percent = Math.max(0, Math.min(100, percent));
        if (message) j.message = message;
        const el = (now() - j.startedAt) / 1000;
        j.eta = j.percent > 3 && j.percent < 100 ? Math.round((el / j.percent) * (100 - j.percent)) : null;
        changed();
      },
    };
    changed();
    Promise.resolve()
      .then(() => j.run(ctx))
      .then(
        (res) => {
          j.endedAt = now();
          if (j.cancelRequested) {
            j.state = 'canceled';
            j.reject(new Error('已取消'));
          } else {
            j.state = 'done';
            j.percent = 100;
            j.eta = 0;
            j.resolve(res);
          }
        },
        (err) => {
          j.endedAt = now();
          j.state = j.cancelRequested ? 'canceled' : 'failed';
          j.error = (err && err.message) || String(err);
          j.reject(err);
        },
      )
      .finally(() => {
        prune();
        changed();
        pump();
      });
  }

  function makeDeferred(j) {
    j.promise = new Promise((res, rej) => {
      j.resolve = res;
      j.reject = rej;
    });
    j.promise.catch(() => {}); // 调用方不处理时不报未处理的拒绝
  }

  /** 加任务；返回 { id, promise } */
  function add({ kind = 'cpu', title = '', run, meta = {}, paused = false }) {
    const j = {
      id: 'job-' + now().toString(36) + '-' + ++seq,
      kind,
      title,
      run,
      meta,
      state: paused ? 'paused' : 'queued',
      percent: 0,
      message: paused ? '已暂停' : '排队中',
      error: null,
      eta: null,
      attempts: 0,
      createdAt: now(),
      cancelRequested: false,
      pauseRequested: false,
      resumeWaiting: null,
    };
    makeDeferred(j);
    jobs.push(j);
    changed();
    pump();
    return { id: j.id, promise: j.promise };
  }

  function cancel(id) {
    const j = jobs.find((x) => x.id === id);
    if (!j) return false;
    if ((j.state === 'paused' || j.state === 'queued') && j.abortWait) {
      // 停在 checkpoint 的任务：直接让它的 run 收到“已取消”
      j.cancelRequested = true;
      j.resumeWaiting = null;
      j.state = 'running';
      const abort = j.abortWait;
      j.abortWait = null;
      abort(new Error('已取消'));
      return true;
    }
    if (j.state === 'queued' || j.state === 'paused') {
      j.state = 'canceled';
      j.endedAt = now();
      j.reject(new Error('已取消'));
      changed();
      return true;
    }
    if (j.state === 'running') {
      j.cancelRequested = true;
      j.message = '正在取消（当前步骤结束后停止）';
      changed();
      return true;
    }
    return false;
  }

  /** 暂停：排队中的不再被取走；运行中的在下一个 checkpoint 停下 */
  function pause(id) {
    const j = jobs.find((x) => x.id === id);
    if (!j) return false;
    if (j.state === 'queued') {
      j.state = 'paused';
      j.message = '已暂停';
      changed();
      return true;
    }
    if (j.state === 'running') {
      j.pauseRequested = true;
      j.message = '正在暂停（当前步骤结束后停）';
      changed();
      return true;
    }
    return false;
  }

  /** 继续：回到排队，有空位就接着跑（运行到一半暂停的从 checkpoint 接着跑） */
  function resume(id) {
    const j = jobs.find((x) => x.id === id);
    if (!j) return false;
    if (j.state === 'running' && j.pauseRequested) {
      j.pauseRequested = false;
      j.message = '继续';
      changed();
      return true;
    }
    if (j.state !== 'paused') return false;
    j.state = 'queued';
    j.message = '排队中';
    changed();
    pump();
    return true;
  }

  /** 失败或已取消的任务重新排队；返回新的 promise */
  function retry(id) {
    const j = jobs.find((x) => x.id === id);
    if (!j || !['failed', 'canceled'].includes(j.state)) return null;
    j.state = 'queued';
    j.resumeWaiting = null;
    j.pauseRequested = false;
    j.error = null;
    j.message = '排队中（重试）';
    j.cancelRequested = false;
    makeDeferred(j);
    changed();
    pump();
    return { id: j.id, promise: j.promise };
  }

  function setLimit(kind, n) {
    lim[kind] = Math.max(1, Math.min(8, parseInt(n, 10) || 1));
    pump();
    return { ...lim };
  }

  function clearFinished() {
    for (let i = jobs.length - 1; i >= 0; i--)
      if (['done', 'failed', 'canceled'].includes(jobs[i].state)) jobs.splice(i, 1);
    changed();
  }

  /** 重启后要恢复的任务：排队 / 运行 / 暂停中、且带 meta.restore 的 */
  function pending() {
    return jobs
      .filter((j) => ['queued', 'running', 'paused'].includes(j.state) && j.meta && j.meta.restore)
      .map((j) => ({ ...j.meta.restore, title: j.title, paused: j.state === 'paused' }));
  }

  return { add, cancel, pause, resume, retry, list, pending, setLimit, clearFinished, limits: () => ({ ...lim }) };
}

module.exports = { createQueue };
