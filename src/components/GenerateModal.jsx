/** 1.1.5 AI 生成素材：选主题、等级、长度、体裁 → 生成草稿 → 预览（等级复核）→ 导入（之后和粘贴文本一样断句、翻译、配音） */
import React, { useRef, useState } from 'react';
import { useStore } from '../store.js';
import { parseAiError } from '../lib/ai.js';

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const GENRES = [
  { key: 'narrative', label: '叙事' },
  { key: 'dialogue', label: '对话（可角色扮演）' },
  { key: 'speech', label: '演讲' },
];
const LENGTHS = [80, 150, 220, 300];
let seq = 0;

export default function GenerateModal({ onClose }) {
  const importText = useStore((s) => s.importText);
  const setView = useStore((s) => s.setView);
  const [p, setP] = useState({ topic: '', level: 'B1', words: 150, genre: 'narrative' });
  const [state, setState] = useState('idle'); // idle | loading | done | error | nollm
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const reqRef = useRef(null);

  async function run() {
    const reqId = `gen-${Date.now()}-${++seq}`;
    reqRef.current = reqId;
    setState('loading');
    setError('');
    try {
      const r = await window.api.aiGenerateDoc({ reqId, ...p });
      if (reqRef.current !== reqId) return;
      setDraft(r);
      setState('done');
    } catch (e) {
      if (reqRef.current !== reqId) return;
      const err = parseAiError(e);
      if (err.code === 'ABORTED') return setState(draft ? 'done' : 'idle');
      setError(err.message);
      setState(['NO_PROVIDER', 'NO_KEY', 'NO_MODEL'].includes(err.code) ? 'nollm' : 'error');
    } finally {
      if (reqRef.current === reqId) reqRef.current = null;
    }
  }

  function cancel() {
    if (reqRef.current) window.api.aiCancel(reqRef.current).catch(() => {});
    reqRef.current = null;
    setState(draft ? 'done' : 'idle');
  }

  async function doImport() {
    if (!draft || importing) return;
    setImporting(true);
    const ok = await importText(draft.text, draft.title);
    setImporting(false);
    if (ok) onClose();
  }

  const chk = draft && draft.check;
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal gen-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">AI 生成素材</div>
        <div className="modal-hint">按主题、等级和长度生成一篇原创短文，确认后像普通素材一样自动断句、翻译、配音。用的是设置 → AI 里「生成素材」对应的服务。</div>
        <div className="gen-form">
          <label>
            <span>主题</span>
            <input className="gen-topic" placeholder="比如：周末去菜市场、第一次面试、睡眠和记忆" value={p.topic} maxLength={80} onChange={(e) => setP({ ...p, topic: e.target.value })} />
          </label>
          <label>
            <span>等级</span>
            <select className="mini-select gen-level" value={p.level} onChange={(e) => setP({ ...p, level: e.target.value })}>
              {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <label>
            <span>长度</span>
            <select className="mini-select gen-words" value={p.words} onChange={(e) => setP({ ...p, words: Number(e.target.value) })}>
              {LENGTHS.map((n) => <option key={n} value={n}>约 {n} 词</option>)}
            </select>
          </label>
          <label>
            <span>体裁</span>
            <select className="mini-select gen-genre" value={p.genre} onChange={(e) => setP({ ...p, genre: e.target.value })}>
              {GENRES.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
            </select>
          </label>
        </div>

        {state === 'nollm' && (
          <div className="gen-msg error">
            还没有可用的 AI 服务：{error}
            <button className="btn" onClick={() => { onClose(); setView('settings'); }}>去设置</button>
          </div>
        )}
        {state === 'error' && <div className="gen-msg error">{error}</div>}
        {state === 'loading' && <div className="gen-msg">正在生成，一般 10–30 秒…</div>}

        {draft && state !== 'loading' && (
          <div className="gen-preview">
            <div className="gen-preview-head">
              <b className="gen-title">{draft.title}</b>
              <span className="gen-meta">{draft.words} 词 · 目标 {draft.params.level} · 复核 <span className={`gen-level-tag ${chk.ok ? 'ok' : 'warn'}`}>{chk.level}</span></span>
            </div>
            {!chk.ok && (
              <div className="gen-msg warn gen-warn">
                自动定级是 {chk.level}，和目标 {draft.params.level} 差了 {Math.abs(chk.diff)} 级{chk.diff > 0 ? '（偏难）' : '（偏简单）'}，建议重新生成；也可以直接导入。
              </div>
            )}
            <div className="gen-text">
              {draft.paragraphs.map((t, i) => <p key={i}>{t}</p>)}
            </div>
            {draft.keywords.length ? <div className="gen-keywords">重点词：{draft.keywords.join('，')}</div> : null}
          </div>
        )}

        <div className="modal-foot">
          <span className="modal-tip">{draft && draft.model ? `模型：${draft.model}` : ''}</span>
          <button className="btn" onClick={state === 'loading' ? cancel : onClose}>{state === 'loading' ? '停止' : '关闭'}</button>
          <button className="btn gen-run" disabled={state === 'loading'} onClick={run}>{draft ? '重新生成' : '生成'}</button>
          {draft && (
            <button className="btn primary gen-import" disabled={importing || state === 'loading'} onClick={doImport}>
              {importing ? '导入中…' : '导入'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
