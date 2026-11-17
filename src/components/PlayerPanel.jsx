import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.js';
import { playSeg, stopAll } from '../lib/playActions.js';
import { Recorder } from '../lib/recorder.js';
import * as player from '../lib/player.js';
import ScoreCard from './ScoreCard.jsx';
import { IconPlay, IconMic, IconRepeat, IconStop } from './Icons.jsx';
import LineChart from './charts/LineChart.jsx';
import { speakersOf, isMyTurn, turnSeconds } from '../lib/roleplay.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform, platformName } from '../platform/index.js';
import { LANG_VOICES, voiceForDoc } from '../lib/learnLang.js';
import { groupWebVoices, webVoiceKey } from '../lib/webSpeech.js';

const api = getPlatform();

export const RATES = [0.5, 0.75, 1, 1.25, 1.5];

const LOOP_MODES = {
  off: { label: '关闭循环', short: '不循环' },
  single: { label: '单句循环', short: '单句循环' },
  all: { label: '全篇循环', short: '全篇循环' },
  endless: { label: '无敌循环', short: '无敌循环' },
};
const LOOP_ORDER = ['off', 'single', 'all', 'endless'];

/** 平均分对应的评语（按用户给的文案，一字不改） */
export function avgComment(avg, allDone) {
  if (!avg) return 'Are you ready?';
  if (avg > 95) return 'Wow,! Are you a native speaker?';
  if (allDone && avg > 85 && avg <= 90) return 'Cool! You are awesome.';
  if (avg <= 30) return 'No way, bro!';
  if (avg <= 60) return 'Hurry up！practice more.';
  if (avg <= 85) return 'You can do better.';
  return 'Good! hang in there.';
}

const JA_REF_CPM = 300; // 日语参考语速（字/分），和 electron/lib/score.js 没有参考音频时的估计一致

