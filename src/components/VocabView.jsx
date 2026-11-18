import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.js';
import {
  IconPlay, IconCheck, IconClose, IconNext, IconShuffle,
  IconDownload, IconUpload, IconSearch, IconTrash, IconEye, IconVolume,
} from './Icons.jsx';
import { wordDiff } from '../lib/utils.js';
import * as player from '../lib/player.js';
import { QUIZ_TYPES, buildQuestion, pickType } from '../lib/quiz.js';
import ChoiceCard from './quiz/ChoiceCard.jsx';
import MistakesView from './MistakesView.jsx';
import MyWordsView from './MyWordsView.jsx';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

const api = getPlatform();

const DEFAULT_KEYS = {
  replay: '1', meaning: '0', hint: '2', next: 'ArrowRight',
  known: 'ArrowUp', unknown: 'ArrowDown', tooEasy: '6', rewrite: '9',
};
const DEFAULT_COLS = [34, 146, 104, 264, 118, 77];

const ORDERS = [
  { key: 'due', label: '今日到期 + 新词（推荐）' },
  { key: 'shuffle', label: '随机' },
  { key: 'az', label: '字母顺序 A–Z' },
  { key: 'addedDesc', label: '加入时间（新→旧）' },
  { key: 'addedAsc', label: '加入时间（旧→新）' },
  { key: 'reviewedDesc', label: '上次复习时间（新→旧）' },
  { key: 'familiarityDesc', label: '熟悉程度（错得多→少）' },
];

const LIB_SORTS = [
  { key: 'az', label: 'A–Z 正序' },
  { key: 'za', label: 'A–Z 倒序' },
  { key: 'addedDesc', label: '加入时间 新→旧' },
  { key: 'addedAsc', label: '加入时间 旧→新' },
  { key: 'reviewedDesc', label: '上次复习 新→旧' },
  { key: 'reviewedAsc', label: '上次复习 旧→新' },
  { key: 'familiarityAsc', label: '熟悉程度 低→高' },
  { key: 'familiarityDesc', label: '熟悉程度 高→低' },
];

function matchKey(e, key) {
  if (!key) return false;
  const k = String(key).toLowerCase();
  if (e.key && e.key.toLowerCase() === k) return true;
  if (e.code && e.code.toLowerCase() === k) return true;
  return false;
}

