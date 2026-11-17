import React, { useEffect, useState } from 'react';
import LineChart from './charts/LineChart.jsx';
import { IconPlay } from './Icons.jsx';
import { scoreColor } from '../lib/utils.js';
import * as player from '../lib/player.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

const fmt = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** 一句话的跟读历史：历次录音（可回放）、时间、总分和三项分数，以及小折线图（规划 2.1.5） */
export default function HistoryPanel({ docId, seg, onClose }) {
  const [list, setList] = useState(null);

  useEffect(() => {
    let alive = true;
    getPlatform()
      .historyGet(docId, seg.id)
      .then((l) => alive && setList(l || []))
      .catch(() => alive && setList([]));
    const onKey = (e) => e.key === 'Escape' && onClose && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      alive = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [docId, seg.id]);

  const recent = (list || []).slice().reverse();
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal history-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{tr('跟读历史')}</div>
        <div className="history-sentence">{seg.text}</div>
        {list == null ? (
          <div className="modal-hint">{tr('读取中…')}</div>
        ) : !list.length ? (
          <div className="modal-hint">{tr('这句还没有保存的跟读录音。')}</div>
        ) : (
          <>
            <LineChart
              className="history-chart"
              height={110}
              data={list.map((r) => ({ label: fmt(r.at), value: r.score }))}
              unit={tr(' 分')}
              ariaLabel={tr('这句历次跟读得分')}
            />
            <div className="history-list">
              {recent.map((r, i) => {
                const b = (r.result && r.result.breakdown) || {};
                return (
                  <div key={r.id} className="history-item">
                    <button
                      className="icon-btn"
                      title={tr('回放这次录音')}
                      disabled={!r.wavPath}
                      onClick={() => player.play({ src: getPlatform().mediaUrl(r.wavPath) })}
                    >
                      <IconPlay size={12} />
                    </button>
                    <span className="hi-time">{fmt(r.at)}</span>
                    {i === 0 ? <span className="hi-tag">{tr('最近')}</span> : null}
                    <span className="hi-score" style={{ color: scoreColor(r.score) }}>
                      {r.score}
                    </span>
                    <span className="hi-break">
                      {tr('准确 {a} · 流利 {b} · 音量 {c}', {
                        a: b.accuracy ?? '—',
                        b: b.fluency ?? '—',
                        c: b.volume ?? '—',
                      })}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
        <div className="modal-foot">
          <span className="modal-tip">{tr('每句保留最近几条录音可以在「设置」里改')}</span>
          <button className="btn" onClick={onClose}>
            {tr('关闭')}
          </button>
        </div>
      </div>
    </div>
  );
}