export default function PlayerPanel() {
  const doc = useStore((s) => s.doc);
  const idx = useStore((s) => s.currentIdx);
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const setCurrentIdx = useStore((s) => s.setCurrentIdx);
  const loopMode = useStore((s) => s.loopMode);
  const setLoopMode = useStore((s) => s.setLoopMode);
  const notify = useStore((s) => s.notify);
  const shadowToken = useStore((s) => s.shadowToken);
  const refreshDoc = useStore((s) => s.refreshDoc);

  const [mode, setMode] = useState('idle'); // idle | playing | recording | scoring
  const [curve, setCurve] = useState([]); // 2.1.5 素材进步曲线（按天的平均最好分）
  // 2.1.3 素材平均语速和趋势（按次数加权）
  const paceDays = curve.filter((c) => c.wpm);
  const paceN = paceDays.reduce((a, c) => a + c.attempts, 0);
  const paceAvg = paceN ? Math.round(paceDays.reduce((a, c) => a + c.wpm * c.attempts, 0) / paceN) : 0;
  // 审查 2026-11-17：日语素材的趋势按字/分，参考速度用日语的约 300 字/分（和评分里一致），不再用英语的词/分
  const paceJa = !!(doc && doc.lang === 'ja') || paceDays.some((c) => c.unit === 'cpm');
  const refWpm = doc && doc.segments && doc.segments.length ? (paceJa ? JA_REF_CPM : Math.round(useStore.getState().settings.wpm || 150)) : 0;
  const [level, setLevel] = useState(0);
  const [secs, setSecs] = useState(0);
  const [result, setResult] = useState(null);
  const [rate, setRate] = useState(settings ? settings.rate : 1);
  const [voices, setVoices] = useState([]);
  const [preListen, setPreListen] = useState(true);
  const [scoreError, setScoreError] = useState('');
  // 3.2 网页版：这一句最近一次的录音（存在浏览器 IndexedDB 里），可以再听
  const [webRec, setWebRec] = useState('');
  const [playing, setPlaying] = useState(false);
  const [, setPlayIdx] = useState(null);
  const recRef = useRef(null);
  const recIdxRef = useRef(-1);
  const runRef = useRef({ id: 0 });
  const selfAdvance = useRef(false);
  // 1.1.3 角色扮演：我演哪个角色（空 = 关）、轮到我时的倒计时
  const [rpMe, setRpMe] = useState('');
  const [rpTurn, setRpTurn] = useState(null);
  const rpDoneRef = useRef(null);
  const speakers = useMemo(() => speakersOf(doc && doc.segments), [doc && doc.id, doc && doc.segments && doc.segments.length]);
  useEffect(() => { setRpMe(''); }, [doc && doc.id]);
  const webSegKey = doc && doc.segments && doc.segments[idx] ? doc.id + ':' + doc.segments[idx].id : '';
  useEffect(() => {
    if (platformName() !== 'web' || !webSegKey) return undefined;
    let url = '';
    let alive = true;
    setWebRec('');
    const [docId, segId] = webSegKey.split(':');
    api.webRecGet({ docId, segId }).then((r) => {
      if (!alive || !r) return;
      url = URL.createObjectURL(new Blob([r.bytes], { type: r.mime }));
      setWebRec(url);
    }).catch(() => {});
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [webSegKey]);

  const seg = doc && doc.segments ? doc.segments[idx] : null;
  const total = doc && doc.segments ? doc.segments.length : 0;

  useEffect(() => {
    // 由总控播放推进句子时，不要打断播放
    if (selfAdvance.current) { selfAdvance.current = false; return; }
    setResult(null);
    setSecs(0);
    setLevel(0);
    setScoreError('');
    stopAll();
    setPlaying(false);
    setPlayIdx(null);
    runRef.current.id++;
    setMode('idle');
    if (recRef.current) { recRef.current.cancel(); recRef.current = null; }
  }, [idx, doc && doc.id]);

  useEffect(() => {
    if (settings) {
      setRate(settings.rate);
      setPreListen(settings.preListen !== false);
    }
  }, [settings && settings.rate, settings && settings.preListen]);

  useEffect(() => { api.voices().then(setVoices).catch(() => {}); }, []);
  useEffect(() => () => { runRef.current.id++; stopAll(); if (recRef.current) recRef.current.cancel(); }, []);

  // 进入学习跟读页不自动朗读、也不自动录音：只在本次停留期间响应麦克风点击
  useEffect(() => {
    if (useStore.getState().shadowToken) useStore.setState({ shadowToken: 0 });
  }, []);
  useEffect(() => {
    if (!shadowToken) return;
    // 同一个麦克风按钮：正在录 → 停并评分；否则开始录
    if (mode === 'recording' && recIdxRef.current === idx) stopAndScore();
    else if (mode !== 'scoring') startShadow();
  }, [shadowToken]);

  const docLang = doc && LANG_VOICES[doc.lang] ? doc.lang : null; // 3.6：日语素材只列日语音色
  const isWeb = platformName() === 'web';
  const webLang = (doc && doc.lang) || 'en';
  // 3.2 网页版：系统语音可能有几十上百个，默认只列常见口音、每组 6 个，最后一项「显示全部」（Q80）
  const [webAllVoices, setWebAllVoices] = useState(false);
  const webCurrent = isWeb && settings ? settings[webVoiceKey(webLang)] || '' : '';
  const webGrouped = useMemo(
    () => (isWeb ? groupWebVoices(voices, webLang, { showAll: webAllVoices, current: webCurrent }) : { groups: [], hidden: 0 }),
    [voices, isWeb, webLang, webAllVoices, webCurrent],
  );
  const voiceGroups = useMemo(() => {
    // 3.2 网页版：列浏览器 / 系统里和素材语言一致的语音，按语言代码分组
    if (isWeb) return webGrouped.groups;
    if (docLang) return [{ accent: LANG_VOICES[docLang][0].accent, list: LANG_VOICES[docLang] }];
    const order = ['英音', '爱尔兰音', '美音', '澳音', '加音', '新西兰音', '南非音', '印度音'];
    const groups = {};
    voices.forEach((v) => { (groups[v.accent] = groups[v.accent] || []).push(v); });
    return Object.keys(groups)
      .sort((a, b) => (order.indexOf(a) + 99) - (order.indexOf(b) + 99))
      .map((k) => ({ accent: k, list: groups[k] }));
  }, [voices, docLang, isWeb, webGrouped]);

  const currentVoice = settings ? (isWeb ? settings[webVoiceKey(webLang)] || '' : docLang ? voiceForDoc(doc, settings) : settings.voice) : '';

  const scoredSegs = (doc && doc.segments ? doc.segments : []).filter((s) => s.bestScore);
  const avg = scoredSegs.length
    ? Math.round(scoredSegs.reduce((a, s) => a + s.bestScore, 0) / scoredSegs.length)
    : 0;
  const allDone = total > 0 && scoredSegs.length === total;

  useEffect(() => {
    if (!doc || !getPlatform().historyProgress) { setCurve([]); return; }
    getPlatform().historyProgress(doc.id).then((c) => setCurve(c || [])).catch(() => setCurve([]));
  }, [doc && doc.id, result]);

  if (!doc || !seg) {
    return (
      <div className="side-panel">
        <div className="panel-block">
          <div className="panel-title">{tr('还没有素材')}</div>
          <div className="card-note" style={{ marginTop: 8 }}>
            {tr('从左侧导入英语素材（TXT / PDF / Word / MP3 / MP4 / 视频链接），也可以直接粘贴一段英文。')}
            {tr('系统会自动断句、翻译并生成配音。')}
          </div>
        </div>
      </div>
    );
  }

  function haltTransport() {
    runRef.current.id++;
    if (rpDoneRef.current) rpDoneRef.current();
    setRpTurn(null);
    stopAll();
    setPlaying(false);
    setPlayIdx(null);
    setMode('idle');
  }

  /** 播一句，结束时 resolve（同时兼容 TTS 与素材原声） */
  function playOne(i, opts = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(); } };
      const myId = runRef.current.id;
      playSeg(i, {
        ...opts,
        onEnd: () => { done(); },
      });
      // 兜底：万一 onEnd 没触发（音频被替换/解码异常），最多等 20 秒
      setTimeout(() => { if (runRef.current.id === myId) done(); }, 20000);
    });
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function runFrom(startIdx, kind) {
    const token = ++runRef.current.id;
    const alive = () => runRef.current.id === token;
    const st = useStore.getState();
    const singleN = Math.max(1, parseInt(st.settings.singleLoopCount, 10) || 5);
    const allN = Math.max(1, parseInt(st.settings.allLoopCount, 10) || 5);

    setPlaying(true);
    setMode('playing');
    try {
      if (kind === 'off') {
        setPlayIdx(startIdx);
        selfAdvance.current = true;
        setCurrentIdx(startIdx);
        await playOne(startIdx);
        return;
      }
      if (kind === 'single') {
        for (let r = 0; r < singleN; r++) {
          if (!alive()) return;
          setPlayIdx(startIdx);
          selfAdvance.current = true;
          setCurrentIdx(startIdx);
          await playOne(startIdx);
          if (!alive()) return;
          await sleep(180);
        }
        return;
      }
      if (kind === 'all') {
        for (let r = 0; r < allN; r++) {
          const list = useStore.getState().doc.segments;
          for (let i = startIdx; i < list.length; i++) {
            if (!alive()) return;
            setPlayIdx(i);
            selfAdvance.current = true;
            setCurrentIdx(i);
            await playOne(i);
            if (!alive()) return;
            await sleep(140);
          }
        }
        return;
      }
      // 无敌循环：本篇读完后顺着素材列表读下一篇，一直循环
      let curDocId = useStore.getState().activeId;
      let begin = startIdx;
      while (alive()) {
        const list = useStore.getState().doc.segments;
        for (let i = begin; i < list.length; i++) {
          if (!alive()) return;
          setPlayIdx(i);
          selfAdvance.current = true;
          setCurrentIdx(i);
          await playOne(i);
          if (!alive()) return;
          await sleep(140);
        }
        const docs = useStore.getState().docs || [];
        const ci = docs.findIndex((d) => d.id === curDocId);
        const nextDoc = docs.length > 1 && ci >= 0 ? docs[(ci + 1) % docs.length] : null;
        if (!nextDoc) { begin = 0; continue; }
        selfAdvance.current = true; // 换篇时不打断循环
        useStore.setState({ doc: nextDoc, activeId: nextDoc.id, currentIdx: 0 });
        curDocId = nextDoc.id;
        begin = 0;
        await sleep(250);
      }
    } finally {
      if (alive()) { setPlaying(false); setPlayIdx(null); setMode('idle'); }
    }
  }

  /** 1.1.3 角色扮演：别人的台词照常播放；轮到我的句子不播放，直接录音，说完（或到时间）自动评分并接着往下 */
  async function runRoleplay(startIdx, me) {
    const token = ++runRef.current.id;
    const alive = () => runRef.current.id === token;
    setPlaying(true);
    setMode('roleplay');
    try {
      const list = useStore.getState().doc.segments;
      for (let i = startIdx; i < list.length; i++) {
        if (!alive()) return;
        setPlayIdx(i);
        selfAdvance.current = true;
        setCurrentIdx(i);
        if (isMyTurn(list[i], me)) await myTurn(list[i], alive);
        else {
          if (window.__rpTrace) window.__rpTrace.push({ i, kind: 'play' });
          await playOne(i);
        }
        if (!alive()) return;
        await sleep(160);
      }
    } finally {
      if (alive()) { setPlaying(false); setPlayIdx(null); setMode('idle'); setRpTurn(null); }
    }
  }

  async function myTurn(s, alive) {
    const limit = turnSeconds(s.text);
    const rec = new Recorder();
    rec.onLevel = (v) => setLevel(v);
    try { await rec.start(); } catch (e) {
      notify(tr('无法使用麦克风：') + (e.message || tr('请检查 Windows 的麦克风权限')), 'error');
      return;
    }
    if (window.__rpTrace) window.__rpTrace.push({ i: s.idx, kind: 'record', playing: player.isPlaying() });
    const t0 = Date.now();
    setRpTurn({ segId: s.id, text: s.text, limit, secs: 0 });
    await new Promise((resolve) => {
      const tick = setInterval(() => {
        const t = (Date.now() - t0) / 1000;
        setRpTurn((x) => (x ? { ...x, secs: t } : x));
        if (t >= limit || !alive()) finish();
      }, 200);
      function finish() { clearInterval(tick); rpDoneRef.current = null; resolve(); }
      rpDoneRef.current = finish;
    });
    setRpTurn(null);
    if (!alive()) { rec.cancel(); return; }
    let payload = null;
    try { payload = await rec.stop(); } catch (_) { payload = null; }
    if (!payload || !payload.buffer || payload.buffer.byteLength < 2000) return;
    const d = useStore.getState().doc;
    api.score({ docId: d.id, segId: s.id, target: s.text, bytes: new Uint8Array(payload.buffer), mime: payload.mime, referenceDuration: s.ttsDuration || 0 })
      .then((res) => { setResult(res); refreshDoc(d.id).catch(() => {}); })
      .catch(() => {});
  }

  function toggleRoleplay() {
    if (mode === 'roleplay') { haltTransport(); return; }
    if (!rpMe) return;
    haltTransport();
    setTimeout(() => runRoleplay(useStore.getState().currentIdx, rpMe), 30);
  }

  function toggleTransport() {
    if (playing) { haltTransport(); return; }
    if (mode === 'recording' || mode === 'scoring') return;
    runFrom(idx, loopMode);
  }

  function cycleLoop() {
    const i = LOOP_ORDER.indexOf(loopMode);
    const next = LOOP_ORDER[(i + 1) % LOOP_ORDER.length];
    setLoopMode(next);
    // 正在播时切换循环，立刻按新模式重开
    if (playing) { haltTransport(); setTimeout(() => runFrom(useStore.getState().currentIdx, next), 30); }
  }

  async function changeVoice(v) {
    await patchSettings(isWeb ? { [webVoiceKey(webLang)]: v } : docLang ? { [docLang + 'Voice']: v } : { voice: v }).catch(() => {});
    haltTransport();
    if (settings && settings.autoPreviewVoice === false) return;
    const i = useStore.getState().currentIdx;
    playSeg(i, { voice: v, rate });
  }

  async function changeRate(r) {
    setRate(r);
    patchSettings({ rate: r }).catch(() => {});
    haltTransport();
    playSeg(useStore.getState().currentIdx, { rate: r });
  }

  async function startRec() {
    try {
      haltTransport();
      const rec = new Recorder();
      rec.onLevel = (v) => setLevel(v);
      rec.onTick = (t) => {
        setSecs(t);
        if (t > 30) stopAndScore();
      };
      await rec.start();
      recRef.current = rec;
      recIdxRef.current = idx;
      setSecs(0);
      setMode('recording');
    } catch (e) {
      notify(tr('无法使用麦克风：') + (e.message || tr('请检查 Windows 的麦克风权限')), 'error');
      setMode('idle');
    }
  }

  async function startShadow() {
    if (mode === 'recording') { stopAndScore(); return; }
    if (mode === 'scoring') return;
    setResult(null);
    setScoreError('');
    if (preListen) {
      setMode('playing');
      playSeg(idx, { rate, onEnd: () => { startRec(); } });
    } else {
      stopAll();
      await startRec();
    }
  }

  async function stopAndScore() {
    const rec = recRef.current;
    if (!rec) return;
    recRef.current = null;
    setMode('scoring');
    stopAll();
    let payload = null;
    try { payload = await rec.stop(); } catch (_) { payload = null; }
    if (!payload || !payload.buffer || payload.buffer.byteLength < 2000) {
      notify(tr('没录到声音：录音太短，或麦克风被静音了'), 'error');
      setMode('idle');
      return;
    }
    // 3.2 网页版：暂不评分，直接回放自己的录音（对比着听）
    if (platformName() === 'web') {
      const url = URL.createObjectURL(new Blob([payload.buffer], { type: payload.mime || 'audio/webm' }));
      // saved：网页版自检刷新前要等录音真的写进浏览器存储（之前直接刷新，PC 上偶尔还没写完）
      const saved = api.webRecSave({ docId: doc.id, segId: seg.id, bytes: new Uint8Array(payload.buffer), mime: payload.mime }).catch(() => {});
      window.__msLastRec = { bytes: payload.buffer.byteLength, url, saved };
      setWebRec(url);
      setMode('idle');
      notify(tr('网页版暂不评分：正在回放你的录音'));
      player.play({ src: url });
      return;
    }
    try {
      const res = await api.score({
        docId: doc.id,
        segId: seg.id,
        target: seg.text,
        bytes: new Uint8Array(payload.buffer),
        mime: payload.mime,
        referenceDuration: seg.ttsDuration || 0,
      });
      setResult(res);
      setMode('idle');
      refreshDoc(doc.id).catch(() => {});
    } catch (e) {
      const msg = e && e.message ? e.message : tr('评分失败');
      setScoreError(msg);
      notify(msg, 'error');
      setMode('idle');
    }
  }

  function cancelRecord() {
    if (recRef.current) { recRef.current.cancel(); recRef.current = null; }
    stopAll();
    setMode('idle');
    setSecs(0);
  }

  const loopMeta = LOOP_MODES[loopMode] || LOOP_MODES.off;

  return (
    <div className="side-panel">
      <div className="panel-block">
        <div className="panel-mini">
          <span>{tr('第 {a} / {b} 句', { a: idx + 1, b: total })}</span>
        </div>

        <div className="voice-row">
          <span className="ctrl-label">{tr('音色')}</span>
          <select className="voice-select" aria-label={tr('配音音色')} value={currentVoice} onChange={(e) => (e.target.value === '__all__' ? setWebAllVoices(true) : changeVoice(e.target.value))}>
            {doc.playbackPath ? (
              <optgroup label={tr('素材原声')}>
                <option value="original">{tr('原声（素材里的原始人声）')}</option>
              </optgroup>
            ) : null}
            {isWeb ? <option value="">{tr('浏览器默认语音')}</option> : null}
            {voiceGroups.map((g) => (
              <optgroup key={g.accent} label={tr(g.accent)}>
                {g.list.map((v) => (
                  <option key={v.name} value={v.name}>{v.gender ? tr('{a}（{b}）', { a: tr(v.label), b: tr(v.gender) }) : v.label}{v.tag ? ' · ' + tr(v.tag) : ''}</option>
                ))}
              </optgroup>
            ))}
            {isWeb && webGrouped.hidden > 0 ? <option value="__all__">{tr('显示全部 {a} 个语音…', { a: webGrouped.hidden + webGrouped.groups.reduce((n, g) => n + g.list.length, 0) })}</option> : null}
          </select>
        </div>

        <div className="ctrl-line">
          <span className="ctrl-label">{tr('语速')}</span>
          <div className="rate-chips">
            {RATES.map((r) => (
              <button key={r} className={`rate-chip ${Math.abs(rate - r) < 0.001 ? 'on' : ''}`} onClick={() => changeRate(r)}>
                {r}×
              </button>
            ))}
          </div>
        </div>

        <div className="transport-line">
          <button className={`transport-btn ${playing ? 'on' : ''}`} onClick={toggleTransport} title={tr('从当前选中的句子开始播放；再点一下停止')}>
            {playing ? <IconStop size={14} /> : <IconPlay size={14} />}
            {playing ? tr('停止') : tr('播放')}
          </button>
          <button className={`toggle loop-btn ${loopMode !== 'off' ? 'on' : ''}`} onClick={cycleLoop} title={tr('切换循环方式')}>
            <IconRepeat size={12} /> {loopMeta.short}
          </button>
        </div>
        <div className="hint-inline loop-hint">
          {loopMode === 'single' && tr('单句重复 {a} 次（设置里可改）', { a: settings.singleLoopCount || 5 })}
          {loopMode === 'all' && tr('本篇从当前句起循环 {a} 遍（设置里可改）', { a: settings.allLoopCount || 5 })}
          {loopMode === 'endless' && tr('读完本篇自动接下一篇，一直循环')}
        </div>
      </div>

      {speakers.length >= 2 && (
        <div className="panel-block rp-block">
          <div className="panel-title">{tr('角色扮演')}</div>
          <div className="ctrl-line">
            <span className="ctrl-label">{tr('我演')}</span>
            <select className="mini-select rp-select" value={rpMe} disabled={mode === 'roleplay'} onChange={(e) => setRpMe(e.target.value)}>
              <option value="">{tr('不扮演（全部播放）')}</option>
              {speakers.map((sp) => (
                <option key={sp} value={sp}>{sp}</option>
              ))}
            </select>
            <button className={`btn ${mode === 'roleplay' ? '' : 'primary'} rp-start`} disabled={!rpMe && mode !== 'roleplay'} onClick={toggleRoleplay}>
              {mode === 'roleplay' ? <IconStop size={13} /> : <IconPlay size={13} />}
              {mode === 'roleplay' ? tr('停止') : tr('开始')}
            </button>
          </div>
          {rpTurn ? (
            <div className="rp-turn">
              <div className="rp-turn-head">
                <span className="rec-dot" /> {tr('轮到你（{a}）：', { a: rpMe })}<span className="rec-timer">{Math.max(0, rpTurn.limit - rpTurn.secs).toFixed(0)}s</span>
              </div>
              <div className="rp-turn-text">{rpTurn.text}</div>
              <button className="btn primary rp-done" onClick={() => rpDoneRef.current && rpDoneRef.current()}>{tr('我说完了')}</button>
            </div>
          ) : (
            <div className="hint-inline">{tr('从当前句开始：别人的台词自动播放，轮到你的那句不播放，直接录音评分，然后接着往下。')}</div>
          )}
        </div>
      )}

      <div className="panel-block">
        <div className="panel-title">{tr('影子跟读')}</div>
        {mode === 'recording' ? (
          <div className="rec-live">
            <div className="rec-head">
              <span className="rec-dot" />
              <span>{tr('正在录音')}</span>
              <span className="rec-timer">{secs.toFixed(1)}s</span>
            </div>
            <div className="level-meter">
              {Array.from({ length: 28 }).map((_, i) => {
                const seed = ((i * 37) % 11) / 11;
                const h = Math.max(6, Math.round((level * (0.5 + seed * 0.9)) * 26));
                return <div key={i} className="level-bar" style={{ height: h, opacity: level > 0.02 ? 0.85 : 0.35 }} />;
              })}
            </div>
            <div className="rec-actions" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={stopAndScore}><IconStop size={13} /> {tr('停止并评分')}</button>
              <button className="btn" onClick={cancelRecord}>{tr('取消')}</button>
            </div>
          </div>
        ) : (
          <>
            <div className="rec-actions">
              <button className="btn primary shadow-btn" onClick={startShadow} disabled={mode === 'scoring' || mode === 'roleplay'}>
                {preListen ? <IconPlay size={13} /> : <IconMic size={13} />}
                {preListen ? tr('先听后读') : tr('直接朗读')}
              </button>
              {mode === 'scoring' && <span style={{ color: 'var(--accent)', fontWeight: 600 }}>{tr('正在评分…')}</span>}
            </div>
            <div className="ctrl-line" style={{ marginTop: 10 }}>
              <button
                className={`toggle ${preListen ? 'on' : ''}`}
                onClick={() => {
                  const v = !preListen;
                  setPreListen(v);
                  patchSettings({ preListen: v }).catch(() => {});
                }}
                title={tr('开着＝先播一遍再录；关掉＝点一下直接开始录')}
              >
                {tr('先播一遍再录')}
              </button>
              <span className="hint-inline">{tr('录音最长 30 秒')}</span>
              {webRec ? (
                <button className="btn web-rec-play" onClick={() => { stopAll(); player.play({ src: webRec }); }}>
                  {tr('听我的录音')}
                </button>
              ) : null}
            </div>
          </>
        )}

      <div className="panel-sub">
        <div className="panel-subtitle">{tr('评分与建议')}</div>

        <div className="avg-card">
          <div className="avg-score">{tr('平均得分：')}<b>{avg}</b></div>
          <div className="avg-comment">{avgComment(avg, allDone)}</div>
          <div className="avg-meta">{tr('{a} / {b} 句参与评分', { a: scoredSegs.length, b: total })}</div>
          {curve.length ? (
            <div className="progress-curve" title={tr('按天统计：当天每句的最好分再求平均')}>
              <div className="pc-title">{tr('进步曲线')}</div>
              <LineChart height={86} data={curve.map((c) => ({ label: c.day.slice(5), value: c.avg }))} unit={tr(' 分')} ariaLabel={tr('这篇素材的进步曲线')} />
            </div>
          ) : null}
          {paceDays.length ? (
            <div className="progress-curve pace-curve" title={paceJa ? tr('按天统计：当天每次跟读的语速（每分钟字数）求平均') : tr('按天统计：当天每次跟读的语速（每分钟词数）求平均')}>
              <div className="pc-title">
                {tr('语速趋势 · 平均 ')}<b className="pace-avg">{paceAvg}</b>{paceJa ? tr(' 字/分') : tr(' 词/分')}{refWpm ? tr('（参考约 {a}）', { a: refWpm }) : ''}
              </div>
              {paceDays.length > 1 ? (
                <LineChart height={70} data={paceDays.map((c) => ({ label: c.day.slice(5), value: c.wpm }))} unit={paceJa ? tr(' 字/分') : tr(' 词/分')} ariaLabel={tr('这篇素材的语速趋势')} />
              ) : null}
            </div>
          ) : null}
        </div>

        {result ? (
          <ScoreCard result={result} index={idx} />
        ) : scoreError ? (
          <div className="card-note error-note">
            {scoreError}
            <div style={{ marginTop: 8 }}><button className="btn sm" onClick={startShadow}>{tr('重试')}</button></div>
          </div>
        ) : seg.lastScore ? (
          <div className="card-note">
            {tr('这句上次得分 {a}。再跟读一次试试。', { a: seg.lastScore })}
          </div>
        ) : (
          <div className="card-note">
            {tr('跟读后这里会显示总分、准确度、流利度、音量，以及哪些词漏读或读偏了。')}
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
