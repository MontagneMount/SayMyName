/** 1.1.5 AI 生成素材：选主题、等级、长度、体裁 → 生成草稿 → 预览（等级复核）→ 导入（之后和粘贴文本一样断句、翻译、配音） */
import React, { useRef, useState } from 'react';
import { useStore } from '../store.js';
import { parseAiError } from '../lib/ai.js';
import { addDraft, stepDraft } from '../lib/genDrafts.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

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
  const [drafts, setDrafts] = useState({ list: [], index: 0 }); // Q55：每次生成的草稿都留着，可以翻回上一版
  const draft = drafts.list[drafts.index] || null;
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const reqRef = useRef(null);

  async function run() {
    const reqId = `gen-${Date.now()}-${++seq}`;
    reqRef.current = reqId;
    setState('loading');
    setError('');
    try {
      const r = await getPlatform().aiGenerateDoc({ reqId, ...p });
      if (reqRef.current !== reqId) return;
      setDrafts((d) => addDraft(d.list, r));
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
    if (reqRef.current) getPlatform().aiCancel(reqRef.current).catch(() => {});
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
  const total = drafts.list.length;
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal gen-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{tr('AI 生成素材')}</div>
        <div className="modal-hint">{tr('按主题、等级和长度生成一篇原创短文，确认后像普通素材一样自动断句、翻译、配音。用的是设置 → AI 里「生成素材」对应的服务。')}</div>
        <div className="gen-form">
          <label>
            <span>{tr('话题')}</span>
            <input className="gen-topic" placeholder={tr('比如：周末去菜市场、第一次面试、睡眠和记忆')} value={p.topic} maxLength={80} onChange={(e) => setP({ ...p, topic: e.target.value })} />
          </label>
          <label>
            <span>{tr('等级')}</span>
            <select className="mini-select gen-level" value={p.level} onChange={(e) => setP({ ...p, level: e.target.value })}>
              {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <label>
            <span>{tr('长度')}</span>
            <select className="mini-select gen-words" value={p.words} onChange={(e) => setP({ ...p, words: Number(e.target.value) })}>
              {LENGTHS.map((n) => <option key={n} value={n}>{tr('约 {a} 词', { a: n })}</option>)}
            </select>
          </label>
          <label>
            <span>{tr('体裁')}</span>
            <select className="mini-select gen-genre" value={p.genre} onChange={(e) => setP({ ...p, genre: e.target.value })}>
              {GENRES.map((g) => <option key={g.key} value={g.key}>{tr(g.label)}</option>)}
            </select>
          </label>
        </div>

        {state === 'nollm' && (
          <div className="gen-msg error">
            {tr('还没有可用的 AI 服务：{a}', { a: error })}
            <button className="btn" onClick={() => { onClose(); setView('settings'); }}>{tr('去设置')}</button>
          </div>
        )}
        {state === 'error' && (
          <div className="gen-msg error">
            {error}
            {draft ? ` ${tr('（上一版草稿还在，可以继续用）')}` : ''}
          </div>
        )}
        {state === 'loading' && <div className="gen-msg">{tr('正在生成，一般 10–30 秒…')}</div>}

        {draft && (
          <div className={`gen-preview${state === 'loading' ? ' busy' : ''}`}>
            <div className="gen-preview-head">
              <b className="gen-title">{draft.title}</b>
              {total > 1 && (
                <span className="gen-versions">
                  <button className="btn sm gen-prev" disabled={drafts.index === 0} onClick={() => setDrafts((d) => ({ ...d, index: stepDraft(d.index, -1, d.list.length) }))} aria-label={tr('上一版')}>‹</button>
                  <span className="gen-ver">{tr('第 {a} / {b} 版', { a: drafts.index + 1, b: total })}</span>
                  <button className="btn sm gen-next" disabled={drafts.index === total - 1} onClick={() => setDrafts((d) => ({ ...d, index: stepDraft(d.index, 1, d.list.length) }))} aria-label={tr('下一版')}>›</button>
                </span>
              )}
              <span className="gen-meta">{tr('{a} 词 · 目标 {b} · 复核', { a: draft.words, b: draft.params.level })} <span className={`gen-level-tag ${chk.ok ? 'ok' : 'warn'}`}>{chk.level}</span></span>
            </div>
            {!chk.ok && (
              <div className="gen-msg warn gen-warn">
                {tr('自动定级是 {a}，和目标 {b} 差了 {c} 级', { a: chk.level, b: draft.params.level, c: Math.abs(chk.diff) })}
                {chk.diff > 0 ? tr('（偏难）') : tr('（偏简单）')}
                {tr('。不会自动重试：可以直接导入，也可以点下面的「重新生成」再来一版（上一版会留着）。')}
              </div>
            )}
            <div className="gen-text">
              {draft.paragraphs.map((t, i) => <p key={i}>{t}</p>)}
            </div>
            {draft.keywords.length ? <div className="gen-keywords">{tr('重点词：{a}', { a: draft.keywords.join('，') })}</div> : null}
          </div>
        )}

        <div className="modal-foot">
          <span className="modal-tip">{draft && draft.model ? tr('模型：{a}', { a: draft.model }) : ''}</span>
          <button className="btn" onClick={state === 'loading' ? cancel : onClose}>{state === 'loading' ? tr('停止') : tr('关闭')}</button>
          <button className="btn gen-run" disabled={state === 'loading'} onClick={run}>{draft ? tr('重新生成（再来一版）') : tr('生成')}</button>
          {draft && (
            <button className="btn primary gen-import" disabled={importing || state === 'loading'} onClick={doImport}>
              {importing ? tr('导入中…') : tr('导入')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
