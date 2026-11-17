import React, { useEffect, useRef, useState } from 'react';
import Markdown from './Markdown.jsx';
import { IconClose } from './Icons.jsx';
import { useStore } from '../store.js';
import { parseAiError } from '../lib/ai.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

let seq = 0;

/** AI 讲解侧边栏（规划 2.2.4）：流式显示句子结构、词汇、语法、文化背景和仿写例句；同一句第二次打开读缓存 */
export default function ExplainDrawer({ seg, prev, next, title, onClose }) {
  const [text, setText] = useState('');
  const [state, setState] = useState('loading'); // loading | streaming | done | error | nollm
  const [info, setInfo] = useState({ cached: false, model: '', provider: '' });
  const [error, setError] = useState('');
  const reqRef = useRef(null);
  const setView = useStore((s) => s.setView);
  const notify = useStore((s) => s.notify);

  async function run(refresh = false) {
    if (reqRef.current) getPlatform().aiCancel(reqRef.current);
    const reqId = `ex-${Date.now()}-${++seq}`;
    reqRef.current = reqId;
    setText('');
    setError('');
    setState('loading');
    try {
      const ready = await getPlatform().aiReady('explain');
      if (reqRef.current !== reqId) return;
      setInfo((i) => ({ ...i, provider: ready.provider }));
      if (!ready.ready) {
        setState('nollm');
        return;
      }
      const r = await getPlatform().aiExplain({ reqId, text: seg.text, prev, next, title, refresh });
      if (reqRef.current !== reqId) return;
      setText(r.text);
      setInfo({ cached: r.cached, model: r.model, provider: ready.provider });
      setState('done');
    } catch (e) {
      if (reqRef.current !== reqId) return;
      const err = parseAiError(e);
      if (err.code === 'ABORTED') return;
      if (err.code === 'NO_PROVIDER' || err.code === 'NO_KEY' || err.code === 'NO_MODEL') setState('nollm');
      else setState('error');
      setError(err.message);
    }
  }

  useEffect(() => {
    const off = getPlatform().onAiDelta(({ reqId, delta }) => {
      if (reqId !== reqRef.current) return;
      setText((t) => t + delta);
      setState((s) => (s === 'loading' ? 'streaming' : s));
    });
    run(false);
    const onKey = (e) => e.key === 'Escape' && onClose && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      off();
      window.removeEventListener('keydown', onKey);
      if (reqRef.current) getPlatform().aiCancel(reqRef.current);
      reqRef.current = null;
    };
  }, [seg.id, seg.text]);

  const busy = state === 'loading' || state === 'streaming';

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      notify(tr('讲解已复制'), 'success');
    } catch (_) {
      notify(tr('复制失败'), 'error');
    }
  }

  return (
    <>
      <div className="drawer-mask" onClick={onClose} />
      <aside className="explain-drawer" role="dialog" aria-label={tr('AI 讲解')} data-state={state}>
        <div className="explain-head">
          <div className="explain-title">{tr('AI 讲解')}</div>
          <button className="iconb" title={tr('关闭')} onClick={onClose}>
            <IconClose size={16} />
          </button>
        </div>
        <div className="explain-sentence">{seg.text}</div>
        {seg.zh && <div className="explain-zh">{seg.zh}</div>}
        <div className="explain-body">
          {state === 'nollm' && (
            <div className="explain-empty">
              <div className="explain-empty-title">{tr('还没有可用的 AI 模型')}</div>
              <div className="explain-empty-hint">
                {error ||
                  tr(
                    '到「设置 → AI 模型」添加一个服务（推荐免费的本机 Ollama，或者 DeepSeek 等），并在「讲解和纠错」里选中它。',
                  )}
              </div>
              <button
                className="btn primary"
                onClick={() => {
                  onClose && onClose();
                  setView('settings');
                }}
              >
                {tr('去设置')}
              </button>
            </div>
          )}
          {state === 'error' && (
            <div className="explain-error">
              <div>{tr('讲解失败：{a}', { a: error })}</div>
              <button className="btn" onClick={() => run(true)}>
                {tr('重试')}
              </button>
            </div>
          )}
          {state === 'loading' && <div className="explain-loading">{tr('正在思考…')}</div>}
          {text && <Markdown text={text} className="explain-md" />}
          {state === 'streaming' && <span className="explain-caret" aria-hidden="true" />}
        </div>
        <div className="explain-foot">
          <span className="explain-meta">
            {state === 'done' && (info.cached ? tr('来自缓存') : tr('刚刚生成'))}
            {state === 'done' && info.provider ? ` · ${info.provider}` : ''}
            {state === 'done' && info.model ? ` · ${info.model}` : ''}
            {state === 'done' && tr(' · AI 生成，仅供参考')}
          </span>
          <span className="explain-actions">
            {busy && (
              <button
                className="btn"
                onClick={() => {
                  getPlatform().aiCancel(reqRef.current);
                  reqRef.current = null;
                  setState(text ? 'done' : 'error');
                  if (!text) setError(tr('已取消'));
                }}
              >
                {tr('停止')}
              </button>
            )}
            {state === 'done' && (
              <>
                <button className="btn" onClick={copy}>
                  {tr('复制')}
                </button>
                <button className="btn" onClick={() => run(true)}>
                  {tr('重新生成')}
                </button>
              </>
            )}
          </span>
        </div>
      </aside>
    </>
  );
}
