/** 配置与素材库持久化（JSON 文件，无需数据库） */
const { readJson, writeJsonAtomic } = require('./jsonfile');

let ttsLib = null;
try { ttsLib = require('./tts'); } catch (_) { ttsLib = null; }

const DEFAULT_SETTINGS = {
  voice: 'en-GB-SoniaNeural',   // 默认英式女声；'original' = 素材原声
  lastVoice: 'en-GB-SoniaNeural', // 「原声」模式下仍记住上次的配音音色
  rate: 1.0,                 // 1.0 正常；0.8 慢速
  pitch: 'default',
  volume: 'default',
  translateProvider: 'auto', // auto | mymemory | google | llm
  // 2.2.5：AI 模型服务（Key 不在这里，在 secrets.json）和用途路由 { translate, explain, chat, generate } → provider id
  llmProviders: [],
  llmRoutes: {},
  llmUsageAlert: 0, // Q8 每天 AI 用量提醒阈值（tokens），0 = 不提醒；只提醒、不拦截
  asrModel: 'Xenova/whisper-small.en',
  learnLang: 'en',
  furigana: false, // 3.6 日语素材在汉字上标假名（Q79）
  jaVoice: 'ja-JP-NanamiNeural', // 3.6 日语素材的配音音色（英语素材仍用 voice）            // 3.6 学习语言：新导入的素材默认按哪种语言处理（en | ja）
  modelHost: 'https://hf-mirror.com', // 国内可用的模型镜像
  abMode: 'alternate',        // 2.1.4 A/B 对比：alternate 交替 | loop 循环交替 | overlay 叠加
  abLoops: 3,
  abBalance: 0.5,             // 叠加时我的录音所占音量
  phonemeScoring: false,      // 2.1.1：音素级评分（实验，需要下载约 320 MB 的音素模型）
  wpm: 150,
  gap: 0.35,
  autoTranslate: true,
  autoTts: true,
  ytdlpPath: '',
  proxy: '',
  allowPublicTranslateFallback: false, // Q87：大模型翻译失败时，是否允许把文字发给 MyMemory / Google 当备用
  publicTranslateAck: false, // Q87：已经看过「文字会发到哪些服务」的说明
  shadowPlayMode: 'tts',      // tts | original
  displayMode: 'both',        // both | en | zh | blur
  preListen: true,            // 跟读前先播一遍（可选）
  hotkeys: {
    study: { replay: '1', meaning: '0', hint: '2', next: 'ArrowRight' },
    spelling: { replay: '1', meaning: '0', hint: '2', next: 'ArrowRight' },
    vocab: {
      replay: '1', meaning: '0', hint: '2', next: 'ArrowRight',
      known: 'ArrowUp', unknown: 'ArrowDown', tooEasy: '6', rewrite: '9',
    },
  },
  autoSpeakSpell: false,   // 听写页自动播报（默认关）
  autoSpeakVocab: false,   // 背生词页自动播报（默认关）
  theme: 'light',
  // 2.6.3 阅读区字号（1–5 档）、行距、英文字体；界面缩放（%）
  readingSize: 3,
  readingLeading: 'normal',
  readingFont: 'sans',
  uiZoom: 100,
  reportAuto: true, // 2.4.5 每周一 / 每月 1 号自动弹出报告
  reportLastShown: '',
  uiLang: 'zh-CN', // 2.6.4 界面语言
  onboardingDone: false, // 2.6.5 新手引导看过 / 跳过后为 true
  demoSeeded: false, // Q5 / Q60 第一次启动已经自动导入过示范素材（或者本来就有素材）
  singleLoopCount: 5,        // 单句循环次数
  allLoopCount: 5,           // 全篇循环次数
  spellMax: 100,             // 听写题量上限（最小 100，可调到 9999）
  spellCount: 10,            // 听写默认题量
  spellWrongLimit: 1,        // 背单词允许拼错几次后才亮出答案
  vocabPageSize: 20,         // 生词本一页的词数
  wordLevel: 3,              // 单词拼写取词策略 0–9（0 基础 / 9 英语专业）
  phoneticStyle: 'dj',       // 音标体系：dj = DJ 英式，kk = KK 美式
  dictLocalFirst: true,      // 查词先查内置离线词典 ECDICT（1.2.1），查不到再联网
  historyKeep: 10,           // 2.1.5 每句保留最近几条跟读录音，更旧的自动清理
  srsNewPerDay: 20,          // 2.3.1 每天最多学多少个新词
  quizType: 'spell',         // 2.3.2 背词题型：spell | en2zh | zh2en | listen | cloze | mix
  srsRetention: 0.9,         // 2.3.1 FSRS 目标记忆保持率（0.7–0.97，越高复习越频繁）
  checkinMinutes: 10,        // 2.4.2 打卡标准：当天学习满这么多分钟（0 = 不看这一项）
  checkinAttempts: 20,       // 2.4.2 或者跟读满这么多句
  checkinReviews: 30,        // 2.4.2 或者复习满这么多个单词
  streakFreezePerMonth: 1,
  dailyGoals: { attempts: 20, minutes: 15, reviews: 0, dictation: 0 }, // 2.4.3 每日目标，0 = 不设这一项
  examName: '',              // 2.4.3 考试倒计时：名称（如 雅思）
  examDate: '',
  globalHotkeysEnabled: false, // 2.6.1 全局快捷键（默认关，开了之后在后台也能用）
  miniOpacity: 0.95,         // 2.6.1 迷你窗不透明度
  reminderEnabled: false,    // 2.4.6 桌面提醒（默认关）
  reminderTimes: ['20:30'],  // 2.4.6 每天提醒时间，可多个              // 2.4.3 考试日期 YYYY-MM-DD，空 = 不显示倒计时   // 2.4.2 每月几张补签卡：漏打卡的那天自动补上，连续天数不清零
  autoPreviewVoice: true,    // 选完音色是否自动试听当前句
  pinnedDocs: [],            // 置顶素材 id，越靠前越新置顶
  sentenceHintPercent: 60,   // 整句拼写提示百分比：越高，挖空的词越少
};

