import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store.js';
import { parseAiError } from '../../lib/ai.js';
import CorrectionView from './CorrectionView.jsx';

const LEVELS = ['A2', 'B1', 'B2', 'C1'];
let seq = 0;

/** 对话陪练（规划 2.2.1 第一版：文字对话）。选角色 → 打字对话（流式回复）→ 结束后保存为素材、给我的发言纠错 */
export default function ChatPanel({ onNoLlm, onLlmOk }) {
  const notify = useStore((s) => s.notify);
  const importText = useStore((s) => s.importText);
  const [roles, setRoles] = useState([]);
  const [role, setRole] = useState(null); // 选中的角色；null = 选角色界面
  const [scene, setScene] = useState('');
  const [level, setLevel] = useState('B1');
  const [history, setHistory] = useState([]); // [{ role, content }]
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(null); // 正在生成的回复
  const [error, setError] = useState('');
  const [report, setReport] = useState(null); // 纠错结果
  const [reporting, setReporting] = useState(false);
  const reqRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    window.api.chatRoles().then(setRoles, () => setRoles([]));
    const off = window.api.onAiDelta(({ reqId, delta }) => {
      if (reqId === reqRef.current) setStreaming((t) => (t == null ? delta : t + delta));
    });
    return () => {
      off();
      if (reqRef.current) window.api.aiCancel(reqRef.current);
    };
  }, []);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [history, streaming]);

  async function ask(hist, r = role) {
    const reqId = `ch-${Date.now()}-${++seq}`;
    reqRef.current = reqId;
    setStreaming('');
    setError('');
    try {
      const out = await window.api.chatTurn({
        reqId,
        roleId: r.id,
        scene: r.id === 'custom' ? scene : '',
        level,
        history: hist,
      });
      if (reqRef.current !== reqId) return;
      setHistory((h) => [...h, { role: 'assistant', content: out.text }]);
      if (onLlmOk) onLlmOk();
    } catch (e) {
      if (reqRef.current !== reqId) return;
      const err = parseAiError(e);
      if (err.code !== 'ABORTED') {
        setError(err.message);
        if (['NO_PROVIDER', 'NO_KEY', 'NO_MODEL'].includes(err.code) && onNoLlm) onNoLlm(err.message);
      }
    } finally {
      if (reqRef.current === reqId) {
        reqRef.current = null;
        setStreaming(null);
      }
    }
  }

  function start(r) {
    if (r.id === 'custom' && !scene.trim()) {
      notify('先描述一下场景', 'error');
      return;
    }
    setRole(r);
    setReport(null);
    setError('');
    setLevel((lv) => (r.id === 'custom' ? lv : r.level));
    if (r.opening) setHistory([{ role: 'assistant', content: r.opening }]);
    else {
      setHistory([]);
      ask([], r);
    }
  }

  function send() {
    const t = draft.trim();
    if (!t || streaming != null) return;
    const next = [...history, { role: 'user', content: t }];
    setHistory(next);
    setDraft('');
    setReport(null);
    ask(next);
  }

  function stop() {
    if (reqRef.current) window.api.aiCancel(reqRef.current);
  }

  function leave() {
    stop();
    setRole(null);
    setHistory([]);
    setReport(null);
    setError('');
  }

  const userTurns = history.filter((m) => m.role === 'user');

  async function saveAsDoc() {
    const p = (n) => String(n).padStart(2, '0');
    const d = new Date();
    const title = `对话 · ${role.nameZh} · ${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    const text = history.map((m) => m.content.trim()).join('\n\n');
    try {
      await importText(text, title);
    } catch (e) {
      notify('保存失败：' + parseAiError(e).message, 'error');
    }
  }

  async function correctMine() {
    setReporting(true);
    try {
      const r = await window.api.aiCorrect({
        reqId: `co-${Date.now()}`,
        text: userTurns.map((m) => m.content.trim()).join(' '),
        mode: 'spoken',
      });
      setReport(r);
    } catch (e) {
      notify('纠错失败：' + parseAiError(e).message, 'error');
    } finally {
      setReporting(false);
    }
  }

  async function addPhrase(phrase, sentence) {
    try {
      await window.api.vocabAdd({ word: phrase, reason: 'manual', sentence, senZh: '' });
      notify('已加入生词本', 'success');
    } catch (_) {
      notify('加入生词本失败', 'error');
    }
  }

  if (!role) {
    return (
      <div className="ai-card chat-pick">
        <div className="corr-title">选一个角色开始对话</div>
        <div className="chat-pick-hint">
          AI 每轮只说 1–3 句并用问题收尾，你用英文打字回复。语音对话（按住说话、AI 语音回复）会在下一版加上。
        </div>
        <div className="chat-roles">
          {roles.map((r) => (
            <button key={r.id} className="chat-role" data-role={r.id} onClick={() => start(r)}>
              <span className="chat-role-top">
                <span className="chat-role-name">{r.nameZh}</span>
                <span className={`level-badge lv-${r.level}`}>{r.level}</span>
              </span>
              <span className="chat-role-en">{r.name}</span>
              <span className="chat-role-scene">{r.scene_zh}</span>
            </button>
          ))}
        </div>
        <div className="chat-custom">
          <div className="corr-label">自定义场景</div>
          <textarea
            className="corr-input chat-scene"
            rows={2}
            value={scene}
            placeholder="例如：我在机场办理登机，行李超重了，和地勤商量怎么办"
            onChange={(e) => setScene(e.target.value)}
          />
          <div className="corr-actions">
            <select className="chat-level" value={level} onChange={(e) => setLevel(e.target.value)} aria-label="难度">
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  难度 {l}
                </option>
              ))}
            </select>
            <button
              className="btn primary"
              disabled={!scene.trim()}
              onClick={() => start({ id: 'custom', nameZh: '自定义场景', name: 'Custom', level, opening: '' })}
            >
              开始
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ai-card chat-room">
      <div className="chat-head">
        <div>
          <span className="corr-title">{role.nameZh}</span>
          <span className="chat-head-sub">
            {role.name} · 难度 {level}
          </span>
        </div>
        <div className="chat-head-actions">
          <button className="btn sm" disabled={!userTurns.length || streaming != null} onClick={saveAsDoc}>
            保存为素材
          </button>
          <button
            className="btn sm"
            disabled={!userTurns.length || streaming != null || reporting}
            onClick={correctMine}
          >
            {reporting ? '分析中…' : '纠错我的发言'}
          </button>
          <button className="btn sm" onClick={leave}>
            换个角色
          </button>
        </div>
      </div>
      <div className="chat-list" ref={listRef}>
        {history.map((m, i) => (
          <div key={i} className={`chat-msg ${m.role === 'user' ? 'me' : 'ai'}`}>
            <div className="chat-bubble">{m.content}</div>
          </div>
        ))}
        {streaming != null && (
          <div className="chat-msg ai">
            <div className="chat-bubble">
              {streaming || <span className="chat-typing">…</span>}
              <span className="explain-caret" aria-hidden="true" />
            </div>
          </div>
        )}
        {error && <div className="corr-error">{error}</div>}
      </div>
      <div className="chat-input-row">
        <textarea
          className="corr-input chat-input"
          rows={2}
          value={draft}
          placeholder="用英文回复…（Enter 发送，Shift+Enter 换行）"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        {streaming != null ? (
          <button className="btn" onClick={stop}>
            停止
          </button>
        ) : (
          <button className="btn primary" disabled={!draft.trim()} onClick={send}>
            发送
          </button>
        )}
      </div>
      {report && (
        <div className="chat-report">
          <div className="corr-label">我的发言 · 纠错报告</div>
          <CorrectionView result={report} onAdd={addPhrase} />
        </div>
      )}
    </div>
  );
}
