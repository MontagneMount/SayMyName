import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.js';
import { parseAiError } from '../lib/ai.js';
import { Recorder } from '../lib/recorder.js';
import * as player from '../lib/player.js';
import { IconMic, IconPlay, IconStop } from './Icons.jsx';
import { fmtTime } from '../lib/examFlow.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';
import { retellSummary, safeName } from '../lib/practiceSummary.js';

const MAX_SEC = 180;

/** 自由复述（规划 2.1.6）：选 3–8 句 → 听原文 → 隐藏原文复述（最长 3 分钟）→ 覆盖率 + AI 评价 */
export default function RetellPanel({ doc, startIdx = 0, onClose }) {
  const notify = useStore((s) => s.notify);
  const segs = doc.segments;
  const [start, setStart] = useState(Math.max(0, Math.min(startIdx, segs.length - 1)));
  const [count, setCount] = useState(Math.min(5, segs.length));
  const [phase, setPhase] = useState('pick'); // pick | recording | scoring | done
  const [secs, setSecs] = useState(0);
  const [result, setResult] = useState(null);
  const recRef = useRef(null);
  const reqRef = useRef(null);
  const timer = useRef(null);
  const chosen = segs.slice(start, start + count);
  const source = chosen.map((s) => s.text).join(' ');

  useEffect(
    () => () => {
      clearInterval(timer.current);
      if (recRef.current) recRef.current.cancel();
      if (reqRef.current) getPlatform().aiCancel(reqRef.current);
      player.stop();
    },
    [],
  );

  async function listen() {
    try {
      const a = await getPlatform().ttsOne({ text: source });
      player.play({ src: getPlatform().mediaUrl(a.file) });
    } catch (e) {
      notify(tr('配音失败：') + ((e && e.message) || e), 'error');
    }
  }

  async function startRec() {
    player.stop();
    const r = new Recorder();
    recRef.current = r;
    try {
      await r.start();
    } catch (e) {
      recRef.current = null;
      notify(tr('无法使用麦克风：') + ((e && e.message) || e), 'error');
      return;
    }
    setSecs(0);
    setResult(null);
    setPhase('recording');
    const t0 = Date.now();
    timer.current = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      setSecs(s);
      if (s >= MAX_SEC) stopRec();
    }, 250);
  }

  async function stopRec() {
    clearInterval(timer.current);
    const r = recRef.current;
    recRef.current = null;
    if (!r) return;
    const out = await r.stop();
    if (!out || out.duration < 1) {
      setPhase('pick');
      notify(tr('录音太短了'), 'error');
      return;
    }
    setPhase('scoring');
    const reqId = `rt-${Date.now()}`;
    reqRef.current = reqId;
    try {
      const res = await getPlatform().retellRun({
        reqId,
        docId: doc.id,
        source,
        bytes: new Uint8Array(out.buffer),
        mime: out.mime,
        seconds: out.duration,
      });
      if (reqRef.current !== reqId) return;
      setResult(res);
      setPhase('done');
    } catch (e) {
      setPhase('pick');
      notify(tr('复述评价失败：') + parseAiError(e).message, 'error');
    }
  }

  const hidden = phase === 'recording' || phase === 'scoring';
  return (
    <div className="modal-mask" onClick={phase === 'recording' ? undefined : onClose}>
      <div className="modal retell-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{tr('自由复述')}</div>
        {phase === 'pick' || phase === 'done' ? (
          <div className="retell-pick">
            {tr('从第')}
            <select value={start} onChange={(e) => setStart(Number(e.target.value))} aria-label={tr('起始句')}>
              {segs.map((s, i) => (
                <option key={s.id} value={i}>
                  {i + 1}
                </option>
              ))}
            </select>
            {tr('句开始，共')}
            <select value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label={tr('句数')}>
              {[3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            {tr('句')}
          </div>
        ) : null}
        <div className={`retell-source ${hidden ? 'hidden' : ''}`}>
          {hidden ? tr('原文已隐藏，用自己的话复述听到的内容') : source}
        </div>

        {phase !== 'done' && (
          <div className="exam-actions">
            <button className="btn" onClick={listen} disabled={hidden}>
              <IconPlay size={13} /> {tr('听原文')}
            </button>
            {phase === 'recording' ? (
              <button className="btn primary retell-rec on" onClick={stopRec}>
                <IconStop size={13} /> {tr('结束复述（{a} / {b}）', { a: fmtTime(secs), b: fmtTime(MAX_SEC) })}
              </button>
            ) : (
              <button className="btn primary retell-rec" onClick={startRec} disabled={phase === 'scoring'}>
                <IconMic size={13} /> {phase === 'scoring' ? tr('识别和评价中…') : tr('隐藏原文，开始复述')}
              </button>
            )}
          </div>
        )}

        {phase === 'done' && result && (
          <RetellResult
            r={result}
            onAgain={() => setPhase('pick')}
            onSaveSummary={async () => {
              try {
                const f = await getPlatform().saveText(
                  `${safeName(tr('复述练习'))}-${safeName(doc.title)}.md`,
                  retellSummary({ title: doc.title, source, result }),
                );
                if (f) notify(tr('已保存练习摘要'), 'success');
              } catch (e) {
                notify(tr('保存失败：') + ((e && e.message) || e), 'error');
              }
            }}
          />
        )}

        <div className="modal-foot">
          <span className="retell-note">{tr('评价仅供参考；没配 AI 模型时只看关键词覆盖率')}</span>
          <button className="btn" onClick={onClose} disabled={phase === 'recording'}>
            {tr('关闭')}
          </button>
        </div>
      </div>
    </div>
  );
}

function RetellResult({ r, onAgain, onSaveSummary }) {
  const { local, ai } = r;
  return (
    <div className="retell-result">
      {/* Q35：AI 评价和本地关键词覆盖率分开展示，不混成一个分数 */}
      <div className="retell-top retell-scores">
        {ai && ai.total != null ? (
          <div className="retell-score retell-score-ai">
            <span className="retell-total">{ai.total}</span>
            <span className="retell-total-label">{tr('AI 评价')}</span>
          </div>
        ) : null}
        <div className="retell-score retell-score-cov">
          <span className="retell-total">{local.rate}%</span>
          <span className="retell-total-label">{tr('关键词覆盖（本地计算）')}</span>
        </div>
        <span className="retell-cov">
          {tr('命中 {a} / {b} 个关键词', { a: local.hits.length, b: local.keywords.length })}
        </span>
      </div>
      <div className="retell-kw">
        {local.keywords.map((k) => (
          <span key={k} className={`retell-chip ${local.hits.includes(k) ? 'hit' : 'miss'}`}>
            {k}
          </span>
        ))}
      </div>
      {ai && (
        <>
          {ai.overall && <div className="exam-comment">{ai.overall}</div>}
          {ai.points.length > 0 && (
            <ul className="retell-points">
              {ai.points.map((p, i) => (
                <li key={i} className={p.hit ? 'hit' : 'miss'}>
                  <span className="retell-mark">{p.hit ? '✓' : '✗'}</span> {p.point}
                  {p.evidence ? <span className="retell-ev">「{p.evidence}」</span> : null}
                </li>
              ))}
            </ul>
          )}
          {ai.language.comments && (
            <div className="exam-comment">
              <b>语言{ai.language.score != null ? tr(' {a} 分', { a: ai.language.score }) : ''}：</b>
              {ai.language.comments}
            </div>
          )}
          {ai.better.length > 0 && (
            <div className="exam-list">
              <div className="exam-list-title">{tr('更地道的说法')}</div>
              <ul>
                {ai.better.map((b, i) => (
                  <li key={i} className="retell-better">
                    {b.yours ? <s>{b.yours}</s> : null} → <b>{b.better}</b>
                    {b.why ? <span className="retell-ev">（{b.why}）</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {!ai && r.aiError && <div className="phoneme-error">{tr('AI 评价没做成：{a}', { a: r.aiError })}</div>}
      <details className="exam-transcript">
        <summary>{tr('我的复述（{a} 词）', { a: local.words })}</summary>
        <div className="exam-tr-a">{r.transcript || tr('（没识别到）')}</div>
      </details>
      <div className="exam-actions">
        <button className="btn retell-save" onClick={onSaveSummary}>
          {tr('保存练习摘要')}
        </button>
        <button className="btn primary" onClick={onAgain}>
          {tr('再复述一次')}
        </button>
      </div>
    </div>
  );
}
