import React, { useEffect, useReducer, useRef, useState } from 'react';
import { useStore } from '../../store.js';
import { parseAiError } from '../../lib/ai.js';
import { Recorder } from '../../lib/recorder.js';
import { IconMic, IconStop } from '../Icons.jsx';
import { examReducer, initialState, LIMITS, HARD, PART_LABEL, answersForScoring, fmtTime } from '../../lib/examFlow.js';
import { t as tr } from '../../i18n/index.js';
import { getPlatform } from '../../platform/index.js';

const BAND_ROWS = [
  ['fc', '流利与连贯', 'Fluency & Coherence'],
  ['lr', '词汇丰富度', 'Lexical Resource'],
  ['gra', '语法多样性与准确性', 'Grammatical Range & Accuracy'],
  ['p', '发音', 'Pronunciation'],
];

/** 雅思口语模考（规划 2.2.2）：三部分计时答题 → AI 按转写评 FC / LR / GRA，发音用本地指标估 */
export default function MockExamView({ onNoLlm, onLlmOk }) {
  const notify = useStore((s) => s.notify);
  const [s, dispatch] = useReducer(examReducer, initialState);
  const [rec, setRec] = useState('idle'); // idle | recording | recognizing
  const recRef = useRef(null);
  const reqRef = useRef(null);
  const recStart = useRef(0);

  // 每秒计时（评分 / 结束后自动停）
  useEffect(() => {
    if (s.status !== 'running') return undefined;
    const t = setInterval(() => dispatch({ type: 'tick' }), 1000);
    return () => clearInterval(t);
  }, [s.status]);

  // 进入评分状态就发请求
  useEffect(() => {
    if (s.status !== 'scoring') return;
    const reqId = `ex-${Date.now()}`;
    reqRef.current = reqId;
    getPlatform()
      .examScore({ reqId, exam: s.exam, answers: answersForScoring(s) })
      .then((result) => {
        if (reqRef.current !== reqId) return;
        dispatch({ type: 'scored', result });
        if (onLlmOk) onLlmOk();
      })
      .catch((e) => {
        if (reqRef.current !== reqId) return;
        const err = parseAiError(e);
        if (['NO_PROVIDER', 'NO_KEY', 'NO_MODEL'].includes(err.code) && onNoLlm) onNoLlm(err.message);
        dispatch({ type: 'failed', error: err.message });
      });
  }, [s.status]);

  useEffect(
    () => () => {
      if (reqRef.current) getPlatform().aiCancel(reqRef.current);
      if (recRef.current) recRef.current.cancel();
    },
    [],
  );

  async function start() {
    try {
      const exam = await getPlatform().examNew();
      dispatch({ type: 'start', exam });
    } catch (e) {
      notify(parseAiError(e).message, 'error');
    }
  }

  async function toggleRec() {
    if (rec === 'recognizing') return;
    if (rec === 'recording') {
      const r = recRef.current;
      recRef.current = null;
      const out = r ? await r.stop() : null;
      if (!out || out.duration < 0.5) {
        setRec('idle');
        notify(tr('录音太短了'), 'error');
        return;
      }
      setRec('recognizing');
      try {
        const res = await getPlatform().chatListen({
          reqId: `exl-${Date.now()}`,
          bytes: new Uint8Array(out.buffer),
          mime: out.mime,
        });
        if (res.text) dispatch({ type: 'answer', text: res.text, append: true });
        else notify(tr('没听清，可以再录一次或直接打字'), 'error');
      } catch (e) {
        notify(tr('识别失败：') + parseAiError(e).message, 'error');
      }
      setRec('idle');
      return;
    }
    const r = new Recorder();
    recRef.current = r;
    try {
      await r.start();
      recStart.current = Date.now();
      setRec('recording');
    } catch (e) {
      recRef.current = null;
      notify(tr('无法使用麦克风：') + ((e && e.message) || e), 'error');
    }
  }

  async function stopRecIfAny() {
    if (rec === 'recording') await toggleRec();
  }

  if (s.status === 'idle') {
    return (
      <div className="ai-card exam-card exam-intro">
        <div className="corr-title">{tr('雅思口语模考')}</div>
        <p className="exam-desc">
          {tr(
            tr(
              '按真实考试的三部分进行：Part 1 日常问答 4 题 → Part 2 话题卡（准备 1 分钟、陈述最长 2 分钟）→ Part 3 深入讨论',
            ),
          )}
          {tr('3 题。 每题可以录音（本地识别成文字）或直接打字，答完点「下一题」。结束后 AI')}
          {tr('按转写给出流利与连贯、词汇、语法三项分数，发音按语速和停顿词粗估。')}
        </p>
        <div className="exam-disclaimer">
          {tr('仅供练习参考，不代表官方评分。当前是占位题库（原创练习题，非真题）。')}
        </div>
        <button className="btn primary exam-start" onClick={start}>
          {tr('开始模考')}
        </button>
      </div>
    );
  }

  if (s.status === 'running') {
    const cur = s.steps[s.step];
    const limit = LIMITS[cur.part];
    const left = limit - s.elapsed;
    const over = !HARD[cur.part] && s.elapsed > limit;
    const ans = (s.answers[s.step] && s.answers[s.step].text) || '';
    const qNo = s.steps.slice(0, s.step + 1).filter((x) => x.part === cur.part).length;
    return (
      <div className="ai-card exam-card exam-run" data-part={cur.part}>
        <div className="exam-top">
          <span className="exam-part">{PART_LABEL[cur.part]}</span>
          {cur.part === 'p1' || cur.part === 'p3' ? (
            <span className="exam-qno">{tr('第 {a} 题', { a: qNo })}</span>
          ) : null}
          <span className="exam-progress">
            {s.step + 1} / {s.steps.length}
          </span>
          <span
            className={`exam-timer ${over ? 'over' : ''}`}
            title={HARD[cur.part] ? tr('到时间自动进入下一步') : tr('建议用时')}
          >
            {HARD[cur.part]
              ? tr('剩余 {a}', { a: fmtTime(Math.max(0, left)) })
              : `${fmtTime(s.elapsed)} / ${fmtTime(limit)}`}
          </span>
        </div>
        {cur.part === 'p1' && <div className="exam-topic">{tr('话题：{a}', { a: s.exam.part1.topic })}</div>}
        <div className="exam-question">{cur.question}</div>
        {(cur.part === 'p2prep' || cur.part === 'p2talk') && (
          <ul className="exam-points">
            <li className="exam-points-head">You should say:</li>
            {s.exam.part2.points.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        )}
        {cur.part === 'p2prep' ? (
          <>
            <textarea
              className="exam-notes"
              placeholder={tr('准备时间可以记几个关键词（不评分）')}
              value={s.notes}
              onChange={(e) => dispatch({ type: 'notes', text: e.target.value })}
            />
            <div className="exam-actions">
              <button className="btn primary exam-next" onClick={() => dispatch({ type: 'next' })}>
                {tr('开始陈述')}
              </button>
            </div>
          </>
        ) : (
          <>
            {cur.part === 'p2talk' && s.notes ? (
              <div className="exam-mynotes">{tr('我的笔记：{a}', { a: s.notes })}</div>
            ) : null}
            <textarea
              className="exam-answer"
              placeholder={tr('点「录音」用英文回答，识别结果会出现在这里；也可以直接打字修改')}
              value={ans}
              onChange={(e) => dispatch({ type: 'answer', text: e.target.value })}
            />
            <div className="exam-actions">
              <button
                className={`btn exam-rec ${rec === 'recording' ? 'on' : ''}`}
                onClick={toggleRec}
                disabled={rec === 'recognizing'}
              >
                {rec === 'recording' ? <IconStop size={13} /> : <IconMic size={13} />}
                {rec === 'recording' ? tr('停止录音') : rec === 'recognizing' ? tr('识别中…') : tr('录音')}
              </button>
              <button
                className="btn primary exam-next"
                disabled={rec !== 'idle'}
                onClick={async () => {
                  await stopRecIfAny();
                  dispatch({ type: 'next' });
                }}
              >
                {s.step === s.steps.length - 1 ? tr('交卷评分') : tr('下一题')}
              </button>
              <button
                className="btn exam-finish"
                disabled={rec !== 'idle'}
                onClick={() => dispatch({ type: 'finish' })}
              >
                {tr('提前交卷')}
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  if (s.status === 'scoring' || s.status === 'failed') {
    return (
      <div className="ai-card exam-card exam-scoring">
        {s.status === 'scoring' ? (
          <div className="exam-wait">{tr('AI 考官正在评分…')}</div>
        ) : (
          <>
            <div className="exam-error">{tr('评分失败：{a}', { a: s.error })}</div>
            <div className="exam-actions">
              <button className="btn primary" onClick={() => dispatch({ type: 'retry' })}>
                {tr('重试')}
              </button>
              <button className="btn" onClick={() => dispatch({ type: 'reset' })}>
                {tr('放弃')}
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  const r = s.result;
  return (
    <div className="ai-card exam-card exam-report">
      <div className="exam-report-head">
        {/* 审查 2026-11-17：发音没有可靠证据时不给看似完整的总分，只给已评项目的平均并写明 */}
        <div className="exam-overall">
          <span className="exam-overall-num">
            {r.overall != null ? r.overall.toFixed(1) : r.assessedAvg != null ? r.assessedAvg.toFixed(1) : '—'}
          </span>
          <span className="exam-overall-label">
            {r.overall != null ? tr('总分（估）') : tr('已评 {n} 项平均（不是雅思总分）', { n: r.assessed || 0 })}
          </span>
        </div>
        <div className="exam-bands">
          {BAND_ROWS.map(([k, zh, en]) => (
            <div key={k} className="exam-band-row" title={en}>
              <span className="exam-band-name">{zh}</span>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${((r.bands[k] || 0) / 9) * 100}%` }} />
              </div>
              <span className={`exam-band-val ${r.bands[k] == null ? 'exam-band-na' : ''}`}>
                {r.bands[k] != null
                  ? r.bands[k].toFixed(1)
                  : k === 'p'
                    ? tr('发音未评估')
                    : (r.missing || []).includes(k)
                      ? tr('模型没给出')
                      : '—'}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="exam-disclaimer">
        {tr(
          '仅供练习参考，不代表官方评分。三项分数由 AI 根据识别出的文字给出（{a}）。AI 听不到声音，发音未评估，所以没有雅思总分。',
          { a: r.model || tr('模型') },
        )}
        {r.stats && r.stats.wpm
          ? tr('练习反馈：语速约 {a} 词/分钟，停顿词占 {b}%。', {
              a: r.stats.wpm,
              b: Math.round((r.stats.fillerRate || 0) * 100),
            })
          : ''}
        {r.missing && r.missing.length
          ? tr('有 {n} 项模型没给出分数，可以点「重新评分」再试。', { n: r.missing.length })
          : ''}
      </div>
      {['fc', 'lr', 'gra'].map((k) =>
        r.comments[k] ? (
          <div key={k} className="exam-comment">
            <b>{BAND_ROWS.find((x) => x[0] === k)[1]}：</b>
            {r.comments[k]}
          </div>
        ) : null,
      )}
      {r.strengths.length > 0 && (
        <div className="exam-list">
          <div className="exam-list-title">{tr('做得好的')}</div>
          <ul>
            {r.strengths.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      {r.improve.length > 0 && (
        <div className="exam-list">
          <div className="exam-list-title">{tr('改进建议')}</div>
          <ul>
            {r.improve.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      {r.betterAnswer && (
        <div className="exam-better">
          <div className="exam-list-title">{tr('参考答案 · {a}', { a: r.betterAnswer.question })}</div>
          <div className="exam-better-text">{r.betterAnswer.answer}</div>
        </div>
      )}
      <details className="exam-transcript">
        <summary>{tr('我的回答（{a} 题）', { a: answersForScoring(s).length })}</summary>
        {answersForScoring(s).map((a, i) => (
          <div key={i} className="exam-tr-item">
            <div className="exam-tr-q">
              {a.part} · {a.question}
            </div>
            <div className="exam-tr-a">{a.text || tr('（没有回答）')}</div>
          </div>
        ))}
      </details>
      <div className="exam-actions">
        {r.missing && r.missing.length ? (
          <button className="btn exam-rescore" onClick={() => dispatch({ type: 'rescore' })}>
            {tr('重新评分')}
          </button>
        ) : null}
        <button className="btn primary" onClick={() => dispatch({ type: 'reset' })}>
          {tr('再考一次')}
        </button>
      </div>
    </div>
  );
}
