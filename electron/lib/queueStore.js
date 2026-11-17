/**
 * 2.5.4 队列持久化：把没做完的任务（{ type, args, title, paused }）写进 userdata/queue.json，重启后读回来。
 * 只保留已知类型、参数是普通对象的条目；文件坏了当作没有。
 */
const fs = require('fs');

const TYPES = new Set(['file', 'url', 'web', 'rss', 'translate', 'tts']);

function clean(list) {
  return (Array.isArray(list) ? list : [])
    .filter((j) => j && TYPES.has(j.type) && j.args && typeof j.args === 'object')
    .slice(0, 200)
    .map((j) => ({ type: j.type, args: j.args, title: String(j.title || ''), paused: !!j.paused }));
}

function saveQueue(file, list) {
  const jobs = clean(list);
  if (!jobs.length) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return 0;
  }
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), jobs }, null, 2));
  fs.renameSync(tmp, file);
  return jobs.length;
}

/** 读出来后就删掉文件（恢复入队后会按新的状态重新保存），避免一个坏任务每次启动都重来 */
function loadQueue(file) {
  let data = null;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return [];
  }
  try {
    fs.unlinkSync(file);
  } catch (_) {}
  return clean(data && data.jobs);
}

/**
 * 审查 2026-11-17：队列变化后延迟写盘（合并频繁变化），退出时同步写最后一份并冻结，
 * 之后退出过程中任务被打断引起的变化不再覆盖它（重启时这些任务还要恢复）。
 * @param {{ write: () => void, delay?: number, ready?: () => boolean }} o
 */
function createQueueSaver({ write, delay = 300, ready = () => true } = {}) {
  let timer = null;
  let frozen = false;
  const run = () => {
    timer = null;
    try {
      write();
    } catch (_) {}
  };
  return {
    schedule() {
      if (frozen || !ready()) return;
      clearTimeout(timer);
      timer = setTimeout(run, delay);
    },
    /** 退出时调用：立即同步写一次，然后不再写 */
    flushAndFreeze() {
      if (frozen) return false;
      clearTimeout(timer);
      timer = null;
      const ok = ready();
      if (ok) run();
      frozen = true;
      return ok;
    },
    pending: () => !!timer,
    frozen: () => frozen,
  };
}

module.exports = { saveQueue, loadQueue, createQueueSaver, TYPES };
