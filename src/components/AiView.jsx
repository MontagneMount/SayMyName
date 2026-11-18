import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.js';
import CorrectionView from './ai/CorrectionView.jsx';
import ChatPanel from './ai/ChatPanel.jsx';
import MockExamView from './ai/MockExamView.jsx';
import { parseAiError } from '../lib/ai.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';
import PracticeRecords from './PracticeRecords.jsx';

const SAMPLE =
  'Yesterday I go to the park with my friend and we very enjoy it. He said me that the weather is good for play football.';
let seq = 0;

/** AI 练习页（规划 2.2.x）：对话陪练（2.2.1）、语法与表达纠错（2.2.3）、雅思口语模考（2.2.2） */
export default function AiView() {
  const notify = useStore((s) => s.notify);
  const setView = useStore((s) => s.setView);
  const [text, setText] = useState('');
  const [mode, setMode] = useState('written');
  const [state, setState] = useState('idle'); // idle | loading | done | error | nollm
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(null);
  const reqRef = useRef(null);
  const [tab, setTab] = useState('chat'); // chat | correct | exam
  const [recordsOpen, setRecordsOpen] = useState(false); // Q90 练习记录

  useEffect(() => () => reqRef.current && getPlatform().aiCancel(reqRef.current), []);
  // 每次切换面板都重新检查一次（用户可能刚在设置里加了模型）
  useEffect(() => {
    getPlatform()
      .aiReady(tab === 'chat' ? 'chat' : 'explain')
      .then(setReady, () => setReady({ ready: false }));
  }, [tab]);
  const llmOk = () => {
    setReady({ ready: true });
    setState((st) => (st === 'nollm' ? 'idle' : st));
  };

  async function run(refresh = false) {
    if (!text.trim()) {
      notify(tr('先输入一段英文'), 'error');
      return;
    }
    const reqId = `co-${Date.now()}-${++seq}`;
    reqRef.current = reqId;
    setState('loading');
    setError('');
    try {
      const r = await getPlatform().aiCorrect({ reqId, text, mode, refresh });
      if (reqRef.current !== reqId) return;
      setResult(r);
      setState('done');
      setReady({ ready: true });
    } catch (e) {
      if (reqRef.current !== reqId) return;
      const err = parseAiError(e);
      if (err.code === 'ABORTED') {
        setState(result ? 'done' : 'idle');
        return;
      }
      setError(err.message);
      setState(['NO_PROVIDER', 'NO_KEY', 'NO_MODEL'].includes(err.code) ? 'nollm' : 'error');
    } finally {
      if (reqRef.current === reqId) reqRef.current = null;
    }
  }

  async function addPhrase(phrase, sentence) {
    try {
      await getPlatform().vocabAdd({ word: phrase, reason: 'manual', sentence, senZh: '' });
      notify(tr('「{a}」已加入生词本', { a: phrase.length > 30 ? phrase.slice(0, 30) + '…' : phrase }), 'success');
    } catch (_) {
      notify(tr('加入生词本失败'), 'error');
    }
  }

  async function copy(s) {
    try {
      await navigator.clipboard.writeText(s);
      notify(tr('已复制'), 'success');
    } catch (_) {
      notify(tr('复制失败'), 'error');
    }
  }

  const noLlm = state === 'nollm' || (ready && !ready.ready);

  return (
    <div className="stats-wrap ai-wrap">
      <div className="stats-head">
        <h2>{tr('AI 练习')}</h2>
        <div className="mode-switch ai-tabs" role="tablist" aria-label={tr('AI 练习')}>
          {[
            ['chat', tr('对话陪练')],
            ['correct', tr('语法纠错')],
            ['exam', tr('雅思模考')],
          ].map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              className={`mode-btn ${tab === k ? 'on' : ''}`}
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
        </div>
        <button className="btn sm pr-open" onClick={() => setRecordsOpen(true)}>
          {tr('练习记录')}
        </button>
      </div>
      {recordsOpen ? <PracticeRecords onClose={() => setRecordsOpen(false)} /> : null}

      {noLlm && (
        <div className="ai-banner">
          <span>
            {error || tr('还没有可用的 AI 模型。到「设置 → AI 模型」添加一个服务，并在「讲解和纠错」里选中它。')}
          </span>
          <button className="btn primary sm" onClick={() => setView('settings')}>
            {tr('去设置')}
          </button>
        </div>
      )}

      {/* 两个面板都保持挂载，切换不丢对话 */}
      <div className={tab === 'chat' ? '' : 'view-hidden'}>
        <ChatPanel onNoLlm={(msg) => setError(msg) || setState('nollm')} onLlmOk={llmOk} />
      </div>

      <div className={tab === 'exam' ? '' : 'view-hidden'}>
        <MockExamView onNoLlm={(msg) => setError(msg) || setState('nollm')} onLlmOk={llmOk} />
      </div>

      <div className={tab === 'correct' ? '' : 'view-hidden'}>
        <div className="ai-card corr-card">
          <div className="corr-input-head">
            <div className="corr-title">{tr('语法与表达纠错')}</div>
            <div className="mode-switch corr-modes" role="radiogroup" aria-label={tr('文字类型')}>
              {[
                ['written', tr('书面')],
                ['spoken', tr('口语转写')],
              ].map(([k, label]) => (
                <button
                  key={k}
                  role="radio"
                  aria-checked={mode === k}
                  className={`mode-btn ${mode === k ? 'on' : ''}`}
                  onClick={() => setMode(k)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <textarea
            className="corr-input"
            rows={5}
            value={text}
            placeholder={tr(
              tr('输入或粘贴一段英文（最多 2000 字符）。口语转写模式会先去掉 um / uh 等填充词，并保留口语风格。'),
            )}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) run(false);
            }}
          />
          <div className="corr-actions">
            <span className="corr-hint">{tr('{a} / 2000 · Ctrl+Enter 提交', { a: text.length })}</span>
            {!text && (
              <button className="btn" onClick={() => setText(SAMPLE)}>
                {tr('填入示例')}
              </button>
            )}
            {state === 'loading' ? (
              <button
                className="btn"
                onClick={() => {
                  getPlatform().aiCancel(reqRef.current);
                }}
              >
                {tr('停止')}
              </button>
            ) : (
              <>
                {result && (
                  <button className="btn" onClick={() => run(true)}>
                    {tr('重新生成')}
                  </button>
                )}
                <button
                  className="btn primary"
                  disabled={!text.trim() || text.length > 2000}
                  onClick={() => run(false)}
                >
                  {tr('开始纠错')}
                </button>
              </>
            )}
          </div>
          {state === 'loading' && <div className="corr-loading">{tr('正在分析…')}</div>}
          {state === 'error' && <div className="corr-error">{tr('纠错失败：{a}', { a: error })}</div>}
        </div>

        {result && state !== 'loading' && (
          <div className="ai-card corr-result-card">
            <CorrectionView result={result} onAdd={addPhrase} onCopy={copy} />
            <div className="corr-foot">
              {result.cached ? tr('来自缓存') : tr('刚刚生成')}
              {result.model ? ` · ${result.model}` : ''}
              {tr(' · AI 生成，仅供参考')}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
