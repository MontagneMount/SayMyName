// theme-shots.cjs 追加的界面：新功能的界面截图、对比度检查和功能断言都写在这里
// go：进入界面的渲染进程 JS；wait：截图前等待毫秒；check：要算对比度的选择器；expect：功能断言（JS 表达式）
const setSelect = (sel, value) =>
  `(() => { const el = document.querySelector('${sel}'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(el, '${value}'); el.dispatchEvent(new Event('change', { bubbles: true })); })()`;
const clickText = (sel, text) =>
  `[...document.querySelectorAll('${sel}')].find((b) => b.textContent.includes('${text}')).click()`;

module.exports = [
  // 1.2.1 考试词表：选四级 → 显示进度条 → 开始，第一个词来自词表
  {
    name: 'vocab-wordlist',
    go: `(async () => { document.querySelectorAll('.tab')[2].click(); await new Promise((r) => setTimeout(r, 400)); ${setSelect('.wordlist-select', 'cet4')}; await new Promise((r) => setTimeout(r, 500)); ${clickText('.vocab-bar .btn.primary', '开始')}; })()`,
    wait: 1500,
    check: ['.wordlist-progress', '.wordlist-progress .wl-name', '.vocab-card .spell-top'],
    expect: `!!document.querySelector('.wordlist-progress') && !!document.querySelector('.vocab-card')`,
    after: `${clickText('.vocab-bar .btn', '取消')}; ${setSelect('.wordlist-select', 'bank')}`,
  },
  // 2.3.1 FSRS：默认顺序是「今日到期 + 新词」，开始后显示“新词/复习”标签和今日待复习计数；点不认识后进入揭晓页
  {
    name: 'vocab-srs',
    go: `(async () => { document.querySelectorAll('.tab')[2].click(); await new Promise((r) => setTimeout(r, 400)); ${clickText('.vocab-bar .btn.primary', '开始')}; for (let i = 0; i < 50 && !document.querySelector('.known-half.unknown'); i++) await new Promise((r) => setTimeout(r, 100)); document.querySelector('.known-half.unknown').click(); })()`,
    wait: 1500,
    check: ['.srs-today', '.srs-today b', '.tag-srs', '.result-banner'],
    expect: `!!document.querySelector('.srs-today') && !!document.querySelector('.tag-srs') && !!document.querySelector('.result-banner')`,
    after: `${clickText('.vocab-bar .btn', '取消')}`,
  },
  // 2.3.2 选择题：四种题型各截一张图，断言有 4 个选项；按 1 作答后进入揭晓页
  ...['en2zh', 'zh2en', 'listen', 'cloze'].map((kind) => ({
    name: `vocab-quiz-${kind}`,
    go: `(async () => { document.querySelectorAll('.tab')[2].click(); await new Promise((r) => setTimeout(r, 300)); ${setSelect('.quiz-type-select', '__KIND__')}; ${setSelect('.order-select', 'shuffle')}; await new Promise((r) => setTimeout(r, 400)); ${clickText('.vocab-bar .btn.primary', '开始')}; for (let i = 0; i < 60 && !document.querySelector('.quiz-option'); i++) await new Promise((r) => setTimeout(r, 100)); })()`.replace(
      '__KIND__',
      kind,
    ),
    wait: 700,
    check: [
      '.quiz-title',
      '.quiz-option',
      '.quiz-option kbd',
      kind === 'zh2en' ? '.quiz-zh' : kind === 'cloze' ? '.quiz-cloze' : '.quiz-title',
    ],
    expect: `document.querySelectorAll('.quiz-option').length === 4 && document.querySelector('.quiz-card').dataset.kind === '${kind}'`,
    after: `(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true })); await new Promise((r) => setTimeout(r, 1300)); const ok = !!document.querySelector('.result-banner'); ${clickText('.vocab-bar .btn', '取消')}; ${setSelect('.quiz-type-select', 'spell')}; ${setSelect('.order-select', 'due')}; if (!ok) throw new Error('选完没有进入揭晓页'); })()`,
  })),
  // 2.1.5 跟读历史：老格式录音已迁移（3 条），点“已跟读 3 次”打开历史，右侧显示进步曲线
  {
    name: 'study-history',
    go: `(async () => { document.querySelectorAll('.tab')[0].click(); await new Promise((r) => setTimeout(r, 500)); document.querySelector('.row-history').click(); })()`,
    wait: 900,
    check: ['.history-sentence', '.hi-time', '.hi-break', '.hi-tag', '.pc-title', '.row-history'],
    expect: `document.querySelectorAll('.history-item').length === 3 && !!document.querySelector('.history-chart') && !!document.querySelector('.progress-curve') && document.querySelector('.row-history').textContent.includes('3')`,
    after: `[...document.querySelectorAll('.history-modal .btn')].find((b) => b.textContent.includes('关闭')).click()`,
  },
  // 2.4.1 学习统计：老录音回填成 3 次跟读事件；今日卡片、折线图、生词本状态条都要出来
  {
    name: 'stats',
    go: `(async () => { ${clickText('.tab', '学习统计')}; for (let i = 0; i < 40 && !document.querySelector('.stat-card'); i++) await new Promise((r) => setTimeout(r, 100)); })()`,
    wait: 800,
    check: ['.stats-head h2', '.stat-label', '.stat-value', '.stat-sub', '.lc-tick', '.srs-legend', '.stats-foot', '.mode-btn.on', '.streak-today', '.streak-current', '.hm-legend', '.streak-rule'],
    // 2.4.2：近一年热力图 ≥ 358 格；老录音那几天是浅色格；今天没达标显示“今天还差”
    expect: `document.querySelectorAll('.stat-card').length === 4 && !!document.querySelector('.stats-wrap .line-chart') && !!document.querySelector('.srs-bar') && /跟读 3 次/.test(document.querySelector('.stats-foot').textContent) && document.querySelectorAll('.hm-cell').length >= 358 && document.querySelectorAll('.hm-cell.hm-l1').length >= 3 && /今天/.test(document.querySelector('.streak-today').textContent)`,
    after: `${clickText('.tab', '学习跟读')}`,
  },
  // 1.1.6 素材包：右键菜单有“导出为素材包”；通过 IPC 导出第一篇再导入，检查往返（配音文件也带上）
  {
    name: 'lib-menu-pack',
    go: `(async () => {
      ${clickText('.tab', '学习跟读')};
      await new Promise((r) => setTimeout(r, 300));
      const docs = await window.api.getDocs();
      const info = await window.api.vocabExportInfo();
      const out = info.dir + '/ui-test-' + Date.now() + '.mspack';
      const r = await window.api.packExport({ docIds: [docs[0].id], out });
      const im = await window.api.packImport(out);
      window.__pack = { bytes: r.bytes, n: im.docs.length, same: im.docs[0].segments.map((s) => s.text).join('|') === docs[0].segments.map((s) => s.text).join('|'), title: im.docs[0].title === docs[0].title };
      const item = document.querySelector('.lib-item');
      item.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 120, clientY: 200 }));
    })()`,
    wait: 500,
    check: ['.lib-menu button'],
    expect: `!!window.__pack && window.__pack.n === 1 && window.__pack.same && window.__pack.title && [...document.querySelectorAll('.lib-menu button')].some((b) => b.textContent.includes('导出为素材包'))`,
    after: `document.querySelector('.menu-mask').click()`,
  },
  // 1.1.1 素材库：A2 / B1 / B2 三个分级包；点一篇“导入”后变成“去学习”
  {
    name: 'library',
    go: `(async () => {
      ${clickText('.tab', '素材库')};
      for (let i = 0; i < 40 && !document.querySelector('.library-card'); i++) await new Promise((r) => setTimeout(r, 100));
      const btn = [...document.querySelectorAll('.library-card .btn.primary')].find((b) => b.textContent.trim() === '导入');
      window.__libBefore = document.querySelectorAll('.library-done').length;
      if (btn) btn.click();
      for (let i = 0; i < 40 && document.querySelectorAll('.library-done').length <= window.__libBefore; i++) await new Promise((r) => setTimeout(r, 100));
    })()`,
    wait: 600,
    check: ['.stats-head h2', '.library-title', '.library-preview', '.library-preview-zh', '.library-meta', '.level-badge', '.library-topic', '.library-foot', '.library-done', '.library-card .btn.primary'],
    expect: `['A2', 'B1', 'B2'].every((l) => document.querySelectorAll('.library-card[data-level="' + l + '"]').length >= 3) && document.querySelectorAll('.library-pack').length === 3 && document.querySelectorAll('.library-done').length > window.__libBefore`,
    after: `${clickText('.tab', '学习跟读')}`,
  },
  // 2.2.5 AI 模型：用 IPC 加一个本机 Ollama 服务（不需要 Key）和一个缺 Key 的 DeepSeek，设置页列出两行，Key 不回显
  {
    name: 'ai-models',
    go: `(async () => {
      const list = await window.api.llmList();
      for (const p of list.providers) await window.api.llmRemove(p.id);
      await window.api.llmSave({ preset: 'ollama', name: 'Ollama（本机，免费）', baseUrl: 'http://127.0.0.1:9/v1', model: 'qwen2.5:7b', needsKey: false });
      const r = await window.api.llmSave({ preset: 'deepseek', name: 'DeepSeek', model: 'deepseek-chat' }, 'sk-ui-test-key');
      window.__ai = { leaked: JSON.stringify(r).includes('sk-ui-test-key') || JSON.stringify(await window.api.getSettings()).includes('sk-ui-test-key') };
      await window.api.llmSave({ ...r.providers.find((p) => p.preset === 'deepseek') }, '');
      document.querySelector('.iconb[title="设置"]').click();
      for (let i = 0; i < 40 && document.querySelectorAll('.ai-row').length < 2; i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.ai-models').scrollIntoView({ block: 'start' });
    })()`,
    wait: 600,
    check: ['.ai-models h3', '.ai-row-name', '.ai-row-sub', '.ai-key.ok', '.ai-key.missing', '.ai-sub-title', '.ai-usage', '.ai-del'],
    expect: `document.querySelectorAll('.ai-row').length === 2 && !window.__ai.leaked && !!document.querySelector('.ai-key.missing') && document.querySelectorAll('.ai-models select').length >= 5`,
    after: `(async () => { const list = await window.api.llmList(); for (const p of list.providers) await window.api.llmRemove(p.id); })()`,
  },
];