function shuffle(a) {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

function sortWords(list, key) {
  const by = (f) => (a, b) => String(f(a) || '').localeCompare(String(f(b) || '')) || 0;
  const ts = (f) => (a, b) => String(f(a) || '').localeCompare(String(f(b) || ''));
  switch (key) {
    case 'az': return list.sort(by((x) => x.word));
    case 'za': return list.sort(by((x) => x.word)).reverse();
    case 'addedAsc': return list.sort(ts((x) => x.createdAt));
    case 'addedDesc': return list.sort(ts((x) => x.createdAt)).reverse();
    case 'reviewedDesc': return list.sort(ts((x) => x.lastSeenAt)).reverse();
    case 'reviewedAsc': return list.sort(ts((x) => x.lastSeenAt));
    case 'familiarityAsc': return list.sort((a, b) => (a.wrong || 0) - (b.wrong || 0));
    case 'familiarityDesc': return list.sort((a, b) => (b.wrong || 0) - (a.wrong || 0));
    default: return shuffle(list);
  }
}

export default function VocabView() {
  const settings = useStore((s) => s.settings);
  const notify = useStore((s) => s.notify);

  const [tab, setTab] = useState('study'); // study | library
  const [bank, setBank] = useState({});
  const [order, setOrder] = useState('due');
  const [srsInfo, setSrsInfo] = useState(null); // 2.3.1 今日待复习 / 剩余新词
  const [question, setQuestion] = useState(null); // 2.3.2 当前选择题（null = 走原来的认词 + 拼写）
  const [quizLoading, setQuizLoading] = useState(false);
  const [goal, setGoal] = useState(10);
  const [session, setSession] = useState([]);
  const [pos, setPos] = useState(0);
  const [phase, setPhase] = useState('ask'); // ask | spell | reveal
  const [input, setInput] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [result, setResult] = useState(null);
  const [stats, setStats] = useState({ known: 0, unknown: 0, correct: 0, wrong: 0 });
  const [progress, setProgress] = useState(0);
  const [finished, setFinished] = useState(false);
  const [detail, setDetail] = useState(null);
  const [askDetail, setAskDetail] = useState(null);
  const [askShowDef, setAskShowDef] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [rate, setRate] = useState(1);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  // 生词本
  const [mask, setMask] = useState('none'); // none | word | meaning
  const [libSort, setLibSort] = useState('az');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState([]);
  const [revealed, setRevealed] = useState({});
  const [libDetails, setLibDetails] = useState({});
  const [exportFormat, setExportFormat] = useState('csv');
  const [exportAudio, setExportAudio] = useState(false); // 2.3.4 Anki 导出可选带发音
  const [exportOpen, setExportOpen] = useState(false);
  const [exportPhonetic, setExportPhonetic] = useState(false);
  const [exportMeaning, setExportMeaning] = useState(true);
  const [exportPath, setExportPath] = useState('');
  const [exportTask, setExportTask] = useState({ running: false, percent: 0 });
  const [importTask, setImportTask] = useState({ running: false, percent: 0 });
  const [exportError, setExportError] = useState('');
  const [libKind, setLibKind] = useState('all');
  const [cols, setCols] = useState(DEFAULT_COLS);
  const [zhTip, setZhTip] = useState('');
  // 1.2.1 词源：bank = 我的生词库；其余是考试词表的 tag（cet4、ielts…）
  const [source, setSource] = useState('bank');
  const [studyKind, setStudyKind] = useState('word'); // Q14：单词和整句 / 短语表达分开复习
  const [lists, setLists] = useState([]);
  const [listProgress, setListProgress] = useState(null);

  const keys = {
    ...DEFAULT_KEYS,
    ...((settings && settings.hotkeys && settings.hotkeys.vocab) || {}),
  };
  const wrongLimit = Math.max(1, parseInt(settings && settings.spellWrongLimit, 10) || 1);
  const allWordsMode = Number(settings && settings.vocabPageSize) === 0;
  const pageSize = allWordsMode ? 999999 : Math.max(5, parseInt(settings && settings.vocabPageSize, 10) || 20);

  useEffect(() => {
    if (settings) setRate(settings.rate || 1);
  }, [settings && settings.rate]);

  useEffect(() => { reload(); }, []);
  useEffect(() => {
    if (api.wordlists) api.wordlists().then((l) => setLists(l || [])).catch(() => {});
  }, []);
  useEffect(() => {
    if (finished && api.srsStats) api.srsStats().then(setSrsInfo).catch(() => {});
  }, [finished]);
  useEffect(() => {
    if (source === 'bank' || !api.wordlistProgress) { setListProgress(null); return; }
    api.wordlistProgress(source).then(setListProgress).catch(() => setListProgress(null));
  }, [source, bank, finished]);
  // 切换音标体系后清掉本地释义缓存，重新按新音标取
  useEffect(() => { setLibDetails({}); }, [settings && settings.phoneticStyle]);
  // 常驻挂载后，切回生词库/切回本页时要重新拉一次，否则会显示旧列表
  useEffect(() => {
    if (tab === 'library' || tab === 'mywords') reload();
  }, [tab]);
  useEffect(() => useStore.subscribe((st, prev) => {
    if (st.view === 'vocab' && prev.view !== 'vocab' && tab === 'library') reload();
  }), [tab]);

  async function reload() {
    try {
      const b = await api.vocabList();
      setBank(b || {});
    } catch (_) { setBank({}); }
    if (api.srsStats) api.srsStats().then(setSrsInfo).catch(() => {});
  }

  const bankList = useMemo(() => Object.values(bank || {}), [bank]);

  function storeVoice() {
    const s = useStore.getState().settings || {};
    return s.voice === 'original' ? (s.lastVoice || 'en-GB-SoniaNeural') : s.voice;
  }

  async function playWord(word) {
    if (!word || useStore.getState().view !== 'vocab') return;
    try {
      const r = await api.ttsOne({ text: word, voice: storeVoice(), rate });
      player.play({ src: api.mediaUrl(r.file) });
    } catch (e) {
      notify(tr('配音失败：') + (e.message || ''), 'error');
    }
  }

  async function playExample(text) {
    if (!text) return;
    try {
      const r = await api.ttsOne({ text, voice: storeVoice(), rate });
      player.play({ src: api.mediaUrl(r.file) });
    } catch (e) {
      notify(tr('例句配音失败：') + (e.message || ''), 'error');
    }
  }

  async function ensureDetail(word) {
    if (libDetails[word]) return libDetails[word];
    setLoadingDetail(true);
    try {
      const d = await api.vocabDetail({ word });
      setLibDetails((m) => ({ ...m, [word]: d }));
      return d;
    } catch (_) {
      return null;
    } finally { setLoadingDetail(false); }
  }

  // ---------------------------------------------------------------- 背诵
  const cur = session[pos] || null;
  const qkey = cur ? cur.word : '';

  useEffect(() => {
    if (!cur) return;
    setPhase('ask');
    setInput('');
    setAttempts(0);
    setResult(null);
    setDetail(null);
    setAskDetail(null);
    setAskShowDef(false);
    setTimeout(() => inputRef.current && inputRef.current.focus(), 60);
    // 「认识 / 不认识」那一步先取一个中文意思，遮挡着展示
    const cached = libDetails[cur.word];
    if (cached) setAskDetail(cached);
    api.vocabDetail({ word: cur.word })
      .then((d) => {
        if (useStore.getState().view === 'vocab') {
          setAskDetail(d);
          setLibDetails((m) => ({ ...m, [cur.word]: d }));
        }
      })
      .catch(() => {});
    if (!(settings && settings.autoSpeakVocab)) return;
    const t = setTimeout(() => playWord(cur.word), 320);
    return () => clearTimeout(t);
  }, [qkey, pos, settings && settings.autoSpeakVocab]);

  // 2.3.2：每换一个词按题型出题；出不了题（没有例句、干扰项不够）就退回认词 + 拼写
  const quizType = (settings && settings.quizType) || 'spell';
  useEffect(() => {
    setQuestion(null);
    if (!cur || quizType === 'spell') return;
    let alive = true;
    setQuizLoading(true);
    (async () => {
      try {
        // 出题只用本地数据（生词本 + ECDICT），不等联网查词
        const pool = await api.quizDistractors(cur.word, 3).catch(() => null);
        if (!alive) return;
        const zh = cur.zh || (pool && pool.zh) || '';
        const sentence = cur.sentence || '';
        const kind = pickType(quizType, { hasSentence: !!sentence, hasZh: !!zh });
        const q = kind === 'spell' || !pool ? null : buildQuestion({ word: cur.word, zh, sentence, forms: pool.forms }, kind, pool.distractors);
        setQuestion(q);
      } finally {
        if (alive) setQuizLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [qkey, pos, quizType]);

  function onQuizPick(correct, picked) {
    // 选择题：答对记 Good，答错记 Again
    openAnswer(correct ? 'correct' : 'unknown', { quiz: true, picked: (picked && picked.label) || '' });
  }

  async function buildSession() {
    const size = Math.max(1, Math.min(9999, parseInt(goal, 10) || 10));
    let list;
    if (source !== 'bank') {
      // 按考试词表学：先复习这个词表里到期的词，再补还没学过的新词（常用词在前，受每日新词配额限制）
      const due = await api.srsDue({ limit: size, tag: source, kind: studyKind }).catch(() => ({ words: [], newLeft: size }));
      const reviews = (due.words || []).filter((w) => w.fsrs);
      const room = Math.min(size - reviews.length, due.newLeft == null ? size : due.newLeft);
      const fresh = room > 0 ? await api.wordlistFresh(source, room).catch(() => []) : [];
      list = [...reviews, ...fresh.map((word) => ({ word, source: 'wordlist:' + source }))];
      if (!list.length) {
        notify(due.newLeft === 0 ? tr('今天的新词配额用完了，到期的词也复习完了。可以在设置里调高每天新词数') : tr('这个词表今天没有要背的词了'), 'info');
        return;
      }
    } else if (order === 'due') {
      // 2.3.1：今日到期的词（按到期时间）+ 新词配额
      const due = await api.srsDue({ limit: size, kind: studyKind }).catch(() => null);
      list = (due && due.words) || [];
      if (!list.length) {
        notify(studyKind === 'phrase' ? tr('今天没有要复习的整句表达') : bankList.length ? tr('今天到期的词都复习完了，新词配额也用完了。想多背可以把「背的顺序」换成随机') : tr('生词库还是空的，可以先去听写，或从文件导入生词'), 'info');
        return;
      }
    } else {
      const pool = bankList.filter((x) => studyKind === 'all' || (studyKind === 'phrase') === /\s/.test(String(x.word || '').trim()));
      if (!pool.length) { notify(bankList.length ? tr('这一类里还没有内容：单词和整句表达是分开复习的，可以在「复习内容」里切换') : tr('生词库还是空的，可以先去听写，或从文件导入生词'), 'info'); return; }
      list = sortWords(pool.map((x) => ({ ...x })), order);
    }
    setSession(list.slice(0, size));
    setPos(0);
    setPhase('ask');
    setInput('');
    setAttempts(0);
    setResult(null);
    setDetail(null);
    setStats({ known: 0, unknown: 0, correct: 0, wrong: 0 });
    setProgress(0);
    setFinished(false);
    // 预热前几个词的中文释义，避免第一屏一直显示「查词中」
    list.slice(0, 3).forEach((w) => {
      api.vocabDetail({ word: w.word })
        .then((d) => setLibDetails((m) => (m[w.word] ? m : { ...m, [w.word]: d })))
        .catch(() => {});
    });
  }

  /** 2.3.3 错题本 */
  function logMistake(view, answer, d) {
    if (!api.mistakesAdd || !cur) return;
    api.mistakesAdd({ kind: 'word', target: cur.word, answer, zh: (d && d.zh) || '', source: { view } }).catch(() => {});
  }

  async function openAnswer(reason, meta = {}) {
    setPhase('reveal');
    setResult(reason === 'correct' ? { ok: true, ...meta } : { ok: false, reason, ...meta });
    // FSRS 评级：不认识 → again，认识但拼错 → hard，拼对 → good（之后还可以改判为 easy）
    const rating = reason === 'unknown' ? 'again' : reason === 'wrong' ? 'hard' : 'good';
    const d = await ensureDetail(cur.word);
    setDetail(d);
    // 从词表来的新词：第一次作答时带上中文和来源，进生词本后能直接显示
    const extra = { rating, ...(cur.source ? { zh: (d && d.zh) || '', source: cur.source } : {}) };
    if (reason === 'unknown') {
      setStats((s) => ({ ...s, unknown: s.unknown + 1 }));
      api.vocabMark({ word: cur.word, wrong: 1, seen: 1, ...extra }).catch(() => {});
      // 选择题选错才算错题；自己点「不认识」不算
      if (meta.quiz) logMistake('quiz', meta.picked || '', d);
    } else if (reason === 'wrong') {
      setStats((s) => ({ ...s, wrong: s.wrong + 1 }));
      api.vocabMark({ word: cur.word, wrong: 1, seen: 1, ...extra }).catch(() => {});
      logMistake('vocab', input, d);
    } else {
      setStats((s) => ({ ...s, correct: s.correct + 1 }));
      api.vocabMark({ word: cur.word, correct: 1, seen: 1, ...extra }).catch(() => {});
    }
    setProgress((p) => p + 1);
  }

  function markKnown() {
    if (!cur) return;
    setPhase('spell');
    setStats((s) => ({ ...s, known: s.known + 1 }));
    setTimeout(() => inputRef.current && inputRef.current.focus(), 30);
  }

  function submitSpell() {
    if (!cur || phase !== 'spell') return;
    const d = wordDiff(cur.word, input);
    if (d.ratio === 1) { openAnswer('correct'); return; }
    const n = attempts + 1;
    setAttempts(n);
    if (n >= wrongLimit) openAnswer('wrong');
    else { /* 剩余次数在输入框上方常驻显示，不再弹提示 */ }
  }

  function nextWord() {
    if (pos + 1 >= session.length) setFinished(true);
    else setPos(pos + 1);
  }

  /** 拼对后觉得太简单：改判为 Easy，下次隔更久才出现（不删除） */
  async function markEasy() {
    if (!cur || !result || !result.ok || result.easy) return;
    await api.srsRegrade({ word: cur.word, rating: 'easy' }).catch(() => {});
    setResult((r) => ({ ...r, easy: true }));
    notify(tr('已标为简单，会隔更久再出现'), 'info');
  }

  async function deleteCurrent() {
    await api.vocabRemove(cur.word).catch(() => {});
    await reload();
    notify(tr('已从生词库移除，这个单词以后不会再出现'), 'info');
    nextWord();
  }

  function cancelSession() {
    setSession([]);
    setFinished(false);
    setProgress(0);
    setPos(0);
    setPhase('ask');
    setInput('');
    setAttempts(0);
    setResult(null);
    setDetail(null);
    setStats({ known: 0, unknown: 0, correct: 0, wrong: 0 });
  }

  // 快捷键：「认识/不认识」阶段只认这两个键 + 重听/提示；中文键在这一步失效
  useEffect(() => {
    function onKey(e) {
      if (useStore.getState().view !== 'vocab') return;
      if (!cur || finished) return;
      if (phase === 'ask' && (question || quizLoading)) return; // 选择题自己处理 1–4 键
      if (phase === 'ask') {
        if (matchKey(e, keys.replay)) { e.preventDefault(); playWord(cur.word); }
        else if (matchKey(e, keys.hint)) { e.preventDefault(); setAskShowDef((v) => !v); }
        else if (matchKey(e, keys.known)) { e.preventDefault(); markKnown(); }
        else if (matchKey(e, keys.unknown)) { e.preventDefault(); openAnswer('unknown'); }
        return;
      }
      if (matchKey(e, keys.replay)) { e.preventDefault(); playWord(cur.word); }
      else if (matchKey(e, keys.meaning) && phase !== 'reveal') {
        e.preventDefault();
        setAttempts(wrongLimit);
        openAnswer('unknown');
      } else if (matchKey(e, keys.hint) && phase === 'spell') {
        e.preventDefault();
        notify(tr('提示：{a} 开头，共 {b} 个字母', { a: cur.word[0].toUpperCase(), b: cur.word.length }), 'info');
      } else if (matchKey(e, keys.next) && phase === 'reveal') {
        e.preventDefault(); nextWord();
      } else if (matchKey(e, keys.tooEasy) && phase === 'reveal' && result && result.ok) {
        e.preventDefault(); markEasy();
      } else if (matchKey(e, keys.rewrite) && phase === 'reveal') {
        e.preventDefault();
        setPhase('spell'); setInput('');
        setTimeout(() => inputRef.current && inputRef.current.focus(), 30);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cur, phase, finished, result, question, quizLoading, keys.replay, keys.meaning, keys.hint, keys.next, keys.tooEasy, keys.rewrite, keys.known, keys.unknown, wrongLimit, rate, detail]);

  useEffect(() => {
    if (!api.onVocabEnrichProgress) return undefined;
    return api.onVocabEnrichProgress((p) => {
      if (!p) return;
      setImportTask((t) => (t.running ? { ...t, percent: Math.max(t.percent, 15 + Math.round(0.8 * (p.percent || 0))) } : t));
    });
  }, []);

  useEffect(() => {
    if (!api.onVocabExportProgress) return undefined;
    return api.onVocabExportProgress((p) => {
      if (!p) return;
      const percent = Math.max(0, Math.min(100, p.percent || 0));
      // 到 100% 就结束「导出中」状态（不依赖发起导出的那次调用回来，免得按钮一直卡在进度条）
      setExportTask((t) => ({ ...t, running: percent < 100, percent }));
    });
  }, []);

  // ---------------------------------------------------------------- 生词本
  const libList = useMemo(() => {
    let list = bankList.map((x) => ({
      ...x,
      zh: (libDetails[x.word] && libDetails[x.word].zh) || x.zh || '',
    }));
    if (libKind === 'word') list = list.filter((x) => !/\s/.test(String(x.word || '').trim()));
    else if (libKind === 'phrase') list = list.filter((x) => /\s/.test(String(x.word || '').trim()));
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((x) => x.word.toLowerCase().includes(q));
    }
    return sortWords(list, libSort);
  }, [bankList, libSort, search, libDetails, libKind]);

  const pageCount = Math.max(1, Math.ceil(libList.length / pageSize));

  useEffect(() => { if (page > pageCount) setPage(pageCount); }, [pageCount]);

  // 只给当前页前 12 个词补词典数据，避免一次打太多请求
  useEffect(() => {
    if (tab !== 'library') return;
    // 整页都补词典数据（并发 4 个，边回来边填，避免出现一排「—」）
    const pageList = libList.slice((page - 1) * pageSize, page * pageSize);
    const todo = pageList.filter((w) => !libDetails[w.word]).map((w) => w.word);
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const word = todo[i++];
        try {
          const d = await api.vocabDetail({ word });
          setLibDetails((m) => (m[word] ? m : { ...m, [word]: d }));
        } catch (_) {}
      }
    };
    for (let k = 0; k < 4; k++) worker();
  }, [tab, page, pageSize, libList]);

  async function importWords() {
    if (importTask.running) return;
    setBusy(true);
    setImportTask({ running: true, percent: 2 });
    try {
      const r = await api.vocabImport();
      if (!r || r.canceled) { setImportTask({ running: false, percent: 0 }); return; }
      const all = r.words || [];
      const newWords = all.filter((w) => !bank[w]);
      const needEnrich = all.filter((w) => !bank[w] || !bank[w].zh || !bank[w].phonetic);
      setImportTask({ running: true, percent: 8 });
      if (newWords.length) await api.vocabAddMany({ words: newWords, meanings: r.meanings || null });
      setImportTask({ running: true, percent: 15 });
      await reload();
      if (needEnrich.length) {
        await api.vocabEnrich({ words: needEnrich });
      }
      await reload();
      setImportTask({ running: true, percent: 100 });
      notify(tr('已从文件导入 {a} 个新单词，音标和中文意思已补全', { a: newWords.length }), 'info');
      setTimeout(() => setImportTask({ running: false, percent: 0 }), 1500);
    } catch (e) {
      setImportTask({ running: false, percent: 0 });
      notify(tr('导入失败：') + (e.message || ''), 'error');
    } finally { setBusy(false); }
  }

  function toggleSelect(word) {
    setSelected((s) => (s.includes(word) ? s.filter((x) => x !== word) : [...s, word]));
  }

  function pageWords() {
    return libList.slice((page - 1) * pageSize, page * pageSize).map((x) => x.word);
  }

  function toggleAllOnPage() {
    // 表头全选 = 当前筛选下的全部词（不只是这一页），避免分页时误以为全删了
    const words = libList.map((x) => x.word);
    const all = words.every((w) => selected.includes(w));
    setSelected((s) => (all ? s.filter((w) => !words.includes(w)) : [...new Set([...s, ...words])]));
  }

  // 列宽拖拽（像 Excel 一样拉表头右边缘）
  function startResize(i, e) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = cols[i];
    const move = (ev) => {
      const w = Math.max(70, Math.min(640, startW + ev.clientX - startX));
      setCols((c) => { const n = [...c]; n[i] = Math.round(w); return n; });
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  async function removeSelected() {
    if (!selected.length) return;
    const n = selected.length;
    const left = libList.length - n;
    const nextPageCount = Math.max(1, Math.ceil(left / pageSize));
    try { await api.vocabRemoveMany(selected); } catch (_) {}
    setSelected([]);
    await reload();
    setPage((p) => Math.min(p, nextPageCount)); // 一次删除、页码一次性收拢，避免表格连续抽动
    notify(tr('已删除 {a} 个生词', { a: n }), 'info');
  }

  async function openExport() {
    setExportError('');
    setExportOpen(true);
    if (!exportPath) {
      try {
        const info = await api.vocabExportInfo();
        setExportPath((info && info.dir) || '');
      } catch (_) {}
    }
  }

  async function pickExportDir() {
    setExportError('');
    try {
      const r = await api.chooseDir({ defaultPath: exportPath });
      if (r && r.ok) setExportPath(r.path);
    } catch (e) {
      setExportError(tr('选择目录失败：') + (e.message || ''));
    }
  }

  async function startExport() {
    if (!exportPath.trim()) { setExportError(tr('请填写或选择导出目录')); return; }
    if (exportTask.running) return;
    setExportError('');
    setExportOpen(false);
    setExportTask({ running: true, percent: 2 });
    try {
      const rows = libList.map((x) => ({ word: x.word, zh: x.zh || '', phonetic: x.phonetic || '', sentence: x.sentence || '', senZh: x.senZh || '' }));
      const r = await api.vocabExport({
        format: exportFormat,
        rows,
        fields: { phonetic: exportPhonetic, meaning: exportMeaning, audio: exportFormat === 'anki' && exportAudio },
        targetPath: exportPath.trim(),
      });
      if (r && r.ok) {
        setExportTask({ running: false, percent: 100 });
        notify(
          r.mediaDir
            ? tr('已导出 {a} 个单词（{b} 个发音）：{c}。在 Anki 里「文件 → 导入」这个 txt，再把 {d} 里的 mp3 复制到 Anki 的 collection.media 文件夹', { a: r.count, b: r.audioCount, c: r.path, d: r.mediaDir })
            : exportFormat === 'anki'
              ? tr('已导出 {a} 个单词：{b}。在 Anki 里「文件 → 导入」即可', { a: r.count, b: r.path })
              : tr('已导出 {a} 个单词：{b}', { a: r.count, b: r.path }),
          'info',
        );
        setTimeout(() => setExportTask({ running: false, percent: 0 }), 1500);
      } else if (r && r.canceled) {
        setExportTask({ running: false, percent: 0 });
        setExportOpen(true);
        setExportError(tr('已取消导出'));
      } else {
        setExportTask({ running: false, percent: 0 });
        setExportOpen(true);
        setExportError(tr('导出没有完成，请重试'));
      }
    } catch (e) {
      setExportTask({ running: false, percent: 0 });
      setExportOpen(true);
      setExportError(tr('导出失败：') + (e.message || tr('未知错误')));
    }
  }

  // ---------------------------------------------------------------- 渲染
  const accuracy = (stats.correct + stats.wrong + stats.unknown)
    ? Math.round((stats.correct / (stats.correct + stats.wrong + stats.unknown)) * 100)
    : 0;

  return (
    <div className="vocab-page">
      <div className="spell-head vocab-head">
        <div className="seg-tabs">
          <button className={`seg-tab ${tab === 'study' ? 'active' : ''}`} onClick={() => setTab('study')}>{tr('背单词')}</button>
          <button className={`seg-tab ${tab === 'library' ? 'active' : ''}`} onClick={() => setTab('library')}>
            {tr('生词库（{a}）', { a: bankList.length })}
          </button>
          <button className={`seg-tab mistakes-tab ${tab === 'mistakes' ? 'active' : ''}`} onClick={() => setTab('mistakes')}>
            {tr('错题本')}
          </button>
          <button className={`seg-tab mywords-tab ${tab === 'mywords' ? 'active' : ''}`} onClick={() => setTab('mywords')}>
            {tr('我的难词')}
          </button>
        </div>
        <div className="spell-head-right">
          <button
            className={`btn sm vocab-import-btn ${importTask.running ? 'running' : ''}`}
            onClick={importWords}
            disabled={busy}
            title={importTask.running ? tr('正在导入并补全音标/释义，全部完成后才算导入完成') : tr('从文件导入生词')}
          >
            {importTask.running ? (
              <>
                <span className="vocab-import-fill" style={{ width: `${importTask.percent}%` }} />
                <span className="vocab-import-label">{tr('导入中 {a}%', { a: importTask.percent })}</span>
              </>
            ) : (
              <><IconUpload size={12} /> {tr('从文件导入生词')}</>
            )}
          </button>
          <button
            className={`btn sm vocab-export-btn ${exportTask.running ? 'running' : ''}`}
            onClick={openExport}
            disabled={!libList.length || exportTask.running}
            title={exportTask.running ? tr('正在后台导出，不影响使用其他功能') : tr('导出单词本')}
          >
            {exportTask.running ? (
              <>
                <span className="vocab-export-fill" style={{ width: `${exportTask.percent}%` }} />
                <span className="vocab-export-label">{tr('导出中 {a}%', { a: exportTask.percent })}</span>
              </>
            ) : (
              <><IconDownload size={12} /> {tr('导出单词本')}</>
            )}
          </button>
        </div>
      </div>

      {tab === 'mywords' ? (
        <MyWordsView bank={bank} voice={storeVoice()} rate={rate} onAdded={reload} />
      ) : tab === 'mistakes' ? (
        <MistakesView voice={storeVoice()} rate={rate} />
      ) : tab === 'study' ? (
        <>
          <div className="vocab-bar">
            <span className="ctrl-label">{tr('词表来源')}</span>
            <select className="mini-select wordlist-select" value={source} onChange={(e) => setSource(e.target.value)} title={tr('背自己的生词库，或者按考试词表学新词')}>
              <option value="bank">{tr('我的生词库（{a}）', { a: bankList.length })}</option>
              {lists.filter((l) => l.count).map((l) => (
                <option key={l.tag} value={l.tag}>{l.name}（{l.count}）</option>
              ))}
            </select>
            <span className="ctrl-label">{tr('复习内容')}</span>
            <select className="mini-select kind-select" value={studyKind} onChange={(e) => setStudyKind(e.target.value)} title={tr('单词和整句 / 短语表达分开复习；整句表达来自「更地道的说法」等手动加入的内容')}>
              <option value="word">{tr('单词')}</option>
              <option value="phrase">{tr('整句 / 短语表达（{a}）', { a: bankList.filter((x) => /\s/.test(String(x.word || '').trim())).length })}</option>
              <option value="all">{tr('单词 + 表达')}</option>
            </select>
            <span className="ctrl-label">{tr('背的顺序')}</span>
            <select className="mini-select order-select" value={order} onChange={(e) => setOrder(e.target.value)} disabled={source !== 'bank'} title={source !== 'bank' ? tr('按词表学新词时按词频从常用到少用') : ''}>
              {ORDERS.map((o) => <option key={o.key} value={o.key}>{tr(o.label)}</option>)}
            </select>
            <span className="ctrl-label">{tr('题型')}</span>
            <select
              className="mini-select quiz-type-select"
              value={quizType}
              onChange={(e) => useStore.getState().patchSettings({ quizType: e.target.value }).catch(() => {})}
              title={tr('认词 + 拼写是原来的玩法；选择题用数字键 1–4 作答')}
            >
              {QUIZ_TYPES.map((t) => <option key={t.key} value={t.key}>{tr(t.label)}</option>)}
            </select>
            <span className="ctrl-label">{tr('背几个')}</span>
            <input
              className="mini-num"
              type="number" min={1} max={9999}
              value={goal}
              onChange={(e) => setGoal(parseInt(e.target.value, 10) || 1)}
              title={tr('输入这次要背多少个单词')}
            />
            <button className="btn primary sm" onClick={buildSession}>
              <IconShuffle size={12} /> {tr('开始')}
            </button>
            <button className="btn sm" onClick={cancelSession} disabled={!session.length} title={tr('结束这次背单词，回到开始页')}>
              {tr('取消')}
            </button>
            {srsInfo ? (
              <span className="srs-today" title={tr('FSRS 间隔重复：今天到期要复习的词 / 今天还能学的新词')}>
                今日待复习 <b>{srsInfo.dueNow}</b> {tr('· 新词')} <b>{Math.min(srsInfo.newLeft, srsInfo.new)}</b>
              </span>
            ) : null}
            <span className="bar-sep" />
            <button
              className={`toggle ${settings && settings.autoSpeakVocab ? 'on' : ''}`}
              onClick={() => useStore.getState().patchSettings({ autoSpeakVocab: !(settings && settings.autoSpeakVocab) }).catch(() => {})}
              title={tr('打开后每换一个词自动播报；关闭时点播放键才读')}
            >
              <IconPlay size={11} /> 自动播报 {settings && settings.autoSpeakVocab ? tr('开') : tr('关')}
            </button>
            <div className="rate-chips small" style={{ marginLeft: 'auto' }}>
              {[0.5, 0.75, 1, 1.25, 1.5].map((r) => (
                <button key={r} className={`rate-chip ${Math.abs(rate - r) < 0.001 ? 'on' : ''}`} onClick={() => setRate(r)}>
                  {r}×
                </button>
              ))}
            </div>
          </div>

          {listProgress ? (
            <div className="wordlist-progress" title={tr('词表收词口径来自 ECDICT，和官方大纲不完全一致')}>
              <span className="wl-name">{(lists.find((l) => l.tag === source) || {}).name}</span>
              <div className="wl-bar">
                <i className="wl-mastered" style={{ width: `${(listProgress.mastered / Math.max(1, listProgress.total)) * 100}%` }} />
                <i className="wl-learning" style={{ width: `${(listProgress.learning / Math.max(1, listProgress.total)) * 100}%` }} />
              </div>
              <span>{tr('已掌握 {a} · 学习中 {b} · 共 {c}', { a: listProgress.mastered, b: listProgress.learning, c: listProgress.total })}</span>
            </div>
          ) : null}

          {finished ? (
            <div className="spell-card vocab-summary">
              <div className="empty-title" style={{ fontSize: 17 }}>{tr('这一轮背完了')}</div>
              <div className="summary-grid">
                <div><div className="stat-num">{session.length}</div><div className="stat-label">{tr('本次目标')}</div></div>
                <div><div className="stat-num" style={{ color: 'var(--green)' }}>{stats.correct}</div><div className="stat-label">{tr('拼对')}</div></div>
                <div><div className="stat-num" style={{ color: 'var(--amber)' }}>{stats.unknown + stats.wrong}</div><div className="stat-label">{tr('不认识 / 拼错')}</div></div>
                <div><div className="stat-num">{accuracy}%</div><div className="stat-label">{tr('正确率')}</div></div>
              </div>
              <div style={{ marginTop: 14, display: 'flex', gap: 8 }}>
                <button className="btn primary" onClick={buildSession}>{tr('再背一轮')}</button>
                <button className="btn" onClick={() => setTab('library')}>{tr('去生词库看看')}</button>
              </div>
            </div>
          ) : !cur ? (
            <div className="spell-card">
              <div className="empty-title" style={{ fontSize: 15 }}>
                {bankList.length ? tr('准备好了就开始') : tr('生词库还是空的')}
              </div>
              <div className="empty-hint">
                {bankList.length
                  ? tr('生词库里有 {a} 个词。选好「背的顺序」和「背几个」，点上面的「开始背」就行。', { a: bankList.length })
                  : tr('可以从文件导入生词（txt / pdf / word / csv），或者在「听写拼写」里拼错几个词，它们会自动进来。')}
              </div>
              <div style={{ marginTop: 16 }} className="inline empty-actions">
                {bankList.length ? (
                  <button className="btn primary" onClick={buildSession}>{tr('开始')}</button>
                ) : (
                  <button className="btn primary" onClick={importWords} disabled={busy}>{tr('从文件导入生词')}</button>
                )}
                <button className="btn" onClick={() => setTab('library')}>{tr('打开生词库')}</button>
              </div>
            </div>
          ) : (
            <div className="spell-card vocab-card">
              <div className="spell-top">
                <span>{tr('第 {a} / {b} 个', { a: pos + 1, b: session.length })}</span>
                <div className="spell-progress"><div style={{ width: `${(progress / Math.max(1, session.length)) * 100}%` }} /></div>
                <span>{tr('已背 {a}', { a: progress })}</span>
                {cur.fsrs ? <span className="tag-srs" title={tr('FSRS 间隔重复：这是一个到期复习的词')}>{tr('复习')}</span> : <span className="tag-srs new" title={tr('第一次学的新词')}>{tr('新词')}</span>}
                {cur.wrong ? <span className="tag-bank">{tr('不认识 {a} 次', { a: cur.wrong })}</span> : null}
              </div>

              {phase === 'ask' && quizType !== 'spell' && (question || quizLoading) ? (
                question ? (
                  <ChoiceCard question={question} onPick={onQuizPick} onPlay={() => playWord(cur.word)} />
                ) : (
                  <div className="quiz-card"><div className="quiz-title">{tr('出题中…')}</div></div>
                )
              ) : (
              <div className={`vocab-ask ${phase === 'ask' ? 'ask' : ''}`}>
                <div className="vocab-ask-row">
                  <button className="spell-btn vocab-play" onClick={() => playWord(cur.word)} title={tr('点一下听发音')}>
                    <IconVolume size={18} />
                  </button>
                  {phase === 'ask' ? (
                    <div className="vocab-peek">
                      <span className={`vocab-peek-text ${askShowDef ? '' : 'masked'}`}>
                        {(askDetail && ((askDetail.defs && askDetail.defs[0]) || askDetail.zh)) || tr('查词中…')}
                      </span>
                      <button
                        className="icon-btn peek-eye"
                        onClick={() => setAskShowDef((v) => !v)}
                        title={askShowDef ? tr('遮住释义') : tr('提示：先看一个中文意思')}
                      >
                        <IconEye size={13} />
                      </button>
                    </div>
                  ) : null}
                </div>
                {phase === 'ask' ? (
                  <>
                    <div className="vocab-ask-title">{tr('你认识这个单词吗？')}</div>
                    <div className="known-split">
                      <button className="known-half known" onClick={markKnown} title={tr('认识，去拼写（{a}）', { a: keys.known })}>
                        {tr('认识')}
                      </button>
                      <button className="known-half unknown" onClick={() => openAnswer('unknown')} title={tr('不认识，直接看释义（{a}）', { a: keys.unknown })}>
                        {tr('不认识')}
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
              )}

              {phase === 'spell' ? (
                <>
                  <div className="vocab-spell-hint">
                    <div>{tr('听发音，把这个单词拼出来')}</div>
                    <div className="wrong-left">{tr('还可以再试 {a} 次', { a: Math.max(0, wrongLimit - attempts) })}</div>
                  </div>
                  <div className="spell-input-row">
                    <input
                      ref={inputRef}
                      className="spell-input"
                      placeholder={tr('输入你听到的单词…')}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') submitSpell(); }}
                    />
                    <button className="btn primary" onClick={submitSpell} disabled={!input.trim()}>{tr('检查')}</button>
                  </div>
                </>
              ) : null}

              {phase === 'reveal' ? (
                <div className="spell-result">
                  {result && result.ok && (
                    <div className="easy-actions">
                      <button className="easy-btn" onClick={markEasy} disabled={result.easy} title={tr('标为简单，隔更久再出现（{a}）', { a: keys.tooEasy })}>
                        {result.easy ? tr('已标为简单') : tr('太简单了！')}
                      </button>
                      <button className="btn ghost sm" onClick={deleteCurrent} title={tr('从生词库移除，以后不再出现')}>
                        {tr('移出生词本')}
                      </button>
                    </div>
                  )}
                  <div className={`result-banner ${result && result.ok ? 'right' : 'wrong'}`}>
                    {result && result.ok ? <IconCheck size={16} /> : <IconClose size={16} />}
                    {result && result.quiz
                      ? (result.ok ? tr('选对了，记住它') : tr('选错了，看看正确答案'))
                      : result && result.ok
                      ? tr('拼写正确，记住它')
                      : (result && result.reason === 'unknown' ? tr('不认识没关系，看看怎么记') : tr('这个词还没拼对，看看怎么记'))}
                  </div>

                  <div className="vocab-word">
                    <span className="vocab-main">{cur.word}</span>
                    {detail && detail.phonetic ? <span className="vocab-ph">{detail.phonetic}</span> : null}
                    <button className="icon-btn" onClick={() => playWord(cur.word)} title={tr('再听一遍单词')}><IconVolume size={14} /></button>
                  </div>

                  <div className="vocab-block">
                    <div className="vocab-label">{tr('词性 + 中文意思')}</div>
                    <div className="vocab-text">
                      {detail && detail.defs && detail.defs.length
                        ? detail.defs.slice(0, 2).map((x, i) => <div key={i}>{x}</div>)
                        : (detail && detail.zh ? detail.zh : (loadingDetail ? tr('查词典中…') : tr('（词典没查到，检查网络）')))}
                    </div>
                  </div>

                  {detail && detail.mnemonic && (
                    <div className="vocab-block">
                      <div className="vocab-label">{tr('联想记忆')}</div>
                      <div className="vocab-text">{detail.mnemonic}</div>
                    </div>
                  )}

                  {detail && detail.family && detail.family.length > 0 && (
                    <div className="vocab-block">
                      <div className="vocab-label">{tr('单词派生')}</div>
                      <div className="word-diff">
                        {detail.family.map((w) => <span className="word-chip ok" key={w}>{w}</span>)}
                      </div>
                    </div>
                  )}

                  {detail && detail.example && (
                    <div className="vocab-block">
                      <div className="vocab-label">{tr('例句')}</div>
                      <div className="vocab-text en">
                        {detail.example}
                        <button className="icon-btn inline-audio" onClick={() => playExample(detail.example)} title={tr('播放例句')}>
                          <IconPlay size={11} />
                        </button>
                      </div>
                      {detail.exampleZh ? <div className="vocab-sub">{detail.exampleZh}</div> : null}
                    </div>
                  )}

                  {detail && detail.sentence && (
                    <div className="vocab-block">
                      <div className="vocab-label">{tr('导入原文')}</div>
                      <div className="vocab-text en">{detail.sentence}</div>
                      {detail.senZh ? <div className="vocab-sub">{detail.senZh}</div> : null}
                    </div>
                  )}

                  <div className="spell-foot">
                    <button
                      className="btn sm"
                      onClick={() => { setPhase('spell'); setInput(''); setTimeout(() => inputRef.current && inputRef.current.focus(), 30); }}
                      title={tr('重写一遍（{a}）', { a: keys.rewrite })}
                    >
                      {tr('重写一遍')}
                    </button>
                    <button className="btn primary sm" onClick={nextWord}>
                      {pos + 1 >= session.length ? tr('完成') : tr('下一个')} <IconNext size={12} />
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="vocab-bar vocab-bar-lib">
            <div className="vocab-search">
              <IconSearch size={12} />
              <input
                placeholder={tr('搜索生词')}
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
            <select className="mini-select" value={libKind} onChange={(e) => { setLibKind(e.target.value); setPage(1); }}>
              <option value="all">{tr('全部内容')}</option>
              <option value="word">{tr('全单词')}</option>
              <option value="phrase">{tr('全短语')}</option>
            </select>
            <select className="mini-select" value={libSort} onChange={(e) => { setLibSort(e.target.value); setPage(1); }}>
              {LIB_SORTS.map((x) => <option key={x.key} value={x.key}>{tr(x.label)}</option>)}
            </select>
            <div className="seg-tabs">
              <button className={`seg-tab ${mask === 'word' ? 'active' : ''}`} onClick={() => setMask('word')}>{tr('遮挡单词')}</button>
              <button className={`seg-tab ${mask === 'meaning' ? 'active' : ''}`} onClick={() => setMask('meaning')}>{tr('遮挡释义')}</button>
              <button className={`seg-tab ${mask === 'none' ? 'active' : ''}`} onClick={() => setMask('none')}>{tr('不遮挡')}</button>
            </div>
            <button className="btn sm" onClick={removeSelected} disabled={!selected.length}>
              <IconTrash size={12} /> {tr('删除')} {selected.length ? `(${selected.length})` : ''}
            </button>
          </div>

          <div className="bank-table">
            <div className="bank-row bank-head" style={{ gridTemplateColumns: cols.map((c) => `${c}px`).join(' ') }}>
              <span className="bank-check">
                <input type="checkbox" checked={pageWords().length > 0 && pageWords().every((w) => selected.includes(w))} onChange={toggleAllOnPage} />
              </span>
              {[tr('单词'), tr('音标'), tr('词性 / 中文意思'), tr('熟悉度'), tr('加入时间')].map((label, idx) => (
                <span className="bank-th" key={label}>
                  {label}
                  {idx < 4 && (
                    <span className="col-resize" onMouseDown={(e) => startResize(idx + 1, e)} title={tr('拖动调整列宽')} />
                  )}
                </span>
              ))}
            </div>

            {libList.slice((page - 1) * pageSize, page * pageSize).map((w) => {
              const d = libWordDetailOf(libDetails, w.word);
              const showWord = mask !== 'word' || revealed[w.word];
              const showMeaning = mask !== 'meaning' || revealed[w.word];
              const full = d && d.defs && d.defs.length
                ? d.defs.slice(0, 2).join('；')
                : (w.zh || (d && d.zh) || '—');
              const long = full && full.length > 34;
              return (
                <div className="bank-row" key={w.word} style={{ gridTemplateColumns: cols.map((c) => `${c}px`).join(' ') }}>
                  <span className="bank-check">
                    <input type="checkbox" checked={selected.includes(w.word)} onChange={() => toggleSelect(w.word)} />
                  </span>
                  <div
                    className={`bank-word ${showWord ? '' : 'masked'}`}
                    title={showWord ? tr('点击发音') : tr('点击显示单词')}
                    onClick={() => {
                      if (!showWord) setRevealed((m) => ({ ...m, [w.word]: true }));
                      else playWord(w.word);
                    }}
                  >
                    {w.word}
                  </div>
                  <div className={`bank-ph ${showWord ? '' : 'masked'}`} onClick={() => setRevealed((m) => ({ ...m, [w.word]: true }))}>
                    {d && d.phonetic ? d.phonetic : '—'}
                  </div>
                  <div
                    className={`bank-zh-cell ${showMeaning ? '' : 'masked'}`}
                    onMouseEnter={() => setZhTip(w.word)}
                    onMouseLeave={() => setZhTip('')}
                    onClick={() => setRevealed((m) => ({ ...m, [w.word]: true }))}
                  >
                    <div className="bank-zh">{full}</div>
                    {long ? <button className="zh-more" title={tr('展开完整释义')} onClick={(e) => { e.stopPropagation(); setZhTip(w.word); }}>…</button> : null}
                    {showMeaning && zhTip === w.word && long ? (
                      <div className="bank-zh-pop">{full}</div>
                    ) : null}
                  </div>
                  <div className="bank-fam">
                    <span className="tag-warn">{tr('不认识 {a}', { a: w.wrong || 0 })}</span>
                    <span className="tag-bank">{tr('看过 {a}', { a: w.peek || 0 })}</span>
                  </div>
                  <div className="bank-added">{(w.createdAt || '').slice(0, 10) || '—'}</div>
                </div>
              );
            })}
            {!libList.length && (
              <div className="bank-empty">
                {search ? tr('没有匹配的生词') : tr('生词本还是空的，先导入一些单词吧！')}
              </div>
            )}
          </div>

          {allWordsMode ? (
            <div className="pager">
              <span>{tr('共 {a} 词 · 全部显示，滚轮往下浏览', { a: libList.length })}</span>
            </div>
          ) : (
            <div className="pager">
              <button className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{tr('上一页')}</button>
              <span>{tr('{a} / {b} 页 · 共 {c} 词', { a: page, b: pageCount, c: libList.length })}</span>
              <button className="btn sm" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>{tr('下一页')}</button>
              <span className="hint-inline">{tr('每页 {a} 词（设置里可改）', { a: pageSize })}</span>
            </div>
          )}
        </>
      )}

      {exportOpen && (
        <div className="modal-mask" onClick={() => setExportOpen(false)}>
          <div className="modal export-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">{tr('导出设置')}</div>
            <div className="export-row">
              <div className="export-label">{tr('导出格式')}</div>
              <div className="export-choices">
                <button className={`choice ${exportFormat === 'csv' ? 'on' : ''}`} onClick={() => setExportFormat('csv')}>CSV</button>
                <button className={`choice ${exportFormat === 'txt' ? 'on' : ''}`} onClick={() => setExportFormat('txt')}>TXT</button>
                <button className={`choice export-anki ${exportFormat === 'anki' ? 'on' : ''}`} onClick={() => setExportFormat('anki')} title={tr('Anki 2.1.55 及以上可以直接导入：正面单词 + 音标 + 发音，背面释义 + 例句')}>Anki</button>
              </div>
            </div>
            <div className="export-row export-path-row">
              <div className="export-label">{tr('导出路径')}</div>
              <div className="export-path">
                <input
                  className="export-path-input"
                  value={exportPath}
                  placeholder={tr('选择或直接输入导出目录')}
                  onChange={(e) => { setExportPath(e.target.value); setExportError(''); }}
                />
                <button className="btn sm" onClick={pickExportDir}>{tr('选择目录')}</button>
              </div>
            </div>
            <div className="export-row">
              <div className="export-label">{tr('导出项')}</div>
              <div className="export-checks">
                <label className="ck"><input type="checkbox" checked disabled /> {tr('英文单词（必选）')}</label>
                <label className="ck"><input type="checkbox" checked={exportPhonetic} onChange={(e) => setExportPhonetic(e.target.checked)} /> {tr('音标')}</label>
                <label className="ck"><input type="checkbox" checked={exportMeaning} onChange={(e) => setExportMeaning(e.target.checked)} /> {tr('中文意思')}</label>
                {exportFormat === 'anki' && (
                  <label className="ck export-audio"><input type="checkbox" checked={exportAudio} onChange={(e) => setExportAudio(e.target.checked)} /> {tr('单词发音（mp3，需联网合成）')}</label>
                )}
              </div>
            </div>
            <div className="export-tip">共 {libList.length} 个单词。文件名自动生成：{exportFormat === 'anki' ? tr('生词本-Anki-日期.txt（带例句和原句翻译，用 Anki「文件 → 导入」）') : tr('生词本-日期.{a}', { a: exportFormat === 'txt' ? 'txt' : 'csv' })}。音标和中文缺失时会在导出前自动补齐。</div>
            {exportError ? <div className="export-error">{exportError}</div> : null}
            <div className="modal-foot">
              <button className="btn" onClick={startExport} title={tr('关闭弹窗，导出放到后台继续，不影响其他操作')}>{tr('后台导出')}</button>
              <button className="btn" onClick={() => setExportOpen(false)}>{tr('取消')}</button>
              <button className="btn primary" onClick={startExport} disabled={exportTask.running}>{tr('导出')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function libWordDetailOf(map, word) {
  return map[word] || null;
}
