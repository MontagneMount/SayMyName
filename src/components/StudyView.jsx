import React, { useEffect, useRef, useState } from 'react';
import VideoPanel from './VideoPanel.jsx';
import { useStore } from '../store.js';
import SentenceRow from './SentenceRow.jsx';
import PlayerPanel from './PlayerPanel.jsx';
import HistoryPanel from './HistoryPanel.jsx';
import ExplainDrawer from './ExplainDrawer.jsx';
import RetellPanel from './RetellPanel.jsx';
import { playSeg } from '../lib/playActions.js';
import { AB_MODES, buildSequence, runSequence, normalizeMode } from '../lib/abPlayer.js';
import { createAbPlayers } from '../lib/abAudio.js';
import { IconSpark, IconDownload, IconVolume, IconClose } from './Icons.jsx';
import { fmtTime } from '../lib/utils.js';
import * as player from '../lib/player.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform, platformName } from '../platform/index.js';
import { modeLabel } from '../lib/learnLang.js';

const MODES = [
  { key: 'both', label: '中英' },
  { key: 'en', label: '英文' },
  { key: 'zh', label: '中文' },
  { key: 'blur', label: '模糊' },
];

const EXPORT_OPTIONS = [
  { key: 'tts', label: '配音 MP3' },
  { key: 'record', label: '跟读录音 MP3' },
  { key: 'both', label: '配音+跟读' },
  { key: 'srt', label: 'SRT 字幕' },
];

// 素材包里的来源 / 许可证代号显示成中文（和 PackPicker 一致）
const PACK_TEXT = { 'CC0-1.0': 'CC0 公有领域', original: '原创' };
const packText = (v) => (v ? tr(PACK_TEXT[v] || v) : '');

