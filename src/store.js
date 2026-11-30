import BRAND from './brand.js';
import { enqueuePick, nextPick } from './lib/packQueue.js';
import { applyTheme } from './lib/theme.js';
import { create } from 'zustand';
import * as player from './lib/player.js';
import { translate } from './i18n/translate.js';
import enDict from './i18n/locales/en.json';
import { getPlatform, platformName } from './platform/index.js';
import { voiceForDoc } from './lib/learnLang.js';
import { segVoiceMatches } from './lib/ttsMatch.js';

const api = getPlatform();

function replaceDocIn(list, doc) {
  const i = list.findIndex((d) => d.id === doc.id);
  if (i >= 0) {
    const copy = [...list];
    copy[i] = doc;
    return copy;
  }
  return [doc, ...list];
}

export const useStore = create((set, get) => ({
  ready: false,
  settings: null,
  docs: [],
  activeId: null,
  doc: null,
  view: 'study',
  importRange: '', // 2.5.3 导入音视频 / 链接时只要一段，如 05:30-08:00；用过一次就清空
  spellingSource: 'doc', // 单词听写题源：doc 当前素材 / mywords 我的难词
  progress: null,
  toast: null,
  busy: false,
  tasks: [],
  currentIdx: 0,
  loopMode: 'off', // off | single | all | endless
  displayMode: 'both', // both | en | zh | blur
  playbackRate: 1,
  theme: 'light',

  // ---------------------------------------------------------------- 初始化
  init: async () => {
    const [settings, docs] = await Promise.all([api.getSettings(), api.getDocs()]);
    const active = docs[0] || null;
    const theme = applyTheme(settings || {}); // 2.6.2 主题 + 主题色 + 跟随系统
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        const st = get().settings || {};
        if (st.themeFollowSystem) set({ theme: applyTheme(st) });
      });
    }
    set({
      settings,
      theme,
      displayMode: (settings && settings.displayMode) || 'both',
      docs,
      doc: active,
      activeId: active ? active.id : null,
      ready: true,
      currentIdx: 0,
    });
    // 2.5.4 上次没做完的后台任务重新排队（等监听装好再恢复，做完的结果才能送到界面）
    setTimeout(() => {
      if (api.queueRestore)
        api
          .queueRestore()
          .then((n) => n && get().notify(translate(get().settings && get().settings.uiLang === 'en' ? enDict : null, '已恢复 {n} 个上次没做完的后台任务', { n }), 'info'))
          .catch(() => {});
    }, 0);
    api.onProgress((p) => {
      // 2.5.4 重启后恢复的任务做完了：新导入的素材加进列表并补翻译配音；翻译 / 配音任务刷新这篇素材
      if (p.type === 'queue-restored') {
        const d = p.doc;
        if (d && d.id) {
          const isNew = !get().docs.some((x) => x.id === d.id);
          set((st) => ({ docs: replaceDocIn(st.docs, d), doc: st.activeId === d.id ? d : st.doc }));
          if (isNew && ['file', 'url', 'web', 'rss'].includes(p.kind)) get().enrichDoc(d.id).catch(() => {});
        }
        return;
      }
      if (p.scope === 'import' && p.taskId) {
        set((st) => ({
          tasks: st.tasks.map((t) => (t.id === p.taskId
            ? { ...t, percent: Math.max(t.percent || 0, p.percent || 0), phase: p.message || t.phase }
            : t)),
        }));
        return;
      }
      set({ progress: p });
      if (p.phase === 'done') {
        setTimeout(() => {
          const cur = get().progress;
          if (cur && cur.phase === 'done') set({ progress: null });
        }, 1200);
      }
    });
  },

  notify: (message0, type = 'info') => {
    const id = Date.now();
    // 2.6.4 提示和主进程错误也翻译：去掉 IPC 前缀后按原文查表（查不到原样显示）
    const raw = String(message0 == null ? '' : message0).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    const st0 = get().settings;
    let message = raw;
    if (st0 && st0.uiLang === 'en') {
      message = translate(enDict, raw);
      // 「配音失败：原因」这类拼接的提示：前半句查表，后面的原因原样保留（原因本身能查到也翻）
      const i = raw.indexOf('：');
      if (message === raw && i > 0) message = translate(enDict, raw.slice(0, i + 1)) + ' ' + translate(enDict, raw.slice(i + 1).trim());
    }
    set({ toast: { message, type, id } });
    setTimeout(() => {
      if (get().toast && get().toast.id === id) set({ toast: null });
    }, type === 'error' ? 6000 : 2600);
  },

  setView: (view) => {
    player.stop();
    set({ view });
  },

  // ---------------------------------------------------------------- 设置
  patchSettings: async (patch) => {
    const settings = await api.setSettings(patch);
    set({ settings });
    return settings;
  },

  // ---------------------------------------------------------------- 素材
  /** 2.5.3：把当前素材第 from–to 句（从 0 开始）另存为新素材并打开 */
  clipDoc: async (from, to) => {
    const src = get().doc;
    if (!src) return null;
    const doc = await api.docClip({ docId: src.id, from, to });
    player.stop();
    set((st) => ({ docs: [doc, ...st.docs.filter((d) => d.id !== doc.id)], doc, activeId: doc.id, currentIdx: 0, view: 'study' }));
    get().notify(`已另存为新素材：${doc.title}（${doc.segments.length} 句）`);
    return doc;
  },

  selectDoc: (id) => {
    if (get().activeId === id) { player.stop(); set({ currentIdx: 0 }); return; }
    player.stop();
    const doc = get().docs.find((d) => d.id === id) || null;
    set({ doc, activeId: id, currentIdx: 0 });
    // 有原声素材就预热音频文件，换篇后第一次播放更跟手
    if (doc && doc.playbackPath) {
      try { player.warm(api.mediaUrl(doc.playbackPath)); } catch (_) {}
    }
  },

  reorderDocs: (from, to) => {
    const list = [...get().docs];
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return;
    const [item] = list.splice(from, 1);
    list.splice(to, 0, item);
    set({ docs: list });
    api.reorderDocs(list.map((d) => d.id)).catch(() => {});
  },

  refreshDoc: async (id) => {
    const doc = await api.getDoc(id || get().activeId);
    if (!doc) return;
    set({ doc, docs: replaceDocIn(get().docs, doc) });
    return doc;
  },

  importPaths: async (paths) => {
    if (!paths || !paths.length) return;
    set({ busy: true });
    const added = [];
    let skippedAudio = 0;
    try {
      for (const p of paths) {
        const taskId = 'task-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
        const name = String(p).split(/[\\/]/).pop() || '素材';
        set((st) => ({ tasks: [{ id: taskId, title: name, kind: 'file', percent: 15, phase: '读取素材…' }, ...st.tasks] }));
        try {
          if (api.packPreview && (platformName() !== 'web' || (p && p.bytes)) && String(p).toLowerCase().endsWith('.' + (BRAND.packExt || 'mspack'))) {
            // 素材包（桌面版 1.1.6 / 网页版 3.2）：先弹逐篇选择框（PackPicker），选好再导入
            const preview = await api.packPreview(p);
            set((st) => ({ tasks: st.tasks.filter((t) => t.id !== taskId), ...enqueuePick(st, { file: p, ...preview, seq: taskId }) }));
            continue;
          }
          if (String(p).toLowerCase().endsWith('.' + (BRAND.packExt || 'mspack'))) {
            // 1.1.6 素材包：一个包里可能有多篇，配音和译文通常已经带着
            const r = await api.packImport(p);
            set((st) => ({ tasks: st.tasks.filter((t) => t.id !== taskId) }));
            skippedAudio += r.skippedAudio || 0; // 3.2 网页版导入素材包只取文字
            for (const d of r.docs) {
              const needs = d.segments.some((s) => !s.zh) || (!d.playbackPath && d.segments.some((s) => !s.ttsFile));
              const ready = needs ? (await get().enrichDoc(d.id).catch(() => null)) || d : d;
              set((st) => ({ docs: replaceDocIn(st.docs, ready) }));
              added.push(ready);
            }
            continue;
          }
          const doc = await api.importFile(p, { range: get().importRange });
          set((st) => ({ tasks: st.tasks.map((t) => (t.id === taskId ? { ...t, title: doc.title, percent: 92, phase: '翻译并配音…' } : t)) }));
          const ready = (await get().enrichDoc(doc.id).catch(() => null)) || doc;
          set((st) => ({ docs: replaceDocIn(st.docs, ready), tasks: st.tasks.filter((t) => t.id !== taskId) }));
          added.push(ready);
        } catch (e) {
          set((st) => ({ tasks: st.tasks.filter((t) => t.id !== taskId) }));
          get().notify(`${name}：${e.message || '导入失败'}`, 'error');
        }
      }
      if (get().importRange) set({ importRange: '' });
      if (added.length) {
        const last = added[added.length - 1];
        const docs = get().docs;
        const fresh = docs.find((d) => d.id === last.id) || last;
        set({ doc: fresh, activeId: fresh.id, currentIdx: 0, view: 'study' });
        if (fresh.playbackPath) get().patchSettings({ voice: 'original' }).catch(() => {});
        if (skippedAudio)
          get().notify(translate(get().settings && get().settings.uiLang === 'en' ? enDict : null, '已导入 {n} 个素材（{a} 句配音没带过来，网页版只取文字）', { n: added.length, a: skippedAudio }));
        else get().notify(`已导入 ${added.length} 个素材`);
      }
    } finally {
      set({ busy: false, progress: null });
    }
  },

  // 3.2 网页版素材包逐篇选择：packPick = { file, pack, docs }；确认后只导入选中的篇目
  packPick: null,
  packQueue: [],
  closePackPick: () => set((st) => nextPick(st)),
  importPackPicked: async (ids) => {
    const pick = get().packPick;
    if (!pick || !ids || !ids.length) return;
    set({ busy: true });
    let r = null;
    try {
      r = await api.packImport(pick.file, { only: ids });
      const fresh = await api.getDocs();
      const lastId = r.docs[r.docs.length - 1].id;
      const last = fresh.find((d) => d.id === lastId) || r.docs[r.docs.length - 1];
      set((st) => ({ docs: fresh, ...nextPick(st), doc: last, activeId: last.id, currentIdx: 0, view: 'study' }));
      if (last.playbackPath) get().patchSettings({ voice: 'original' }).catch(() => {});
      const en = get().settings && get().settings.uiLang === 'en' ? enDict : null;
      get().notify(
        r.skippedAudio
          ? translate(en, '已导入 {n} 个素材（{a} 句配音没带过来，网页版只取文字）', { n: r.docs.length, a: r.skippedAudio })
          : `已导入 ${r.docs.length} 个素材`,
      );
    } catch (e) {
      get().notify(e.message || '导入失败', 'error');
    } finally {
      set({ busy: false });
    }
    // 桌面版：缺译文或配音的篇目在后台补翻译、补配音（和整包导入时一样）；网页版没有这两样，跳过
    if (r && platformName() !== 'web') {
      for (const d of r.docs) {
        const needs = d.segments.some((x) => !x.zh) || (!d.playbackPath && d.segments.some((x) => !x.ttsFile));
        if (needs) await get().enrichDoc(d.id).catch(() => null);
      }
    }
  },

  pickAndImport: async () => {
    const paths = await api.pickFiles();
    if (paths && paths.length) await get().importPaths(paths);
  },

  importText: async (text, title, lang) => {
    const taskId = 'task-' + Date.now();
    const label = String(title || '').trim() || '粘贴的文本';
    set((st) => ({ tasks: [{ id: taskId, title: label, kind: 'text', percent: 15, phase: '切分句子…' }, ...st.tasks] }));
    try {
      const doc = await api.importText({ text, title, ...(lang ? { lang } : {}) });
      set((st) => ({ tasks: st.tasks.map((t) => (t.id === taskId ? { ...t, title: doc.title, percent: 92, phase: '翻译并配音…' } : t)) }));
      // 文章等翻译/配音都补齐后再出现在素材列表
      get().enrichDoc(doc.id).then((fresh) => {
        const ready = fresh || doc;
        set((st) => ({ docs: replaceDocIn(st.docs, ready), doc: ready, activeId: ready.id, currentIdx: 0, view: 'study', tasks: st.tasks.filter((t) => t.id !== taskId), busy: false }));
        get().notify(`已导入 ${ready.segments.length} 句`);
      }).catch(() => {
        set((st) => ({ docs: replaceDocIn(st.docs, doc), doc, activeId: doc.id, currentIdx: 0, view: 'study', tasks: st.tasks.filter((t) => t.id !== taskId), busy: false }));
        get().notify(`已导入 ${doc.segments.length} 句`);
      });
      return doc;
    } catch (e) {
      set((st) => ({ tasks: st.tasks.filter((t) => t.id !== taskId), busy: false }));
      get().notify(e.message || '导入失败', 'error');
      return null;
    }
  },

  // 2.6.5 新手引导：开始时切到学习页并保证有一篇素材被选中；结束（走完或跳过）记下 onboardingDone
  tourOn: false,
  reportPopup: null, // 2.4.5 { kind, id }：自动弹出的周报 / 月报
  startTour: () => {
    const st = get();
    const doc = st.doc || st.docs[0];
    if (!st.doc && doc) st.selectDoc(doc.id);
    set({ tourOn: true, view: 'study' });
  },
  finishTour: async () => {
    set({ tourOn: false });
    await get().patchSettings({ onboardingDone: true }).catch(() => {});
  },

  /** 2.5.1 网页 / 播客 / epub 等来源：run() 在主进程导入并返回素材，之后和粘贴文本一样补翻译配音 */
  importVia: async (run, label) => {
    const taskId = 'task-' + Date.now();
    set((st) => ({ tasks: [{ id: taskId, title: label || '导入中', kind: 'text', percent: 10, phase: '导入中…' }, ...st.tasks] }));
    try {
      const doc = await run();
      set((st) => ({ tasks: st.tasks.map((t) => (t.id === taskId ? { ...t, title: doc.title, percent: 92, phase: '翻译并配音…' } : t)) }));
      const fresh = await get().enrichDoc(doc.id).catch(() => null);
      const ready = fresh || doc;
      set((st) => ({ docs: replaceDocIn(st.docs, ready), doc: ready, activeId: ready.id, currentIdx: 0, view: 'study', tasks: st.tasks.filter((t) => t.id !== taskId) }));
      get().notify(`已导入 ${ready.segments.length} 句`);
      return ready;
    } catch (e) {
      set((st) => ({ tasks: st.tasks.filter((t) => t.id !== taskId) }));
      get().notify(e.message || '导入失败', 'error');
      return null;
    }
  },

  importUrl: async (url) => {
    if (!/^https?:\/\//.test(url)) {
      get().notify('请填写以 http(s) 开头的视频链接', 'error');
      return;
    }
    const taskId = 'task-' + Date.now();
    const title = /bilibili|b23\.tv/i.test(url) ? 'B站视频' : '网络视频';
    set((st) => ({ tasks: [{ id: taskId, title, url, percent: 2, phase: '解析链接…' }, ...st.tasks] }));
    // 后台独立导入：不锁界面、不抢当前文章
    const range = get().importRange;
    if (range) set({ importRange: '' });
    api.importUrl(url, taskId, { range }).then(async (doc) => {
      set((st) => ({
        docs: replaceDocIn(st.docs, doc),
        tasks: st.tasks.map((t) => (t.id === taskId ? { ...t, percent: 92, phase: '翻译并配音…' } : t)),
      }));
      const st = get();
      if (!st.activeId) {
        set({ doc, activeId: doc.id, currentIdx: 0 });
        if (doc.playbackPath) get().patchSettings({ voice: 'original' }).catch(() => {});
      }
      await get().enrichDoc(doc.id).catch(() => {});
      set((s2) => ({ tasks: s2.tasks.filter((t) => t.id !== taskId) }));
      get().notify(`「${doc.title}」导入完成`);
    }).catch((e) => {
      set((st) => ({ tasks: st.tasks.filter((t) => t.id !== taskId) }));
      get().notify(e.message || '链接导入失败', 'error');
    });
  },

  /** 1.1.1 素材库：按篇导入内置素材包，导入后马上出现在列表里，配音在后台补齐 */
  importLibrary: async (packId, docIds) => {
    const docs = await api.libraryImport({ packId, docIds });
    if (!docs.length) return [];
    set((st) => ({ docs: docs.reduce((list, d) => replaceDocIn(list, d), st.docs) }));
    get().notify(`已导入 ${docs.length} 篇，配音会在后台生成`);
    (async () => {
      for (const d of docs) await get().enrichDoc(d.id).catch(() => null);
    })();
    return docs;
  },

  /** 后台补齐译文与配音，不阻塞界面、不切换当前文章 */
  enrichDoc: async (id) => {
    const s = get().settings || {};
    // 翻译与配音都写同一份 segments，串行执行避免互相覆盖
    if (s.autoTranslate) await api.translateDoc(id, 'missing', true).catch(() => null);
    if (s.autoTts) await api.ttsDoc(id, true, true).catch(() => null);
    const fresh = await api.getDoc(id);
    if (!fresh) return null;
    set((st) => ({
      // 还在后台导入、尚未放进列表的文章不要提前出现
      docs: st.docs.some((d) => d.id === id) ? replaceDocIn(st.docs, fresh) : st.docs,
      doc: st.activeId === id ? fresh : st.doc,
    }));
    return fresh;
  },

  renameDoc: async (id, title) => {
    const t = String(title || '').trim();
    if (!t) return;
    const fresh = await api.updateDoc(id, { title: t });
    if (!fresh) return;
    set((st) => ({
      docs: replaceDocIn(st.docs, fresh),
      doc: st.activeId === id ? fresh : st.doc,
    }));
  },

  togglePinDoc: async (id) => {
    const cur = get().settings.pinnedDocs || [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [id, ...cur.filter((x) => x !== id)];
    await get().patchSettings({ pinnedDocs: next });
  },

  removeDoc: (id) => {
    // 列表先立即移除，文件/缓存清理交给后台，不阻塞继续导入
    const pinnedDocs = (get().settings.pinnedDocs || []).filter((x) => x !== id);
    if (pinnedDocs.length !== (get().settings.pinnedDocs || []).length) get().patchSettings({ pinnedDocs }).catch(() => {});
    const docs = get().docs.filter((d) => d.id !== id);
    const next = docs[0] || null;
    set({ docs, doc: next, activeId: next ? next.id : null, currentIdx: 0 });
    api.removeDoc(id).catch(() => {});
  },

  // ---------------------------------------------------------------- 翻译 / 配音
  translateDoc: async (scope = 'all', docId) => {
    const id = docId || get().activeId;
    if (!id) return;
    if (!docId) set({ busy: true });
    try {
      const r = await api.translateDoc(id, scope, !!docId);
      set((st) => ({
        docs: replaceDocIn(st.docs, r.doc),
        doc: st.activeId === id ? r.doc : st.doc,
      }));
      if (r.failed) {
        const hint = r.provider === 'mymemory'
          ? '（免费通道可能今日额度用尽，可在「设置」里填大模型 Key 后继续，或明天再试）'
          : '';
        get().notify(`${r.failed} 句翻译失败${hint}`, 'error');
      }
      else get().notify(`翻译完成（${r.provider}）`);
    } catch (e) {
      get().notify(e.message || '翻译失败', 'error');
    } finally {
      if (!docId) set({ busy: false, progress: null });
    }
  },

  buildTts: async (docId) => {
    const id = docId || get().activeId;
    if (!id) return;
    if (!docId) set({ busy: true });
    try {
      const doc = await api.ttsDoc(id, true, !!docId);
      set((st) => ({
        docs: replaceDocIn(st.docs, doc),
        doc: st.activeId === id ? doc : st.doc,
      }));
      get().notify('配音已生成');
    } catch (e) {
      get().notify(e.message || '配音失败', 'error');
    } finally {
      if (!docId) set({ busy: false, progress: null });
    }
  },

  /** 保证某句有配音文件，返回 {file, duration}；语速变化会重新合成 */
  ensureSegTts: async (seg, opts = {}) => {
    const s = get().settings;
    const doc = get().doc;
    const wanted = opts.voice || voiceForDoc(doc, s); // 3.6：日语素材用 jaVoice，英语不变
    // 「原声」：直接返回片段坐标，由调用方播放素材音轨（视频/音频/链接导入才有）
    if (wanted === 'original') {
      if (doc && doc.playbackPath) {
        return { original: true, file: doc.playbackPath, start: seg.start || 0, end: seg.end || null, duration: seg.ttsDuration };
      }
      // 纯文本素材没有原声 → 回落到上次用的配音音色
      return get().ensureSegTts(seg, { ...opts, voice: doc && doc.lang ? voiceForDoc(doc, s) : s.lastVoice || 'en-GB-SoniaNeural' });
    }
    const rate = opts.rate || s.rate;
    const voice = wanted;
    const sameRate = seg.ttsFile && Math.abs((seg.ttsRate ?? s.rate) - rate) < 0.001;
    // 必须严格比对音色：老素材没有 ttsVoice 记录时视为「音色未知」，重新合成一次
    const sameVoice = segVoiceMatches(seg, voice); // 预录配音（ttsStandIn）顶替默认音色时也算
    if (sameRate && sameVoice) return { file: seg.ttsFile, duration: seg.ttsDuration };
    const r = await api.ttsOne({
      text: seg.text,
      voice,
      rate,
    });
    const liveDoc = get().doc;
    if (liveDoc) {
      const seg2 = liveDoc.segments.find((x) => x.id === seg.id);
      if (seg2) {
        seg2.ttsKey = r.key;
        seg2.ttsFile = r.file;
        seg2.ttsDuration = r.duration;
        seg2.ttsRate = rate;
        seg2.ttsVoice = voice;
        delete seg2.ttsStandIn;
        set({ doc: { ...liveDoc }, docs: replaceDocIn(get().docs, liveDoc) });
        api.updateDoc(liveDoc.id, { segments: liveDoc.segments }).catch(() => {});
      }
    }
    return { file: r.file, duration: r.duration };
  },

  // ---------------------------------------------------------------- 交互状态
  shadowToken: 0,
  requestShadow: (idx) => set({ currentIdx: idx, shadowToken: Date.now() }),
  setCurrentIdx: (i) => set({ currentIdx: i }),
  setAutoNext: (v) => set({ autoNext: v }),
  setLoopMode: (v) => set({ loopMode: v }),
  /** 当前实际用于 TTS 的音色（「原声」模式下回落到上次的配音音色） */
  ttsVoice: () => {
    const s = get().settings || {};
    return s.voice === 'original' ? (s.lastVoice || 'en-GB-SoniaNeural') : s.voice;
  },
  setTheme: (v) => {
    // 手动切换主题时关掉「跟随系统」
    const next = { ...(get().settings || {}), theme: v, themeFollowSystem: false };
    set({ theme: applyTheme(next) });
    get().patchSettings({ theme: v, themeFollowSystem: false }).catch(() => {});
  },
  /** 2.6.2：主题色、跟随系统等外观设置 */
  setAppearance: async (patch) => {
    const s = await get().patchSettings(patch);
    set({ theme: applyTheme(s || {}) });
  },

  setDisplayMode: (v) => {
    set({ displayMode: v });
    api.setSettings({ displayMode: v }).catch(() => {});
  },
  setPlaybackRate: (v) => set({ playbackRate: v }),

  // ---------------------------------------------------------------- 导出
  exportMp3: async (kind) => {
    const id = get().activeId;
    if (!id) return;
    set({ busy: true });
    try {
      const r = await api.exportMp3({ docId: id, kind });
      get().notify(`已导出：${r.file.split(/[\\/]/).pop()}`);
      return r;
    } catch (e) {
      get().notify(e.message || '导出失败', 'error');
      return null;
    } finally {
      set({ busy: false, progress: null });
    }
  },

  exportSub: async (format) => {
    const id = get().activeId;
    if (!id) return;
    try {
      const r = await api.exportSub({ docId: id, format });
      get().notify(`已导出字幕：${r.file.split(/[\\/]/).pop()}`);
      return r;
    } catch (e) {
      get().notify(e.message || '字幕导出失败', 'error');
      return null;
    }
  },
}));