/** 老版本里可能存着已下线的音色，统一回落到默认英音，避免整篇配音全崩 */
function sanitizeVoice(voice) {
  if (!voice) return DEFAULT_SETTINGS.voice;
  if (voice === 'original') return voice; // 原声（视频/音频原音）
  const V = ttsLib && ttsLib.VALID_VOICES;
  if (V) {
    const known = typeof V.has === 'function' ? V.has(voice) : Array.isArray(V) && V.includes(voice);
    return known ? voice : (ttsLib.DEFAULT_VOICE || DEFAULT_SETTINGS.voice);
  }
  return voice;
}

function createStore(storePath) {
  let state = readJson(storePath, null) || { settings: { ...DEFAULT_SETTINGS }, docs: [], lastDocId: null, spellingStats: {} };
  state.settings = { ...DEFAULT_SETTINGS, ...(state.settings || {}) };
  if (state.settings.asrModel === 'Xenova/whisper-base.en') state.settings.asrModel = 'Xenova/whisper-small.en';
  state.settings.voice = sanitizeVoice(state.settings.voice);
  // 老版本默认是美音 Aria；本次默认改为英音，帮老用户平滑切过去（仍可随时在跟读面板改回）
  if (!state.settings.voiceMigrated) {
    if (state.settings.voice === 'en-US-AriaNeural') state.settings.voice = 'en-GB-SoniaNeural';
    state.settings.voiceMigrated = true;
  }
  state.docs = state.docs || [];
  // 快捷键：老版本是扁平结构，升级成 学习 / 听写 / 背生词 三组
  {
    const def = DEFAULT_SETTINGS.hotkeys;
    const h = state.settings.hotkeys || {};
    const flat = h.replay ? h : null;
    state.settings.hotkeys = {
      study: { ...def.study, ...(h.study || (flat ? { replay: flat.replay, meaning: flat.meaning, hint: flat.hint, next: flat.next } : {})) },
      spelling: { ...def.spelling, ...(h.spelling || (flat ? { replay: flat.replay, meaning: flat.meaning, hint: flat.hint, next: flat.next } : {})) },
      vocab: { ...def.vocab, ...(h.vocab || (flat ? {
        replay: flat.replay, meaning: flat.meaning, hint: flat.hint, next: flat.next,
        tooEasy: flat.tooEasy, rewrite: flat.rewrite,
      } : {})) },
    };
  }
  const sm = Math.max(100, Math.min(9999, parseInt(state.settings.spellMax, 10) || 100));
  state.settings.spellMax = sm;
  state.settings.spellCount = Math.max(5, Math.min(sm, parseInt(state.settings.spellCount, 10) || 10));
  state.settings.spellWrongLimit = Math.max(1, Math.min(9, parseInt(state.settings.spellWrongLimit, 10) || 1));
  state.settings.wordLevel = Math.max(0, Math.min(9, parseInt(state.settings.wordLevel, 10) || 0));
  if (state.settings.phoneticStyle !== 'kk') state.settings.phoneticStyle = 'dj';
  state.settings.sentenceHintPercent = Math.max(10, Math.min(95, parseInt(state.settings.sentenceHintPercent, 10) || 60));

  function save() { writeJsonAtomic(storePath, state); }

  return {
    getSettings: () => ({ ...state.settings }),
    setSettings(patch) {
      const p = { ...patch };
      if (p.voice) p.voice = sanitizeVoice(p.voice);
      state.settings = { ...state.settings, ...p };
      save();
      return { ...state.settings };
    },
    getDocs: () => state.docs,
    getDoc(id) { return state.docs.find((d) => d.id === id) || null; },
    upsertDoc(doc) {
      const i = state.docs.findIndex((d) => d.id === doc.id);
      if (i >= 0) state.docs[i] = doc; else state.docs.unshift(doc);
      state.lastDocId = doc.id;
      save();
      return doc;
    },
    updateDoc(id, patch) {
      const d = this.getDoc(id);
      if (!d) return null;
      Object.assign(d, patch);
      save();
      return d;
    },
    removeDoc(id) {
      state.docs = state.docs.filter((d) => d.id !== id);
      if (state.lastDocId === id) state.lastDocId = state.docs[0]?.id || null;
      save();
    },
    reorderDocs(ids) {
      if (!Array.isArray(ids) || !ids.length) return state.docs;
      const map = new Map(state.docs.map((d) => [d.id, d]));
      const next = ids.map((id) => map.get(id)).filter(Boolean);
      // 没在 id 列表里的（理论上不会有）补在后面，保证不丢数据
      state.docs.forEach((d) => { if (!ids.includes(d.id)) next.push(d); });
      state.docs = next;
      save();
      return state.docs;
    },
    getLastDocId: () => state.lastDocId,
    setLastDocId(id) { state.lastDocId = id; save(); },
    /** 迁移用：拿到完整状态（原地修改后调用 flush 写盘） */
    rawState: () => state,
    flush: () => save(),
    getSpellingStats: () => state.spellingStats || {},
    setSpellingStats(s) { state.spellingStats = s; save(); },
  };
}

module.exports = { createStore, DEFAULT_SETTINGS };