export default function StudyView() {
  const doc = useStore((s) => s.doc);
  const currentIdx = useStore((s) => s.currentIdx);
  const setCurrentIdx = useStore((s) => s.setCurrentIdx);
  const requestShadow = useStore((s) => s.requestShadow);
  const displayMode = useStore((s) => s.displayMode);
  const setDisplayMode = useStore((s) => s.setDisplayMode);
  const translateDoc = useStore((s) => s.translateDoc);
  const exportMp3 = useStore((s) => s.exportMp3);
  const exportSub = useStore((s) => s.exportSub);
  const busy = useStore((s) => s.busy);
  const [exportKind, setExportKind] = useState('tts');
  const listRef = useRef(null);
  const [wordPop, setWordPop] = useState(null); // {word,x,y,loading,detail,added}
  const popRef = useRef(null);
  const settings = useStore((s) => s.settings);
  const notify = useStore((s) => s.notify);
  const refreshDoc = useStore((s) => s.refreshDoc);
  const [segMenu, setSegMenu] = useState(null);
  const [explainIdx, setExplainIdx] = useState(null); // 2.2.4 AI 讲解抽屉
  const [inlineEdit, setInlineEdit] = useState(null);
  const [splitModal, setSplitModal] = useState(null);
  const [clipModal, setClipModal] = useState(null); // 2.5.3 {from, to}（从 1 开始，含两端）
  const [mergeModal, setMergeModal] = useState(null);
  const [pros, setPros] = useState(null); // 1.3.3 发音标注：segId → annotate 结果
  const [historyIdx, setHistoryIdx] = useState(null); // 2.1.5 打开哪一句的跟读历史
  const [retellOpen, setRetellOpen] = useState(false); // 2.1.6 自由复述
  const [ab, setAb] = useState(null); // 2.1.4 A/B 对比 { idx, rec, mode, step }
  const abCancel = useRef(null);

  function stopAb() {
    const c = abCancel.current;
    abCancel.current = null;
    if (c) c();
    setAb(null);
  }

  function startAb(idx, rec, mode) {
    if (abCancel.current) {
      const c = abCancel.current;
      abCancel.current = null;
      c();
    }
    const s = useStore.getState().settings || {};
    const m = normalizeMode(mode || s.abMode);
    setCurrentIdx(idx);
    setAb({ idx, rec, mode: m, step: null });
    const players = createAbPlayers({ index: idx, mineUrl: getPlatform().mediaUrl(rec.wavPath), balance: s.abBalance });
    const cancel = runSequence(buildSequence(m, s.abLoops), players, {
      onStep: (step) => setAb((a) => (a && a.idx === idx ? { ...a, step } : a)),
      onDone: () => {
        if (abCancel.current === cancel) abCancel.current = null;
        setAb((a) => (a && a.idx === idx && a.mode === m ? { ...a, step: 'done' } : a));
      },
    });
    abCancel.current = cancel;
  }

  useEffect(() => () => abCancel.current && abCancel.current(), []);

  // 1.3.3 发音标注：打开时按句子文本算一次（文本改了会重算）
  const prosOn = !!(settings && settings.prosodyMarks);
  const prosKey = doc && doc.segments ? doc.segments.map((x) => x.id + ':' + x.text).join('|') : '';
  useEffect(() => {
    if (!prosOn || !doc || !getPlatform().prosodyAnnotate) { setPros(null); return; }
    let alive = true;
    const list = doc.segments || [];
    getPlatform().prosodyAnnotate(list.map((x) => x.text)).then((r) => {
      if (!alive) return;
      const m = {};
      list.forEach((x, i) => { m[x.id] = r[i]; });
      setPros(m);
    }).catch(() => setPros(null));
    return () => { alive = false; };
  }, [prosOn, prosKey]);

  // 3.6 假名注音（Q79）：日语素材、桌面版才有（词典在主进程）
  const isJa = !!(doc && doc.lang === 'ja');
  const isWeb = platformName() === 'web';
  // 3.2 网页版没有翻译：素材里一句译文都没有时只给「原文 / 模糊」两种显示
  const noZh = isWeb && !!doc && !(doc.segments || []).some((x) => x.zh);
  const shownMode = noZh && (displayMode === 'both' || displayMode === 'zh') ? 'en' : displayMode;
  // 3.2 网页版：只留能用的按钮（翻译、复述、标注、迷你窗、截取、导出、AI 讲解要桌面版）
  const canFuri = isJa && platformName() === 'electron';
  const furiOn = canFuri && !!(settings && settings.furigana);
  const [furi, setFuri] = useState(null);
  useEffect(() => {
    if (!furiOn || !doc) { setFuri(null); return; }
    let alive = true;
    const list = doc.segments || [];
    getPlatform().jaFurigana(list.map((x) => x.text)).then((r) => {
      if (!alive) return;
      const m = {};
      list.forEach((x, i) => { m[x.id] = r[i]; });
      setFuri(m);
    }).catch(() => setFuri(null));
    return () => { alive = false; };
  }, [furiOn, prosKey]);

  useEffect(() => {
    setInlineEdit(null); setSplitModal(null); setMergeModal(null); setSegMenu(null); setExplainIdx(null);
    stopAb();
  }, [doc && doc.id]);



  async function persistSegments(next, { retranslate = true } = {}) {
    const live = useStore.getState().doc;
    if (!live) return;
    const fixed = next.map((x, i) => ({ ...x, idx: i }));
    await getPlatform().updateDoc(live.id, { segments: fixed });
    await refreshDoc(live.id);
    const nextIdx = Math.min(useStore.getState().currentIdx, Math.max(0, fixed.length - 1));
    useStore.setState({ currentIdx: nextIdx });
    if (retranslate) {
      // 改过文字的句子清空译文/配音，后台补齐，不阻塞继续使用
      getPlatform().translateDoc(live.id, 'missing', true)
        .then(() => getPlatform().ttsDoc(live.id, true, true))
        .then(() => refreshDoc(live.id))
        .catch(() => {});
    }
  }

  function startInlineEdit(i) {
    const seg = useStore.getState().doc.segments[i];
    setInlineEdit({ idx: i, text: seg.text });
    setSegMenu(null);
    setCurrentIdx(i);
  }

  async function saveInlineEdit() {
    if (!inlineEdit) return;
    const text = String(inlineEdit.text || '').trim();
    if (!text) return;
    const segs = useStore.getState().doc.segments.map((x) => ({ ...x }));
    const seg = segs[inlineEdit.idx];
    if (seg && seg.text !== text) {
      Object.assign(seg, { text, zh: '', ttsFile: '', ttsKey: '', ttsVoice: '', ttsDuration: 0, lastScore: 0, bestScore: 0, recordings: [] });
    }
    setInlineEdit(null);
    await persistSegments(segs);
    notify(tr('句子已更新，译文与配音在后台补齐'), 'success');
  }

  function openSplit(i) {
    const seg = useStore.getState().doc.segments[i];
    const words = String(seg.text).trim().split(/\s+/);
    if (words.length < 2) { notify(tr('这句话太短，无法拆分'), 'error'); return; }
    setSplitModal({ idx: i, splitAt: smartSplitAt(words) });
    setSegMenu(null);
  }

  function smartSplitAt(words) {
    const conj = new Set(['and','but','or','so','because','although','though','while','when','if','unless','since','as','that','which','who','whom','whose','where','before','after','until','whereas','yet','for']);
    const prep = new Set(['in','on','at','to','for','with','without','by','from','about','of','into','over','under','between','among','during','against','toward','towards','upon','within','through','across','behind','beside','beyond','despite']);
    const badEnd = new Set(['a','an','the','this','that','these','those','my','your','his','her','its','our','their','to','of','and','but','or','with','in','on','at','for','by','from']);
    const n = words.length;
    const mid = n / 2;
    let best = Math.max(1, Math.min(n - 1, Math.round(mid)));
    let bestScore = 999;
    for (let pos = 1; pos < n; pos++) {
      let score = Math.abs(pos - mid);
      if (/[,;:，；：—–-]$/.test(words[pos - 1])) score -= 4;
      const nxt = words[pos].replace(/[^A-Za-z']/g, '').toLowerCase();
      if (conj.has(nxt)) score -= 3;
      if (prep.has(nxt)) score -= 1.5;
      const prev = words[pos - 1].replace(/[^A-Za-z']/g, '').toLowerCase();
      if (badEnd.has(prev)) score += 2;
      if (score < bestScore) { bestScore = score; best = pos; }
    }
    return best;
  }

  async function applySplit(auto) {
    if (!splitModal) return;
    const segs = [...useStore.getState().doc.segments];
    const seg = segs[splitModal.idx];
    if (!seg) return;
    const words = String(seg.text).trim().split(/\s+/);
    let at = auto ? smartSplitAt(words) : splitModal.splitAt;
    if (at <= 0 || at >= words.length) { notify(tr('请选择句子中间的位置切开'), 'error'); return; }
    const t1 = words.slice(0, at).join(' ').replace(/[,;:，；：—–-]+$/g, '').trim();
    const t2 = words.slice(at).join(' ').trim();
    const start = seg.start || 0;
    const end = seg.end || start + 2;
    const mid = Math.round((start + (end - start) * (at / words.length)) * 100) / 100;
    const a = { ...seg, text: t1, zh: '', ttsFile: '', ttsKey: '', ttsVoice: '', ttsDuration: 0, lastScore: 0, bestScore: 0, recordings: [], start, end: mid };
    const b = { ...seg, id: seg.id + 'x' + Date.now().toString(36), text: t2, zh: '', ttsFile: '', ttsKey: '', ttsVoice: '', ttsDuration: 0, lastScore: 0, bestScore: 0, recordings: [], start: mid, end };
    segs.splice(splitModal.idx, 1, a, b);
    setSplitModal(null);
    await persistSegments(segs);
    notify(tr('已拆成两句，译文与配音在后台补齐'), 'success');
  }

  function openMerge(i) {
    const segs = useStore.getState().doc.segments;
    if (i >= segs.length - 1) { notify(tr('后面已经没有句子可以合并'), 'error'); return; }
    setMergeModal({ idx: i, count: 1 });
    setSegMenu(null);
  }

  function toggleMergeCount(j) {
    setMergeModal((m) => {
      if (!m) return m;
      const next = j === m.count ? j - 1 : j;
      return { ...m, count: Math.max(0, next) };
    });
  }

  async function applyMerge() {
    if (!mergeModal || mergeModal.count < 1) return;
    const segs = [...useStore.getState().doc.segments];
    const seg = segs[mergeModal.idx];
    if (!seg) return;
    const parts = segs.slice(mergeModal.idx, mergeModal.idx + mergeModal.count + 1);
    const text = parts.map((x) => x.text).join(' ').replace(/\s+/g, ' ').trim();
    const merged = { ...seg, text, end: parts[parts.length - 1].end, zh: '', ttsFile: '', ttsKey: '', ttsVoice: '', ttsDuration: 0, lastScore: 0, bestScore: 0, recordings: [] };
    segs.splice(mergeModal.idx, parts.length, merged);
    setMergeModal(null);
    await persistSegments(segs);
    notify(tr('已合并 {a} 句，译文与配音在后台补齐', { a: parts.length }), 'success');
  }

  async function deleteSeg(i) {
    const segs = useStore.getState().doc.segments.filter((_, k) => k !== i);
    setSegMenu(null);
    await persistSegments(segs, { retranslate: false });
    notify(tr('已删除这一句'), 'success');
  }

  // 双击句子里的单词 → 查中文并浮出小卡片
  useEffect(() => {
    if (!wordPop || wordPop.detail || wordPop.loading === 'done') return;
    let alive = true;
    getPlatform().vocabDefine({ word: wordPop.word, phrase: !!wordPop.phrase }).then((d) => {
      if (alive) setWordPop((p) => (p && p.word === wordPop.word ? { ...p, detail: d, loading: 'done' } : p));
    }).catch(() => {
      if (alive) setWordPop((p) => (p && p.word === wordPop.word ? { ...p, detail: null, loading: 'done' } : p));
    });
    return () => { alive = false; };
  }, [wordPop && wordPop.word]);

  useEffect(() => {
    if (!wordPop) return;
    const onDown = (e) => { if (popRef.current && !popRef.current.contains(e.target)) setWordPop(null); };
    setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    return () => document.removeEventListener('mousedown', onDown);
  }, [wordPop]);

  function openWordPop(word, x, y, phrase = false) {
    setWordPop({ word: word.toLowerCase(), phrase: !!phrase, x: Math.min(x, window.innerWidth - 380), y: Math.min(y + 14, Math.max(8, window.innerHeight - 300)), loading: true });
  }

  async function addPopWord() {
    if (!wordPop) return;
    try {
      await getPlatform().vocabAdd({ word: wordPop.word, reason: 'manual', sentence: '', senZh: '' });
      setWordPop((p) => ({ ...p, added: true }));
      notify(tr('「{a}」已加入生词库', { a: wordPop.word }), 'success');
    } catch (_) { notify(tr('加入生词库失败'), 'error'); }
  }

  async function speakPopWord() {
    if (!wordPop) return;
    const s = useStore.getState().settings || {};
    const voice = s.voice === 'original' ? (s.lastVoice || 'en-GB-SoniaNeural') : (s.voice || 'en-GB-SoniaNeural');
    try {
      const r = await getPlatform().ttsOne({ text: wordPop.word, voice, rate: s.rate || 1 });
      player.play({ src: getPlatform().mediaUrl(r.file) });
    } catch (_) {}
  }

  // 2.6.1：迷你窗 / 全局快捷键发来的命令在这里执行；当前句变化时广播给迷你窗
  useEffect(
    () =>
      getPlatform().onRemote((d) => {
        const st = useStore.getState();
        const cur = st.doc;
        if (!d || !cur) return;
        const i = st.currentIdx;
        if (d.cmd === 'play') playSeg(i, { rate: st.settings.rate });
        else if (d.cmd === 'next' && i < cur.segments.length - 1) st.setCurrentIdx(i + 1);
        else if (d.cmd === 'prev' && i > 0) st.setCurrentIdx(i - 1);
        else if (d.cmd === 'record') {
          const btn = document.querySelector('.rec-live .btn.primary') || document.querySelector('.shadow-btn');
          if (btn && !btn.disabled) btn.click();
        }
      }),
    [],
  );
  useEffect(() => {
    if (!doc) return;
    const seg = doc.segments[currentIdx] || {};
    getPlatform()
      .miniState({ title: doc.title, idx: currentIdx, total: doc.segments.length, en: seg.text || '', zh: seg.zh || '', theme: document.documentElement.getAttribute('data-theme') || 'light' })
      .catch(() => {});
  }, [doc && doc.id, currentIdx, doc && doc.segments[currentIdx] && doc.segments[currentIdx].zh]);

  // 键盘：空格播放当前句，上下切换
  useEffect(() => {
    function onKey(e) {
      const tag = (e.target && e.target.tagName) || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag) || e.target?.isContentEditable) return;
      if (!doc) return;
      if (e.code === 'Space') {
        e.preventDefault();
        playSeg(currentIdx, { rate: useStore.getState().settings.rate });
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        if (currentIdx < doc.segments.length - 1) setCurrentIdx(currentIdx + 1);
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        if (currentIdx > 0) setCurrentIdx(currentIdx - 1);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, currentIdx, setCurrentIdx]);

  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.querySelector('.sentence-row.active');
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [currentIdx]);

  if (!doc) {
    return (
      <div className="empty">
        <div className="empty-title">{tr('开始你的第一篇影子跟读')}</div>
        <div className="empty-hint">
          {tr('1. 左侧「导入文件」选一段英语文本 / 音频 / 视频，或者点「粘贴文本」把文章直接贴进来')}<br />
          {tr('2. 系统自动切句、翻译、生成配音（英音美音都能选）')}<br />
          {tr('3. 逐句精听，点麦克风跟读打分，最后导出 MP3 随身听')}
        </div>
      </div>
    );
  }

  const segs = doc.segments || [];
  const scored = segs.filter((s) => s.bestScore).length;
  const avg = scored ? Math.round(segs.reduce((a, s) => a + (s.bestScore || 0), 0) / Math.max(1, scored)) : 0;

  function doExport() {
    if (exportKind === 'srt') exportSub('srt');
    else exportMp3(exportKind);
  }

  return (
    <div className="study">
      <div className="study-main">
        <div className="toolbar">
          <div className="doc-head">
            <div className="doc-title" title={doc.title}>{doc.title}</div>
            <div className="doc-meta">
              <span>{tr('{a} 句', { a: segs.length })}</span>
              {doc.duration ? <span>{fmtTime(doc.duration)}</span> : null}
              {scored ? <span>{tr('均分 {a}', { a: avg })}</span> : null}
              {/* Q85 选 B：桌面版也显示素材来自哪个包和原始署名 */}
              {doc.pack && doc.pack.title ? (
                <span
                  className="doc-pack"
                  title={[packText(doc.pack.source), packText(doc.pack.license), doc.pack.author].filter(Boolean).join(' · ')}
                >
                  {tr('来自「{a}」', { a: doc.pack.title })}
                  {doc.pack.source ? ` · ${packText(doc.pack.source)}` : ''}
                  {doc.pack.author ? ` · ${doc.pack.author}` : ''}
                </span>
              ) : null}
            </div>
          </div>

          <div className="toolbar-actions">
            <div className="mode-switch" title={tr('切换句子显示方式')}>
              {(noZh ? MODES.filter((m) => m.key === 'en' || m.key === 'blur') : MODES).map((m) => (
                <button
                  key={m.key}
                  className={`mode-btn ${shownMode === m.key ? 'on' : ''}`}
                  onClick={() => setDisplayMode(m.key)}
                >
                  {tr(modeLabel(m.key, m.label, doc && doc.lang))}
                </button>
              ))}
            </div>
            {!isWeb && segs.some((s) => !s.zh) && (
              <button className="btn sm" disabled={busy} onClick={() => translateDoc('missing')} title={tr('翻译还没翻译的句子')}>
                <IconSpark size={12} /> {tr('补翻译')}
              </button>
            )}
            {!isWeb && segs.length >= 3 && (
              <button className="btn sm retell-open" onClick={() => setRetellOpen(true)} title={tr('听一段后不看原文复述（3–8 句）')}>
                {tr('复述')}
              </button>
            )}
            {canFuri && (
              <button
                className={`btn sm furi-toggle ${furiOn ? 'on' : ''}`}
                title={tr('在汉字上方标出平假名读音')}
                onClick={() => useStore.getState().patchSettings({ furigana: !(settings && settings.furigana) })}
              >
                {tr('假名注音')}
              </button>
            )}
            {!isJa && !isWeb && (
              <button
                className={`btn sm prosody-toggle ${settings && settings.prosodyMarks ? 'on' : ''}`}
                title={tr('提示性标注：连读（弧线）、弱读（灰色小字）、失爆（删除线）、闪音、重读（加粗）、句末升降调')}
                onClick={() => useStore.getState().patchSettings({ prosodyMarks: !(settings && settings.prosodyMarks) })}
              >
                {tr('发音标注')}
              </button>
            )}
            {!isWeb && (
              <>
            <button className="btn sm mini-open" title={tr('缩成置顶的小悬浮窗，边看别的边跟读（全局快捷键见设置）')} onClick={() => getPlatform().miniToggle(true)}>
              {tr('迷你窗')}
            </button>
            {doc.segments.length > 1 && (
              <button
                className="btn sm clip-open"
                title={tr('把其中几句另存为新素材（截音频、时间轴跟着平移，不重新识别）')}
                onClick={() => setClipModal({ from: currentIdx + 1, to: Math.min(doc.segments.length, currentIdx + 5), saving: false })}
              >
                {tr('截取')}
              </button>
            )}
            <select className="mini-select" aria-label={tr('导出格式')} value={exportKind} onChange={(e) => setExportKind(e.target.value)}>
              {EXPORT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{tr(o.label)}</option>)}
            </select>
            <button className="btn sm" disabled={busy} onClick={doExport}>
              <IconDownload size={12} /> {tr('导出')}
            </button>
              </>
            )}
          </div>
        </div>

        {doc.videoPath ? <VideoPanel doc={doc} /> : null}
        <div className="sentence-list" ref={listRef}>
          {segs.map((seg, i) => (
            <SentenceRow
              key={seg.id}
              seg={seg}
              idx={i}
              active={i === currentIdx}
              mode={shownMode}
              pros={isJa ? null : pros && pros[seg.id]}
              furi={furi && furi[seg.id]}
              onSelect={(k) => setCurrentIdx(k)}
              onPlay={(k) => { setCurrentIdx(k); playSeg(k); }}
              onShadow={(k) => requestShadow(k)}
              onReplay={(rec) => player.play({ src: getPlatform().mediaUrl(rec.wavPath) })}
              onCompare={(k, rec) => (ab && ab.idx === k ? stopAb() : startAb(k, rec))}
              comparing={!!ab && ab.idx === i}
              onHistory={(k) => setHistoryIdx(k)}
              onWord={(w, x, y, _seg, opt) => openWordPop(w, x, y, !!(opt && opt.phrase))}
              editing={inlineEdit && inlineEdit.idx === i}
              editText={inlineEdit ? inlineEdit.text : ''}
              onEditText={(v) => setInlineEdit((e) => (e ? { ...e, text: v } : e))}
              onEditSave={saveInlineEdit}
              onEditCancel={() => setInlineEdit(null)}
              onMenu={(i, el) => {
                const r = el.getBoundingClientRect();
                setSegMenu({ idx: i, x: Math.min(r.left - 130, window.innerWidth - 160), y: r.top + 20 });
              }}
            />
          ))}
          {ab && (
            <div className="ab-bar">
              <span className="ab-title">
                {tr('A/B 对比 · 第 {a} 句', { a: ab.idx + 1 })}
                <span className="ab-step">{ab.step === 'ref' ? tr('原声') : ab.step === 'mine' ? tr('我的') : ab.step === 'both' ? tr('同时播放') : ab.step === 'done' ? tr('播完了，可以换个方式再听') : tr('准备中')}</span>
              </span>
              <div className="mode-switch ab-modes">
                {AB_MODES.map((m) => (
                  <button
                    key={m.key}
                    className={`mode-btn ${ab.mode === m.key ? 'on' : ''}`}
                    title={m.help}
                    onClick={() => startAb(ab.idx, ab.rec, m.key)}
                  >
                    {tr(m.label)}
                  </button>
                ))}
              </div>
              <button className="btn sm ab-stop" onClick={stopAb}>{ab.step === 'done' ? tr('关闭') : tr('停止')}</button>
            </div>
          )}
          {segs.length === 0 && (
            <div className="empty">
              <div className="empty-title">{tr('没有解析到英文句子')}</div>
              <div className="empty-hint">{tr('这个素材里可能没有英文内容，换一个文件试试。')}</div>
            </div>
          )}
        </div>
      </div>

      <PlayerPanel />

      {segMenu && (
        <>
          <div className="menu-mask" onClick={() => setSegMenu(null)} />
          <div className="seg-menu" style={{ left: Math.max(8, segMenu.x), top: segMenu.y }}>
            {!isWeb && (
              <>
                <button className="seg-menu-ai" onClick={() => { setExplainIdx(segMenu.idx); setSegMenu(null); }}>{tr('AI 讲解')}</button>
                <div className="seg-menu-sep" />
              </>
            )}
            <button onClick={() => startInlineEdit(segMenu.idx)}>{tr('编辑')}</button>
            <button onClick={() => openSplit(segMenu.idx)}>{tr('拆分')}</button>
            <button onClick={() => openMerge(segMenu.idx)}>{tr('合并')}</button>
            <button className="danger" onClick={() => deleteSeg(segMenu.idx)}>{tr('删除')}</button>
          </div>
        </>
      )}

      {retellOpen && doc && <RetellPanel doc={doc} startIdx={currentIdx || 0} onClose={() => setRetellOpen(false)} />}

      {explainIdx != null && segs[explainIdx] && (
        <ExplainDrawer
          seg={segs[explainIdx]}
          prev={explainIdx > 0 ? segs[explainIdx - 1].text : ''}
          next={explainIdx < segs.length - 1 ? segs[explainIdx + 1].text : ''}
          title={doc && doc.title}
          onClose={() => setExplainIdx(null)}
        />
      )}

      {splitModal && (() => {
        const seg = useStore.getState().doc.segments[splitModal.idx];
        const words = String(seg.text).trim().split(/\s+/);
        const a = words.slice(0, splitModal.splitAt).join(' ');
        const b = words.slice(splitModal.splitAt).join(' ');
        return (
          <div className="modal-mask" onClick={() => setSplitModal(null)}>
            <div className="modal split-modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-title">{tr('拆分第 {a} 句', { a: splitModal.idx + 1 })}</div>
              <div className="modal-hint">{tr('点一下某个词，表示在这个词后面切开；也可以直接一键从中间拆。')}</div>
              <div className="split-words">
                {words.map((w, k) => (
                  <button
                    key={k}
                    className={`split-chip ${k + 1 === splitModal.splitAt ? 'cut' : ''}`}
                    onClick={() => setSplitModal((m) => ({ ...m, splitAt: k + 1 }))}
                  >{w}</button>
                ))}
              </div>
              <div className="split-preview">
                <div><span>{tr('前一句')}</span>{a || tr('（空）')}</div>
                <div><span>{tr('后一句')}</span>{b || tr('（空）')}</div>
              </div>
              <div className="modal-foot">
                <button className="btn" onClick={() => setSplitModal(null)}>{tr('取消')}</button>
                <button className="btn" onClick={() => applySplit(true)}>{tr('一键拆分')}</button>
                <button className="btn primary" onClick={() => applySplit(false)}>{tr('按选中位置拆分')}</button>
              </div>
            </div>
          </div>
        );
      })()}

      {mergeModal && (() => {
        const segs = useStore.getState().doc.segments;
        const max = Math.min(5, segs.length - mergeModal.idx - 1);
        return (
          <div className="modal-mask" onClick={() => setMergeModal(null)}>
            <div className="modal merge-modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-title">{tr('合并第 {a} 句', { a: mergeModal.idx + 1 })}</div>
              <div className="modal-hint">{tr('默认勾选下一句；继续往后勾会连同中间的句子一起合并。')}</div>
              <div className="merge-list">
                {Array.from({ length: max }, (_, k) => {
                  const j = k + 1;
                  const cand = segs[mergeModal.idx + j];
                  return (
                    <button key={j} className={`merge-item ${j <= mergeModal.count ? 'on' : ''}`} onClick={() => toggleMergeCount(j)}>
                      <span className="merge-check">{j <= mergeModal.count ? '✓' : ''}</span>
                      <span className="merge-idx">{mergeModal.idx + j + 1}</span>
                      <span className="merge-text">{cand.text}</span>
                    </button>
                  );
                })}
              </div>
              <div className="modal-foot">
                <button className="btn" onClick={() => setMergeModal(null)}>{tr('取消')}</button>
                <button className="btn primary" disabled={mergeModal.count < 1} onClick={applyMerge}>
                  {tr('合并 {a} 句', { a: mergeModal.count + 1 })}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {clipModal && (() => {
        const n = doc.segments.length;
        const a = Math.max(1, Math.min(n, clipModal.from || 1));
        const b = Math.max(1, Math.min(n, clipModal.to || 1));
        const lo = Math.min(a, b) - 1;
        const hi = Math.max(a, b) - 1;
        const s0 = doc.segments[lo];
        const s1 = doc.segments[hi];
        const timed = doc.playbackPath && doc.hasTiming;
        const all = lo === 0 && hi === n - 1;
        return (
          <div className="modal-mask" onClick={() => setClipModal(null)}>
            <div className="modal clip-modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-title">{tr('截取一段另存为新素材')}</div>
              <div className="modal-hint">{tr('原素材不变；新素材只带这几句和对应音频，跟读记录从零开始。')}</div>
              <div className="clip-row">
                {tr('从第')}
                <input type="number" className="clip-from" min={1} max={n} value={clipModal.from} onChange={(e) => setClipModal({ ...clipModal, from: parseInt(e.target.value, 10) || 1 })} />
                {tr('句到第')}
                <input type="number" className="clip-to" min={1} max={n} value={clipModal.to} onChange={(e) => setClipModal({ ...clipModal, to: parseInt(e.target.value, 10) || 1 })} />
                {tr('句（共 {a} 句）', { a: n })}
              </div>
              <div className="clip-preview">
                <div>共 {hi - lo + 1} 句{timed && typeof s0.start === 'number' ? tr('，约 {a} 秒', { a: Math.round(s1.end - s0.start) }) : ''}</div>
                <div className="clip-first">「{s0.text.slice(0, 60)}」</div>
                {hi > lo && <div className="clip-last">…「{s1.text.slice(0, 60)}」</div>}
              </div>
              <div className="modal-foot">
                <button className="btn" onClick={() => setClipModal(null)}>{tr('取消')}</button>
                <button
                  className="btn primary clip-save"
                  disabled={all || clipModal.saving}
                  title={all ? tr('选了全部句子，不用另存') : ''}
                  onClick={async () => {
                    setClipModal({ ...clipModal, saving: true });
                    try {
                      await useStore.getState().clipDoc(lo, hi);
                      setClipModal(null);
                    } catch (e) {
                      notify(e.message || tr('截取失败'), 'error');
                      setClipModal((m) => m && { ...m, saving: false });
                    }
                  }}
                >
                  {clipModal.saving ? tr('正在截取…') : tr('另存为新素材')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {wordPop && (
        <div className="word-pop" ref={popRef} style={{ left: wordPop.x, top: wordPop.y }}>
          <div className="word-pop-head">
            <b>{wordPop.word}</b>
            {wordPop.detail && wordPop.detail.phonetic ? <span className="word-pop-ph">{wordPop.detail.phonetic}</span> : null}
            <button className="icon-btn" title={tr('发音')} onClick={speakPopWord}><IconVolume size={13} /></button>
            <button className="word-pop-add" onClick={addPopWord} disabled={wordPop.added}>
              {wordPop.added ? tr('已加入') : tr('加入生词库')}
            </button>
            <button className="icon-btn" title={tr('关闭')} onClick={() => setWordPop(null)}><IconClose size={13} /></button>
          </div>
          <div className="word-pop-body">
            {!wordPop.detail ? tr('查词中…') : (wordPop.detail.zh || (wordPop.detail.defs || [])[0] || tr('没查到释义'))}
          </div>
        </div>
      )}
      {historyIdx != null && segs[historyIdx] ? (
        <HistoryPanel docId={doc.id} seg={segs[historyIdx]} onClose={() => setHistoryIdx(null)} />
      ) : null}
    </div>
  );
}
