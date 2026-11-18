const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (ch, ...args) => ipcRenderer.invoke(ch, ...args);

function mediaUrl(p) {
  if (!p) return '';
  const b64 = Buffer.from(String(p), 'utf8').toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return 'media://local/' + b64;
}

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  smoke: !!process.env.SMOKE_SCRIPT,
  setTitleBar: (p) => invoke('window:titlebar', p),
  winMin: () => invoke('window:minimize'),
  setZoom: (pct) => invoke('window:zoom', pct),
  winToggleMax: () => invoke('window:toggleMax'),
  winClose: () => invoke('window:close'),
  mediaUrl,

  info: () => invoke('app:info'),
  diagnose: () => invoke('app:diagnose'),
  getSettings: () => invoke('settings:get'),
  setSettings: (patch) => invoke('settings:set', patch),

  pickFiles: () => invoke('import:pickFiles'),
  importFile: (p) => invoke('import:file', p),
  packImport: (p, opts) => invoke('pack:import', p, opts),
  packPreview: (p) => invoke('pack:preview', p),
  packExport: (payload) => invoke('pack:export', payload),
  packExt: () => invoke('pack:ext'),
  packPending: () => invoke('pack:pending'),
  libraryList: () => invoke('library:list'),
  libraryImport: (payload) => invoke('library:import', payload),
  /** 拖进窗口的文件拿真实路径（Electron 32+ 不再有 File.path） */
  pathForFile: (f) => {
    try {
      return webUtils.getPathForFile(f);
    } catch (_) {
      return '';
    }
  },
  importText: (payload) => invoke('import:text', payload),
  importWeb: (url) => invoke('import:web', url),
  rssList: (url) => invoke('import:rssList', url),
  rssEpisode: (req) => invoke('import:rssEpisode', req),
  pickEpub: () => invoke('import:pickEpub'),
  epubList: (file) => invoke('import:epubList', file),
  epubChapter: (req) => invoke('import:epubChapter', req),
  importUrl: (u, taskId, opts) => invoke('import:url', u, taskId, opts),
  docClip: (args) => invoke('doc:clip', args),
  backupList: () => invoke('backup:list'),
  backupCreate: (opts) => invoke('backup:create', opts),
  backupRestore: (opts) => invoke('backup:restore', opts),
  storageUsage: () => invoke('storage:usage'),
  queueList: () => invoke('queue:list'),
  queueCancel: (id) => invoke('queue:cancel', id),
  queuePause: (id) => invoke('queue:pause', id),
  queueResume: (id) => invoke('queue:resume', id),
  queueRestore: (opts) => invoke('queue:restore', opts),
  queueRetry: (id) => invoke('queue:retry', id),
  queueClear: () => invoke('queue:clear'),
  queueLimit: (kind, n) => invoke('queue:limit', { kind, n }),
  miniToggle: (force) => invoke('mini:toggle', force),
  miniCommand: (cmd) => invoke('mini:command', cmd),
  miniState: (st) => invoke('mini:state', st),
  miniGet: () => invoke('mini:get'),
  miniOpacity: (v) => invoke('mini:opacity', v),
  hotkeysApply: () => invoke('hotkeys:apply'),
  onRemote: (cb) => {
    const handler = (e, d) => cb(d);
    ipcRenderer.on('remote', handler);
    return () => ipcRenderer.removeListener('remote', handler);
  },
  onMiniState: (cb) => {
    const handler = (e, d) => cb(d);
    ipcRenderer.on('mini-state', handler);
    return () => ipcRenderer.removeListener('mini-state', handler);
  },
  storageCleanup: (opts) => invoke('storage:cleanup', opts),

  getDocs: () => invoke('store:docs'),
  getDoc: (id) => invoke('store:doc', id),
  updateDoc: (id, patch) => invoke('doc:update', { id, patch }),
  reorderDocs: (ids) => invoke('doc:reorder', ids),
  removeDoc: (id) => invoke('doc:remove', id),

  translateDoc: (id, scope, silent = false) => invoke('translate:doc', { id, scope, silent }),
  translateOne: (text) => invoke('translate:one', text),
  // 2.2.5 AI 模型服务（Key 只进不出）
  llmPresets: () => invoke('llm:presets'),
  llmList: () => invoke('llm:list'),
  llmSave: (provider, apiKey) => invoke('llm:save', { provider, apiKey }),
  llmRemove: (id) => invoke('llm:remove', id),
  llmRoutes: (routes) => invoke('llm:routes', routes),
  llmTest: (id) => invoke('llm:test', id),
  llmUsage: () => invoke('llm:usage'),
  // 2.2.4 AI 讲解（流式片段走 onAiDelta）
  aiReady: (route) => invoke('ai:ready', route),
  aiExplain: (req) => invoke('ai:explain', req),
  aiCancel: (reqId) => invoke('ai:cancel', reqId),
  // 2.2.3 纠错
  aiCorrect: (req) => invoke('ai:correct', req),
  aiGenerateDoc: (req) => invoke('ai:generateDoc', req),
  // 2.2.1 对话陪练（文字版）
  chatRoles: () => invoke('chat:roles'),
  // F1 常驻识别
  asrWarm: () => invoke('asr:warm'),
  asrStatus: () => invoke('asr:status'),
  chatTurn: (req) => invoke('chat:turn', req),
  chatListen: (req) => invoke('chat:listen', req),
  examNew: () => invoke('exam:new'),
  examScore: (req) => invoke('exam:score', req),
  retellRun: (req) => invoke('retell:run', req),
  pronPair: (req) => invoke('pron:pair', req),
  prosodyAnnotate: (texts) => invoke('prosody:annotate', texts),
  jaFurigana: (texts) => invoke('ja:furigana', texts),
  chatWarm: () => invoke('chat:warm'),
  onChatAudio: (cb) => {
    const handler = (e, d) => cb(d);
    ipcRenderer.on('chat-audio', handler);
    return () => ipcRenderer.removeListener('chat-audio', handler);
  },

  voices: () => invoke('tts:voices'),
  allVoices: () => invoke('tts:allVoices'),
  testVoice: (voice) => invoke('tts:testVoice', voice),
  // 2.3.3 错题本
  mistakesAdd: (payload) => invoke('mistakes:add', payload),
  mistakesList: (payload) => invoke('mistakes:list', payload),
  mistakesPractice: (payload) => invoke('mistakes:practice', payload),
  mistakesRemove: (payload) => invoke('mistakes:remove', payload),
  // 1.2.4 我的难词
  mywordsList: (payload) => invoke('mywords:list', payload),
  mywordsFavorite: (payload) => invoke('mywords:favorite', payload),
  mywordsRemove: (payload) => invoke('mywords:remove', payload),
  ttsOne: (payload) => invoke('tts:one', payload),
  ttsDoc: (id, onlyMissing = true, silent = false) => invoke('tts:doc', { id, onlyMissing, silent }),

  score: (payload) => invoke('score:run', payload),
  historyGet: (docId, segId) => invoke('history:get', { docId, segId }),
  historyProgress: (docId) => invoke('history:progress', { docId }),
  historyPrune: (docId, keep) => invoke('history:prune', { docId, keep }),

  exportMp3: (payload) => invoke('export:mp3', payload),
  exportSub: (payload) => invoke('export:sub', payload),

  reveal: (p) => invoke('shell:reveal', p),
  openExternal: (u) => invoke('shell:open', u),
  savePath: (defaultName) => invoke('dialog:savePath', { defaultName }),
  saveText: (defaultName, text) => invoke('text:save', { defaultName, text }),
  practiceAdd: (payload) => invoke('practice:add', payload),
  practiceList: () => invoke('practice:list'),
  practiceGet: (id) => invoke('practice:get', { id }),
  practiceRemove: (id) => invoke('practice:remove', { id }),
  copyFile: (from, to) => invoke('file:copy', { from, to }),

  vocabRank: (payload) => invoke('vocab:rank', payload),
  vocabDefine: (payload) => invoke('vocab:define', payload),
  vocabAdd: (payload) => invoke('vocab:add', payload),
  vocabAddMany: (payload) => invoke('vocab:addMany', payload),
  vocabRemove: (word) => invoke('vocab:remove', word),
  vocabRemoveMany: (words) => invoke('vocab:removeMany', { words }),
  vocabClear: () => invoke('vocab:clear'),
  vocabList: () => invoke('vocab:list'),
  vocabDetail: (payload) => invoke('vocab:detail', payload),
  vocabExport: (payload) => invoke('vocab:export', payload),
  vocabExportInfo: () => invoke('vocab:exportInfo'),
  chooseDir: (payload) => invoke('dialog:chooseDir', payload),
  vocabSeen: (word) => invoke('vocab:seen', word),
  vocabImport: () => invoke('vocab:import'),
  vocabEnrich: (payload) => invoke('vocab:enrich', payload),
  asrModels: () => invoke('asr:models'),
  vocabMark: (payload) => invoke('vocab:mark', payload),

  wordlists: () => invoke('wordlist:list'),
  wordlistWords: (payload) => invoke('wordlist:words', payload),
  wordlistProgress: (tag) => invoke('wordlist:progress', { tag }),
  wordlistFresh: (tag, limit) => invoke('wordlist:fresh', { tag, limit }),
  dictStatus: () => invoke('dict:status'),
  srsDue: (payload) => invoke('srs:due', payload),
  srsReview: (payload) => invoke('srs:review', payload),
  srsRegrade: (payload) => invoke('srs:regrade', payload),
  srsStats: () => invoke('srs:stats'),
  statsSummary: (days) => invoke('stats:summary', { days }),
  goalsProgress: () => invoke('goals:progress'),
  badgesGet: () => invoke('badges:get'),
  reportPng: (args) => invoke('report:png', args),
  badgesUnlock: (ids) => invoke('badges:unlock', ids),
  reminderTest: () => invoke('reminder:test'),
  statsDays: () => invoke('stats:days'),
  activityHeartbeat: () => invoke('activity:heartbeat'),
  activityLog: (ev) => invoke('activity:log', ev),
  quizDistractors: (word, n = 3) => invoke('quiz:distractors', { word, n }),

  getSpellingStats: () => invoke('spelling:get'),
  setSpellingStats: (s) => invoke('spelling:set', s),

  onVocabEnrichProgress: (cb) => {
    const handler = (e, d) => cb(d);
    ipcRenderer.on('vocab-enrich-progress', handler);
    return () => ipcRenderer.removeListener('vocab-enrich-progress', handler);
  },
  onVocabExportProgress: (cb) => {
    const handler = (e, d) => cb(d);
    ipcRenderer.on('vocab-export-progress', handler);
    return () => ipcRenderer.removeListener('vocab-export-progress', handler);
  },
  /** 双击 .mspack 打开 / 已经开着时再次双击：主进程把文件路径发过来 */
  // 3.3 浏览器插件发来的导入请求
  protocolPending: () => invoke('protocol:pending'),
  protocolTest: (raw) => invoke('protocol:test', raw),
  onProtocolImport: (cb) => {
    const handler = (e, req) => cb(req);
    ipcRenderer.on('protocol-import', handler);
    return () => ipcRenderer.removeListener('protocol-import', handler);
  },
  onOpenFiles: (cb) => {
    const handler = (e, d) => cb(d);
    ipcRenderer.on('open-files', handler);
    return () => ipcRenderer.removeListener('open-files', handler);
  },
  onAiDelta: (cb) => {
    const handler = (e, d) => cb(d);
    ipcRenderer.on('ai-delta', handler);
    return () => ipcRenderer.removeListener('ai-delta', handler);
  },
  onProgress: (cb) => {
    const handler = (e, d) => cb(d);
    ipcRenderer.on('progress', handler);
    return () => ipcRenderer.removeListener('progress', handler);
  },
});
