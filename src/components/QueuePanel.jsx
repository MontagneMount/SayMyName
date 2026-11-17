import React, { useEffect, useState } from 'react';
import { useStore } from '../store.js';
import { t as tr } from '../i18n/index.js';
import { queueTitle } from '../lib/queueView.js';
import { getPlatform } from '../platform/index.js';

const api = getPlatform();
const KIND = { asr: '识别', net: '联网', cpu: '处理', translate: '翻译', tts: '配音' };
const STATE = {
  queued: '排队中',
  running: '进行中',
  paused: '已暂停',
  done: '完成',
  failed: '失败',
  canceled: '已取消',
};
const fmtEta = (s) =>
  s == null ? '' : s >= 60 ? tr('约 {a} 分钟', { a: Math.round(s / 60) }) : tr('约 {a} 秒', { a: Math.max(1, s) });

/** 2.5.4 处理队列面板（侧栏）：有排队 / 失败 / 进行中的任务时显示；排队的可以取消，失败的可以重试 */
export default function QueuePanel() {
  const notify = useStore((s) => s.notify);
  const [jobs, setJobs] = useState([]);
  useEffect(() => {
    api
      .queueList()
      .then((r) => setJobs(r.jobs || []))
      .catch(() => {});
    return api.onProgress((d) => d && d.type === 'queue' && setJobs(d.jobs || []));
  }, []);
  const shown = jobs.filter((j) => j.state !== 'done');
  if (!shown.length) return null;
  const waiting = jobs.filter((j) => j.state === 'queued').length;
  async function retry(j) {
    try {
      const doc = await api.queueRetry(j.id);
      if (doc && doc.id) {
        const st = useStore.getState();
        useStore.setState({ docs: [doc, ...st.docs.filter((d) => d.id !== doc.id)] });
        st.enrichDoc(doc.id).catch(() => {});
        notify(tr('「{a}」重试成功', { a: doc.title }), 'success');
      }
    } catch (e) {
      notify(e.message || tr('重试失败'), 'error');
    }
  }
  return (
    <div className="queue-panel">
      <div className="queue-head">
        <span>处理队列{waiting ? tr('（{a} 个排队）', { a: waiting }) : ''}</span>
        {jobs.some((j) => ['failed', 'canceled'].includes(j.state)) && (
          <button className="queue-clear" onClick={() => api.queueClear()}>
            {tr('清除已结束')}
          </button>
        )}
      </div>
      {shown.map((j) => (
        <div key={j.id} className={`queue-item ${j.state}`}>
          <div className="queue-row">
            <span className="queue-kind">{tr(KIND[j.kind] || j.kind)}</span>
            <span className="queue-title" title={queueTitle(j.title)}>
              {queueTitle(j.title)}
            </span>
            <span className="queue-state">{tr(STATE[j.state])}</span>
          </div>
          {['running', 'paused'].includes(j.state) && (
            <div className="queue-progress">
              <div className="queue-bar">
                <i style={{ width: `${Math.round(j.percent || 0)}%` }} />
              </div>
              <span className="queue-msg">
                {tr(j.message || '')} {fmtEta(j.eta)}
              </span>
            </div>
          )}
          {j.state === 'failed' && <div className="queue-error">{j.error}</div>}
          <div className="queue-actions">
            {['queued', 'running'].includes(j.state) && (
              <button
                className="queue-pause"
                title={tr('当前步骤做完后停下，之后可以继续')}
                onClick={() => api.queuePause(j.id)}
              >
                {tr('暂停')}
              </button>
            )}
            {j.state === 'paused' && (
              <button className="queue-resume" onClick={() => api.queueResume(j.id)}>
                {tr('继续')}
              </button>
            )}
            {['queued', 'running', 'paused'].includes(j.state) && (
              <button className="queue-cancel" onClick={() => api.queueCancel(j.id)}>
                {tr('取消')}
              </button>
            )}
            {['failed', 'canceled'].includes(j.state) && (
              <button className="queue-retry" onClick={() => retry(j)}>
                {tr('重试')}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
