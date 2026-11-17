import React, { useEffect, useRef, useState } from 'react';
import { chatSummary, safeName } from '../../lib/practiceSummary.js';
import { useStore } from '../../store.js';
import { parseAiError } from '../../lib/ai.js';
import CorrectionView from './CorrectionView.jsx';
import { Recorder, warmupMic } from '../../lib/recorder.js';
import * as player from '../../lib/player.js';
import { createAudioQueue } from '../../lib/audioQueue.js';
import { t as tr } from '../../i18n/index.js';
import { getPlatform } from '../../platform/index.js';

const LEVELS = ['A2', 'B1', 'B2', 'C1'];
let seq = 0;
const PHASE_TEXT = {
  idle: '按住空格或麦克风说英文，松开后自动识别并发送',
  recording: '正在听…',
  recognizing: '识别中…',
  thinking: 'AI 正在思考…',
  speaking: 'AI 正在说话（按住空格可以打断）',
};

/**
 * 对话陪练（规划 2.2.1）。选角色 → 打字或按住空格说话 → AI 流式回复（语音模式下边生成边分句配音播放）
 * → 结束后保存为素材、给我的发言纠错
 */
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
  // 语音模式（2.2.1 第二步）
  const [voice, setVoice] = useState(false);
  const [phase, setPhase] = useState('idle'); // idle | recording | recognizing | thinking | speaking
  const [micLevel, setMicLevel] = useState(0);
  const [latency, setLatency] = useState(null); // { asr, first }：识别耗时、松开到 AI 开口
  const recRef = useRef(null);
  const releaseAt = useRef(0);
  const voiceRef = useRef(false);
  voiceRef.current = voice;
  const queueRef = useRef(null);
  if (!queueRef.current) {
    queueRef.current = createAudioQueue({
      play: (src, done) => player.play({ src, onEnd: done, onError: done }),
      stop: () => player.stop(),
      onStart: (idx) => {
        setPhase((p) => (p === 'recording' || p === 'recognizing' ? p : 'speaking'));
        if (idx === 0 && releaseAt.current) {
          const first = (performance.now() - releaseAt.current) / 1000;
          setLatency((l) => ({ ...(l || {}), first }));
          releaseAt.current = 0;
        }
      },
      onIdle: () => setPhase('idle'),
    });
  }

  useEffect(() => {
    getPlatform()
      .chatRoles()
      .then(setRoles, () => setRoles([]));
    const off = getPlatform().onAiDelta(({ reqId, delta }) => {
      if (reqId === reqRef.current) setStreaming((t) => (t == null ? delta : t + delta));
    });
    const offAudio = getPlatform().onChatAudio(({ reqId, idx, file }) => {
      if (reqId === reqRef.current && voiceRef.current)
        queueRef.current.add(idx, file ? getPlatform().mediaUrl(file) : '');
    });
    return () => {
      off();
      offAudio();
      if (reqRef.current) getPlatform().aiCancel(reqRef.current);
      queueRef.current.reset();
      if (recRef.current) recRef.current.cancel();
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
    const speak = voiceRef.current ? { voice: r.voice || undefined } : undefined;
    if (speak) {
      queueRef.current.reset();
      setPhase('thinking');
    }
    try {
      const out = await getPlatform().chatTurn({
        reqId,
        roleId: r.id,
        scene: r.id === 'custom' ? scene : '',
        level,
        history: hist,
        speak,
      });
      if (reqRef.current !== reqId) return;
      setHistory((h) => [...h, { role: 'assistant', content: out.text }]);
      if (speak) queueRef.current.finish(out.audios || 0);
      if (onLlmOk) onLlmOk();
    } catch (e) {
      if (reqRef.current !== reqId) return;
      const err = parseAiError(e);
      setPhase('idle');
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
      notify(tr('先描述一下场景'), 'error');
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
    if (reqRef.current) getPlatform().aiCancel(reqRef.current);
    queueRef.current.reset();
    setPhase('idle');
  }

  // ---------- 语音模式：按住空格（或按住麦克风按钮）说话，松开后识别并发送 ----------
  async function toggleVoice() {
    if (voice) {
      setVoice(false);
      queueRef.current.reset();
      if (recRef.current) recRef.current.cancel();
      recRef.current = null;
      setPhase('idle');
      return;
    }
    const ok = await warmupMic();
    if (!ok) {
      notify(tr('打不开麦克风：请在系统设置里允许本程序使用麦克风'), 'error');
      return;
    }
    setVoice(true);
    getPlatform()
      .chatWarm()
      .catch(() => {}); // 预热识别模型，第一句不用等加载
    // 把最后一句 AI 的话读出来（通常是开场白）
    const last = history[history.length - 1];
    if (last && last.role === 'assistant' && streaming == null) {
      try {
        const a = await getPlatform().ttsOne({ text: last.content, voice: role.voice || undefined });
        // 配音回来前用户已经开始说话或者 AI 已经在回复了，就不再播开场白
        if (recRef.current || reqRef.current || !voiceRef.current) return;
        queueRef.current.reset();
        queueRef.current.add(0, getPlatform().mediaUrl(a.file));
        queueRef.current.finish(1);
      } catch (_) {}
    }
  }

  async function startTalk() {
    if (!voiceRef.current || recRef.current || streaming != null || phase === 'recognizing') return;
    queueRef.current.reset(); // 打断 AI 正在说的话
    setPhase('recording');
    setError('');
    const rec = new Recorder();
    rec.onLevel = (v) => setMicLevel(v);
    recRef.current = rec;
    try {
      await rec.start();
    } catch (e) {
      recRef.current = null;
      setPhase('idle');
      notify(tr('录音失败：') + ((e && e.message) || e), 'error');
    }
  }

  async function endTalk() {
    const rec = recRef.current;
    if (!rec) return;
    recRef.current = null;
    setMicLevel(0);
    const out = await rec.stop();
    releaseAt.current = performance.now();
    if (!out || out.duration < 0.5) {
      setPhase('idle');
      notify(tr('按住说话的时间太短了'), 'error');
      return;
    }
    setPhase('recognizing');
    try {
      const r = await getPlatform().chatListen({
        reqId: `li-${Date.now()}`,
        bytes: new Uint8Array(out.buffer),
        mime: out.mime,
      });
      setLatency({ asr: r.ms / 1000 });
      if (!r.text) {
        setPhase('idle');
        notify(tr('没听清，再说一次试试'), 'error');
        return;
      }
      const next = [...history, { role: 'user', content: r.text, voice: true }];
      setHistory(next);
      setReport(null);
      ask(next);
    } catch (e) {
      setPhase('idle');
      setError(tr('识别失败：') + parseAiError(e).message);
    }
  }

  useEffect(() => {
    if (!voice || !role) return undefined;
    const typing = (el) => el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.tagName === 'SELECT');
    const down = (e) => {
      if (e.code !== 'Space' || e.repeat || typing(document.activeElement)) return;
      e.preventDefault();
      startTalk();
    };
    const up = (e) => {
      if (e.code !== 'Space' || typing(document.activeElement)) return;
      e.preventDefault();
      endTalk();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  });

  function leave() {
    stop();
    if (recRef.current) recRef.current.cancel();
    recRef.current = null;
    setVoice(false);

    setRole(null);
    setHistory([]);
    setReport(null);
    setError('');
  }

  const userTurns = history.filter((m) => m.role === 'user');

  async function saveAsDoc() {
    const p = (n) => String(n).padStart(2, '0');
    const d = new Date();
    const title = tr('对话 · {a} · {b}/{c} {d}:{e}', {
      a: role.nameZh,
      b: d.getMonth() + 1,
      c: d.getDate(),
      d: p(d.getHours()),
      e: p(d.getMinutes()),
    });
    const text = history.map((m) => m.content.trim()).join('\n\n');
    try {
      await importText(text, title);
    } catch (e) {
      notify(tr('保存失败：') + parseAiError(e).message, 'error');
    }
  }

  // Q17：对话默认不自动保存；想留记录时手动保存练习摘要（Markdown，自己选位置）
  async function saveSummary() {
    try {
      const f = await getPlatform().saveText(
        `${safeName(tr('对话练习'))}-${safeName(role.nameZh)}.md`,
        chatSummary({ role, level, history, report }),
      );
      if (f) notify(tr('已保存练习摘要'), 'success');
    } catch (e) {
      notify(tr('保存失败：') + ((e && e.message) || e), 'error');
    }
  }

  async function correctMine() {
    setReporting(true);
    try {
      const r = await getPlatform().aiCorrect({
        reqId: `co-${Date.now()}`,
        text: userTurns.map((m) => m.content.trim()).join(' '),
        mode: 'spoken',
      });
      setReport(r);
    } catch (e) {
      notify(tr('纠错失败：') + parseAiError(e).message, 'error');
    } finally {
      setReporting(false);
    }
  }

  async function addPhrase(phrase, sentence) {
    try {
      await getPlatform().vocabAdd({ word: phrase, reason: 'manual', sentence, senZh: '' });
      notify(tr('已加入生词本'), 'success');
    } catch (_) {
      notify(tr('加入生词本失败'), 'error');
    }
  }

  if (!role) {
    return (
      <div className="ai-card chat-pick">
        <div className="corr-title">{tr('选一个角色开始对话')}</div>
        <div className="chat-pick-hint">
          {tr('AI 每轮只说 1–3 句并用问题收尾。可以打字，也可以打开「语音模式」按住空格说话，AI 会用语音回复。')}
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
          <div className="corr-label">{tr('自定义场景')}</div>
          <textarea
            className="corr-input chat-scene"
            rows={2}
            value={scene}
            placeholder={tr('例如：我在机场办理登机，行李超重了，和地勤商量怎么办')}
            onChange={(e) => setScene(e.target.value)}
          />
          <div className="corr-actions">
            <select
              className="chat-level"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              aria-label={tr('难度')}
            >
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {tr('难度 {a}', { a: l })}
                </option>
              ))}
            </select>
            <button
              className="btn primary"
              disabled={!scene.trim()}
              onClick={() => start({ id: 'custom', nameZh: tr('自定义场景'), name: 'Custom', level, opening: '' })}
            >
              {tr('开始')}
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
          <span className="chat-head-sub">{tr('{a} · 难度 {b}', { a: role.name, b: level })}</span>
        </div>
        <div className="chat-head-actions">
          <button
            className={`btn sm chat-voice-toggle ${voice ? 'on' : ''}`}
            aria-pressed={voice}
            onClick={toggleVoice}
          >
            {voice ? tr('语音模式：开') : tr('语音模式')}
          </button>
          <button className="btn sm" disabled={!userTurns.length || streaming != null} onClick={saveAsDoc}>
            {tr('保存为素材')}
          </button>
          <button
            className="btn sm chat-save-summary"
            disabled={!userTurns.length || streaming != null}
            onClick={saveSummary}
          >
            {tr('保存练习摘要')}
          </button>
          <button
            className="btn sm"
            disabled={!userTurns.length || streaming != null || reporting}
            onClick={correctMine}
          >
            {reporting ? tr('分析中…') : tr('纠错我的发言')}
          </button>
          <button className="btn sm" onClick={leave}>
            {tr('换个角色')}
          </button>
        </div>
      </div>
      <div className="chat-list" ref={listRef}>
        {history.map((m, i) => (
          <div key={i} className={`chat-msg ${m.role === 'user' ? 'me' : 'ai'}`}>
            <div className="chat-bubble">
              {m.voice && (
                <span className="chat-voice-mark" title={tr('语音输入')}>
                  🎙{' '}
                </span>
              )}
              {m.content}
            </div>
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
      {voice && (
        <div className="chat-voice-bar" data-phase={phase}>
          <button
            className={`chat-mic ${phase === 'recording' ? 'rec' : ''}`}
            aria-label={tr('按住说话')}
            disabled={streaming != null || phase === 'recognizing'}
            onPointerDown={(e) => {
              e.preventDefault();
              startTalk();
            }}
            onPointerUp={endTalk}
            onPointerLeave={() => phase === 'recording' && endTalk()}
          >
            <span className="chat-mic-level" style={{ transform: `scale(${1 + micLevel * 0.6})` }} />
            <span className="chat-mic-label">{phase === 'recording' ? tr('松开发送') : tr('按住说话')}</span>
          </button>
          <div className="chat-voice-info">
            <div className="chat-voice-phase">{PHASE_TEXT[phase]}</div>
            {latency && (
              <div className="chat-latency">
                {tr('识别 {a} 秒', { a: latency.asr != null ? latency.asr.toFixed(1) : '—' })}
                {latency.first != null && tr(' · 松开到 AI 开口 {a} 秒', { a: latency.first.toFixed(1) })}
              </div>
            )}
          </div>
        </div>
      )}
      <div className="chat-input-row">
        <textarea
          className="corr-input chat-input"
          rows={2}
          value={draft}
          placeholder={tr('用英文回复…（Enter 发送，Shift+Enter 换行）')}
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
            {tr('停止')}
          </button>
        ) : (
          <button className="btn primary" disabled={!draft.trim()} onClick={send}>
            {tr('发送')}
          </button>
        )}
      </div>
      {report && (
        <div className="chat-report">
          <div className="corr-label">{tr('我的发言 · 纠错报告')}</div>
          <CorrectionView result={report} onAdd={addPhrase} />
        </div>
      )}
    </div>
  );
}
