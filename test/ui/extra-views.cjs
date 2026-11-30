// theme-shots.cjs 追加的界面：新功能的界面截图、对比度检查和功能断言都写在这里
// go：进入界面的渲染进程 JS；wait：截图前等待毫秒；check：要算对比度的选择器；expect：功能断言（JS 表达式）
const setSelect = (sel, value) =>
  `(() => { const el = document.querySelector('${sel}'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(el, '${value}'); el.dispatchEvent(new Event('change', { bubbles: true })); })()`;
const clickText = (sel, text) =>
  `[...document.querySelectorAll('${sel}')].find((b) => b.textContent.includes('${text}')).click()`;

const setText = (sel, text) =>
  `(() => { const el = document.querySelector('${sel}'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(el, ${JSON.stringify(text)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`;

const setInput = (sel, value) =>
  `(() => { const el = document.querySelector('${sel}'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, ${value}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`;

// 2.2.4 用：主进程里起一个假的 OpenAI 兼容服务，按 SSE 一段段吐出讲解（不联网、不花钱）
const EXPLAIN_MD = [
  '### 句子结构',
  '主干是 **主语 + 谓语 + 宾语**，后面接时间状语。',
  '### 重点词汇和短语',
  '- **sentence** n. 句子',
  '- `look forward to` 期待',
  '### 语法点',
  '- 一般现在时表示习惯',
  '### 仿写例句',
  '1. I read every morning. —— 我每天早上读书。',
  '2. She walks to work. —— 她走路上班。',
].join('\n');
const CORRECT_REPLY = {
  corrected: 'Yesterday I went to the park with my friend and we really enjoyed it.',
  edits: [
    { from: 'go', to: 'went', type: 'grammar', reason_zh: '说昨天的事要用过去时' },
    { from: 'very enjoy', to: 'really enjoyed', type: 'chinglish', reason_zh: 'very 不能直接修饰动词，用 really' },
  ],
  alternatives: [{ text: 'We had a great time at the park.', note_zh: '更自然的口语说法' }],
  overall_zh: '注意时态和副词搭配。',
};
const EXAM_REPLY = {
  fc: 6,
  lr: 6.5,
  gra: 5.5,
  fc_zh: '能连续表达，偶尔停顿找词。',
  lr_zh: '用词基本准确，可以多用话题词汇。',
  gra_zh: '简单句为主，时态偶有错误。',
  strengths_zh: ['回答切题', '能举例说明'],
  improve_zh: ['多用复合句', 'Part 2 按提示点展开'],
  better_answer: { question: 'What kind of music do you enjoy?', answer: 'I am really into indie pop because the lyrics feel personal.' },
};
const RETELL_REPLY = {
  points: [
    { point: 'The speaker gets up early', hit: true, evidence: 'I get up early' },
    { point: 'Has breakfast with family', hit: false, evidence: '' },
  ],
  language: { score: 68, comments_zh: '句子完整，但时态有混用。' },
  better: [{ yours: 'I very like coffee', better: 'I really like coffee', why_zh: 'very 不能直接修饰动词' }],
  total: 64,
  overall_zh: '主线讲清楚了，细节漏了一些。',
};
// 1.1.5 AI 生成素材：一篇简单短文（目标选 C1 时复核会提示偏简单）
const GEN_REPLY = {
  title: 'A Day at the Market',
  paragraphs: [
    'On Saturday morning I go to the market with my mother. We buy fruit, bread and some fresh fish.',
    'The market is busy and noisy, but I like it. After that we have tea in a small cafe near the station.',
  ],
  keywords: ['market', 'fresh fish', 'busy'],
};
let fakeAi = null;
function startFakeAi() {
  if (fakeAi) return fakeAi;
  const http = require('http');
  fakeAi = new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', async () => {
        let j = {};
        try {
          j = JSON.parse(body);
        } catch (_) {}
        // 按 DeepSeek 的接口形状回复（主测服务）：要 Bearer Key，路径 /v1/chat/completions，错误体 { error: { message, type } }
        if (req.url !== '/v1/chat/completions' || !/^Bearer sk-/.test(req.headers.authorization || '')) {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Authentication Fails (no such user)', type: 'authentication_error', param: null, code: 'invalid_request_error' } }));
          return;
        }
        const dsHead = { id: 'fake-' + Date.now(), created: Math.floor(Date.now() / 1000), model: j.model || 'deepseek-chat', system_fingerprint: 'fp_fake' };
        const dsUsage = { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 120 };
        if (!j.stream) {
          // 2.2.2 模考评分 / 2.2.3 纠错：非流式 JSON
          const sys0 = (j.messages && j.messages[0] && j.messages[0].content) || '';
          const content = /IELTS Speaking examiner/.test(sys0)
            ? EXAM_REPLY
            : /retold it from memory/.test(sys0)
              ? RETELL_REPLY
              : /original English learning materials/.test(sys0)
                ? GEN_REPLY
                : CORRECT_REPLY;
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              ...dsHead,
              object: 'chat.completion',
              choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(content) }, logprobs: null, finish_reason: 'stop' }],
              usage: dsUsage,
            }),
          );
          return;
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const sys = (j.messages && j.messages[0] && j.messages[0].content) || '';
        const reply = /practise speaking/.test(sys)
          ? 'Sure! One iced latte coming up. Would you like it large or medium?'
          : EXPLAIN_MD;
        const chunk = (choices, extra) => 'data: ' + JSON.stringify({ ...dsHead, object: 'chat.completion.chunk', choices, ...extra }) + '\n\n';
        res.write(': keep-alive\n\n');
        res.write(chunk([{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }]));
        for (const piece of reply.match(/[\s\S]{1,12}/g)) {
          res.write(chunk([{ index: 0, delta: { content: piece }, finish_reason: null }]));
          await new Promise((r) => setTimeout(r, 15));
        }
        res.write(chunk([{ index: 0, delta: { content: '' }, finish_reason: 'stop' }]));
        if (j.stream_options && j.stream_options.include_usage) res.write(chunk([], { usage: dsUsage }));
        res.end('data: [DONE]\n\n');
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv.address().port));
    srv.unref();
  });
  return fakeAi;
}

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
  // Q14：整句 / 短语表达和单词分开复习：加一条表达，「复习内容」选「整句 / 短语表达」后开始，只复习这条；选「单词」时不出现
  {
    name: 'vocab-phrases',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await window.api.vocabAdd({ word: 'take it for granted', reason: 'manual', sentence: 'Do not take it for granted.', senZh: '' });
      document.querySelectorAll('.tab')[2].click();
      await sleep(400);
      ${setSelect('.kind-select', 'phrase')};
      await sleep(200);
      ${clickText('.vocab-bar .btn.primary', '开始')};
      for (let i = 0; i < 30 && !document.querySelector('.vocab-card'); i++) await sleep(100);
      await sleep(300);
      window.__phraseCard = document.querySelector('.vocab-card') ? document.querySelector('.vocab-card').textContent : '';
      ${clickText('.vocab-bar .btn', '取消')};
      await sleep(200);
      ${setSelect('.kind-select', 'word')};
      await sleep(200);
      ${clickText('.vocab-bar .btn.primary', '开始')};
      await sleep(600);
      window.__wordCard = document.querySelector('.vocab-card') ? document.querySelector('.vocab-card').textContent : '';
      ${clickText('.vocab-bar .btn', '取消')};
      await sleep(200);
      ${setSelect('.kind-select', 'phrase')};
      await sleep(200);
    })()`,
    wait: 400,
    check: ['.kind-select', '.vocab-bar'],
    expect: `document.querySelector('.kind-select').value === 'phrase' && window.__phraseCard.includes('第 1 / 1 个') && !window.__wordCard.includes('第 1 / 1 个')`,
    after: `(async () => { ${setSelect('.kind-select', 'word')}; await window.api.vocabRemove('take it for granted'); })()`,
  },
  // Q59：自动无障碍扫描：逐个主界面 + 设置扫一遍（按钮有名称、表单控件有标签、图片有 alt、弹窗有名称、没有 tabindex>0）
  {
    name: 'a11y-scan',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const issues = [];
      const scan = (where) => { for (const i of window.__msA11yScan(document.body)) issues.push(where + ' ' + i.rule + ' ' + i.selector); };
      const tabs = [...document.querySelectorAll('.tab')];
      for (let i = 0; i < tabs.length; i++) {
        document.querySelectorAll('.tab')[i].click();
        await sleep(700);
        scan('tab' + i);
      }
      document.querySelector('.top-right .iconb[title="设置"]').click();
      await sleep(600);
      scan('settings');
      ${clickText('.tab', '学习跟读')};
      await sleep(300);
      window.__a11yIssues = [...new Set(issues)];
      window.__diag = window.__a11yIssues.join(' ; ');
    })()`,
    wait: 300,
    check: ['.tab'],
    expect: `window.__a11yIssues.length === 0`,
  },
  // Q89：axe-core（开发依赖，不进安装包）按 WCAG 2.0 / 2.1 A + AA（含对比度）和最佳实践扫每个主界面和设置；
  // axe 的源码在主进程里读出来注入页面；WCAG 违规和严重 / 关键级别的问题必须为 0，其余最佳实践问题只记在诊断里
  {
    name: 'axe-scan',
    go: async () => {
      const fs = require('fs');
      const { webContents } = require('electron');
      const src = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
      await webContents.getAllWebContents()[0].executeJavaScript(`(window.axe || (0, eval)(${JSON.stringify(src)}), 0)`);
      return `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const found = [];
        const run = async (where) => {
          const r = await window.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
            // 单页应用：没有 h1、提示条不在 landmark 里不算问题，其余最佳实践照查
            rules: { 'page-has-heading-one': { enabled: false }, region: { enabled: false } },
          });
          for (const v of r.violations) found.push({ where, id: v.id, impact: v.impact, wcag: v.tags.some((t) => /^wcag/.test(t)), n: v.nodes.length, sel: v.nodes.slice(0, 2).map((x) => x.target.join(' ')).join(' | ') });
        };
        const tabs = [...document.querySelectorAll('.tab')];
        for (let i = 0; i < tabs.length; i++) {
          document.querySelectorAll('.tab')[i].click();
          await sleep(800);
          await run('tab' + i);
        }
        document.querySelector('.top-right .iconb[title="设置"]').click();
        await sleep(700);
        await run('settings');
        ${clickText('.tab', '学习跟读')};
        window.__axe = found;
        window.__diag = 'axe ' + window.axe.version + ' tabs=' + tabs.length + ' viol=' + found.length + ' ; ' + found.map((f) => f.where + ' ' + f.id + '(' + f.impact + ') x' + f.n + ' ' + f.sel).join(' ; ');
      })()`;
    },
    wait: 300,
    check: ['.tab'],
    expect: `window.__axe.length >= 0 && window.__axe.filter((f) => f.wcag || f.impact === 'critical' || f.impact === 'serious').length === 0`,
  },
  // Q59：键盘走通主要流程：真的按 Tab（sendInputEvent），顶栏所有标签都能依次聚焦、每个聚焦的元素都有可见焦点环；
  // 再 Tab 到学习页的某一句、按 Enter 选中它（不用鼠标）
  {
    name: 'a11y-keyboard',
    go: async () => {
      const { webContents } = require('electron');
      const wc = webContents.getAllWebContents()[0];
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const ev = (js) => wc.executeJavaScript(js);
      const press = async (key, modifiers = []) => {
        wc.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers });
        wc.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers });
        await sleep(110);
      };
      const info = () =>
        ev(`(() => { const a = document.activeElement; const cs = getComputedStyle(a); return { tag: a.tagName, cls: String(a.className), name: a.getAttribute('aria-label') || a.title || (a.textContent || '').trim().slice(0, 20), ring: cs.boxShadow !== 'none' || (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0), row: a.classList.contains('row-tap') ? a.querySelector('.row-idx').textContent : '' }; })()`);
      // 在较慢的机器上偶尔会丢按键（窗口一时没拿到焦点），整套最多重试 3 次
      const attempt = async () => {
        wc.focus();
        await ev(`document.querySelectorAll('.tab')[0].click(); new Promise((r) => setTimeout(r, 400))`);
        await ev(`document.activeElement && document.activeElement.blur()`);
        const total = await ev(`document.querySelectorAll('.tab').length`);
        const seen = new Set();
        const noRing = [];
        let steps = 0;
        for (; steps < 80 && seen.size < total; steps++) {
          await press('Tab');
          const a = await info();
          if (!a.ring) noRing.push(a.tag + '.' + a.cls);
          if (/\btab\b/.test(a.cls)) seen.add(a.name);
        }
        // 再往下 Tab，找到第 2 句那一行，按 Enter 选中
        let rowHit = '';
        for (let i = 0; i < 120 && rowHit !== '2'; i++) {
          await press('Tab');
          const a = await info();
          if (!a.ring) noRing.push(a.tag + '.' + a.cls);
          rowHit = a.row;
        }
        await press('Enter');
        await sleep(300);
        const active = await ev(`(document.querySelector('.sentence-row.active .row-idx') || {}).textContent || ''`);
        return { seen: seen.size, total, steps, noRing: [...new Set(noRing)], rowHit, active };
      };
      let r;
      for (let n = 0; n < 3; n++) {
        r = await attempt();
        r.tries = n + 1;
        if (r.seen === r.total && r.noRing.length === 0 && r.rowHit === '2' && r.active === '2') break;
      }
      return `(() => { window.__kb = ${JSON.stringify(r)}; window.__diag = ${JSON.stringify(JSON.stringify(r))}; document.activeElement && document.activeElement.blur(); })()`;
    },
    wait: 300,
    check: ['.tab'],
    expect: `window.__kb.seen === window.__kb.total && window.__kb.noRing.length === 0 && window.__kb.rowHit === '2' && window.__kb.active === '2'`,
    after: `document.querySelectorAll('.sentence-row .row-tap')[0].click()`,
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
    check: ['.history-sentence', '.hi-time', '.hi-break', '.hi-tag', '.pc-title', '.pace-curve', '.row-history'],
    expect: `document.querySelectorAll('.history-item').length === 3 && !!document.querySelector('.history-chart') && !!document.querySelector('.progress-curve') && document.querySelector('.pace-avg')?.textContent === '110' && document.querySelector('.row-history').textContent.includes('3')`,
    after: `[...document.querySelectorAll('.history-modal .btn')].find((b) => b.textContent.includes('关闭')).click()`,
  },
  // 2.1.4 A/B 对比：有录音的句子点「A/B」出现对比条，可以切换交替 / 循环交替 / 叠加
  {
    name: 'study-ab',
    go: `(async () => { document.querySelector('.row-ab:not([disabled])').click(); await new Promise((r) => setTimeout(r, 300)); ${clickText('.ab-modes .mode-btn', '叠加')}; })()`,
    wait: 900,
    check: ['.ab-bar', '.ab-title', '.ab-step', '.ab-modes', '.ab-stop', '.row-ab'],
    expect: `document.querySelectorAll('.ab-modes .mode-btn').length === 3 && document.querySelector('.ab-modes .mode-btn.on').textContent === '叠加' && !!document.querySelector('.row-ab.on')`,
    after: `(async () => { document.querySelector('.ab-stop').click(); await new Promise((r) => setTimeout(r, 200)); if (document.querySelector('.ab-bar')) throw new Error('对比条没关掉'); })()`,
  },
  // 2.4.1 学习统计：老录音回填成 3 次跟读事件；今日卡片、折线图、生词本状态条都要出来
  {
    name: 'stats',
    go: `(async () => { ${clickText('.tab', '学习统计')}; for (let i = 0; i < 40 && !document.querySelector('.stat-card'); i++) await new Promise((r) => setTimeout(r, 100)); })()`,
    wait: 800,
    check: [
      '.stats-head h2',
      '.stat-label',
      '.stat-value',
      '.stat-sub',
      '.lc-tick',
      '.srs-legend',
      '.stats-foot',
      '.mode-btn.on',
      '.streak-today',
      '.streak-current',
      '.hm-legend',
      '.streak-rule',
    ],
    // 2.4.2：近一年热力图 ≥ 358 格；老录音那几天是浅色格；今天没达标显示“今天还差”
    expect: `document.querySelectorAll('.stat-card').length === 4 && !!document.querySelector('.stats-wrap .line-chart') && !!document.querySelector('.srs-bar') && /跟读 3 次/.test(document.querySelector('.stats-foot').textContent) && document.querySelectorAll('.hm-cell').length >= 358 && document.querySelectorAll('.hm-cell.hm-l1').length >= 3 && /今天/.test(document.querySelector('.streak-today').textContent)`,
    after: `${clickText('.tab', '学习跟读')}`,
  },
  // 1.1.6 素材包：右键菜单有“导出素材”（Q84）；通过 IPC 导出第一篇再导入，检查往返（配音文件也带上）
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
    expect: `!!window.__pack && window.__pack.n === 1 && window.__pack.same && window.__pack.title && [...document.querySelectorAll('.lib-menu button')].some((b) => b.textContent.includes('导出素材'))`,
    after: `document.querySelector('.menu-mask').click()`,
  },
  // 1.1.6 打开素材包先逐篇选择：50 篇的分级包显示来源 / 许可证 / 作者，带搜索；搜 market 只剩含 market 的篇目
  {
    name: 'pack-pick',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      ${clickText('.tab', '学习跟读')};
      await sleep(200);
      S.getState().importPaths([${JSON.stringify(require('path').resolve(__dirname, '..', '..', 'resources', 'packs', 'cefr-a2.mspack'))}]);
      for (let i = 0; i < 40 && !document.querySelector('.pack-pick-modal'); i++) await sleep(100);
      window.__pick = { total: document.querySelectorAll('.web-pack-item').length, checked: document.querySelectorAll('.web-pack-item input:checked').length };
      ${setInput('.pack-search', "'market'")};
      await sleep(300);
    })()`,
    wait: 300,
    check: ['.pack-pick-modal', '.pack-search', '.web-pack-item'],
    expect: `(() => { const m = document.querySelector('.pack-pick-modal'); const titles = [...m.querySelectorAll('.web-pack-title')].map((x) => x.textContent); return window.__pick.total === 50 && window.__pick.checked >= 49 && /CC0 公有领域/.test(m.querySelector('.web-pack-source').textContent) && /来源：原创/.test(m.querySelector('.web-pack-source').textContent) && titles.length >= 1 && titles.length < 50 && titles.includes('The Weekend Market') && /全选筛出的 \\d+ 篇（共 50 篇）/.test(m.querySelector('.web-pack-all').textContent) && !/网页版/.test(m.textContent); })()`,
    after: `window.__msStore.getState().closePackPick()`,
  },
  // 1.1.6 逐篇选择后导入：自己导出的包（1 篇）→ 选择框 → 导入所选 → 列表多 1 篇；结束后删掉
  {
    name: 'pack-pick-import',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      const docs = await window.api.getDocs();
      const info = await window.api.vocabExportInfo();
      const out = info.dir + '/ui-pick-' + Date.now() + '.mspack';
      await window.api.packExport({ docIds: [docs[0].id], out });
      window.__pickDocsPrev = S.getState().docs; // 导入后 store 会从主进程重新拉列表，结束后恢复成原来的列表，免得后面的视图点到别的素材
      window.__pickPrev = S.getState().activeId; // 结束后切回原来的素材，后面的视图（历史、A/B）要用它
      window.__pickBefore = (await window.api.getDocs()).length; // 用主进程里的篇数：之前的视图可能直接走 IPC 导入过
      S.getState().importPaths([out]);
      for (let i = 0; i < 40 && !document.querySelector('.pack-pick-modal'); i++) await sleep(100);
      window.__pickGo = document.querySelector('.web-pack-go').textContent;
      window.__pickFilter = !!document.querySelector('.pack-search');
      document.querySelector('.web-pack-go').click();
      for (let i = 0; i < 60 && S.getState().docs.length <= window.__pickBefore; i++) await sleep(100);
      window.__pickAfter = S.getState().docs.length;
      window.__pickId = S.getState().activeId;
      window.__pickPack = S.getState().doc && S.getState().doc.pack ? S.getState().doc.pack.docId : '';
      window.__pickSrc = docs[0].id;
    })()`,
    wait: 400,
    check: ['.lib-item'],
    expect: `window.__pickGo === '导入所选（1 篇）' && !window.__pickFilter && window.__pickAfter === window.__pickBefore + 1 && !document.querySelector('.pack-pick-modal') && window.__pickPack === window.__pickSrc && !!document.querySelector('.doc-pack') && document.querySelector('.doc-pack').textContent.startsWith('来自「')`,
    after: `(async () => { const S = window.__msStore; await window.api.removeDoc(window.__pickId); S.setState({ docs: window.__pickDocsPrev }); await S.getState().selectDoc(window.__pickPrev); })()`,
  },
  // Q5 / Q60：第一次启动自动导入的示范素材（带配音，不联网也能播）：学习页标「来自「新手示范」」，引导第 2 步提到它
  // 2026-11-30：示范配音是 Piper 预录的，ttsStandIn 顶替默认音色
  {
    name: 'demo-seed',
    go: async () => {
      const r = global.__smokeSeedDemo();
      return `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const S = window.__msStore;
        window.__demoDocsPrev = S.getState().docs;
        window.__demoPrev = S.getState().activeId;
        window.__demoId = ${JSON.stringify(r.doc ? r.doc.id : '')};
        S.setState({ docs: await window.api.getDocs() });
        await S.getState().selectDoc(window.__demoId);
        const st = S.getState();
        window.__demoReady = !!st.doc && st.doc.segments.every((x) => x.ttsFile && (x.ttsVoice === st.settings.voice || x.ttsStandIn === st.settings.voice) && x.ttsRate === st.settings.rate);
        for (let i = 0; i < 30 && !document.querySelector('[data-tour="play"]'); i++) await sleep(100);
        st.startTour();
        for (let i = 0; i < 30 && !document.querySelector('.tour-next'); i++) await sleep(100);
        if (document.querySelector('[data-tour="import"]')) document.querySelector('.tour-next').click();
        await sleep(300);
      })()`;
    },
    wait: 400,
    check: ['.doc-pack', '.tour-card', '.tour-body'],
    expect: `window.__demoReady && document.querySelector('.doc-pack').textContent.includes('新手示范') && document.querySelector('.tour-body').textContent.includes('Welcome to Shadowing')`,
    after: `(async () => { const S = window.__msStore; S.setState({ tourOn: false }); await window.api.removeDoc(window.__demoId); S.setState({ docs: window.__demoDocsPrev }); await S.getState().selectDoc(window.__demoPrev); })()`,
  },
  // 审查 2026-11-17：一次选两个 .mspack，两个包依次弹选择框（之前只剩最后一个）；第一个取消，第二个标「后面还有」之前先显示
  {
    name: 'pack-pick-multi',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      const docs = await window.api.getDocs();
      const info = await window.api.vocabExportInfo();
      const a = info.dir + '/ui-multi-a-' + Date.now() + '.mspack';
      const b = info.dir + '/ui-multi-b-' + Date.now() + '.mspack';
      await window.api.packExport({ docIds: [docs[0].id], out: a, title: 'Multi A' });
      await window.api.packExport({ docIds: [docs[docs.length > 1 ? 1 : 0].id], out: b, title: 'Multi B' });
      S.getState().importPaths([a, b]);
      for (let i = 0; i < 60 && !(S.getState().packQueue || []).length; i++) await sleep(100);
      await sleep(200);
      window.__multiFirst = document.querySelector('.pack-pick-modal .modal-title').textContent;
      window.__multiQueue = (S.getState().packQueue || []).length;
    })()`,
    wait: 300,
    check: ['.pack-pick-modal', '.pack-queue-note'],
    expect: `window.__multiQueue === 1 && window.__multiFirst.includes('后面还有 1 个包')`,
    after: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      S.getState().closePackPick();
      await sleep(300);
      window.__multiSecond = !!document.querySelector('.pack-pick-modal') && !document.querySelector('.pack-queue-note');
      S.getState().closePackPick();
      await sleep(200);
      if (!window.__multiSecond || document.querySelector('.pack-pick-modal')) throw new Error('第二个包没有接着弹出');
    })()`,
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
    check: [
      '.stats-head h2',
      '.library-title',
      '.library-preview',
      '.library-preview-zh',
      '.library-meta',
      '.level-badge',
      '.library-topic',
      '.library-foot',
      '.library-done',
      '.library-card .btn.primary',
    ],
    expect: `['A2', 'B1', 'B2'].every((l) => document.querySelectorAll('.library-card[data-level="' + l + '"]').length >= 3) && document.querySelectorAll('.library-pack').length === 4 && document.querySelectorAll('.library-done').length > window.__libBefore`,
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
    check: [
      '.ai-models h3',
      '.ai-row-name',
      '.ai-row-sub',
      '.ai-key.ok',
      '.ai-key.missing',
      '.ai-sub-title',
      '.ai-usage',
      '.ai-del',
    ],
    expect: `document.querySelectorAll('.ai-row').length === 2 && !window.__ai.leaked && !!document.querySelector('.ai-key.missing') && document.querySelectorAll('.ai-models select').length >= 5 && (() => { const opts = [...document.querySelectorAll('.ai-models .inline select option')].map((o) => o.textContent); const ds = opts.find((t) => t.startsWith('DeepSeek')); return opts[0] === ds && ds.includes('（推荐 · 已验证）') && !ds.includes('（未验证）') && document.querySelector('.ai-models .inline select').value === 'deepseek' && ['OpenAI', 'Claude', 'Gemini', 'Grok', 'Kimi', '通义千问', 'Ollama'].every((n) => opts.some((t) => t.includes(n) && t.includes('（未验证）'))); })() && !!document.querySelector('.ai-unverified') && [...document.querySelectorAll('.ai-models select')].slice(1).every((sel) => sel.options[0].textContent.includes('默认（DeepSeek）')) && document.querySelector('.ai-models .setting-desc').textContent.includes('个人 API Key，调用费用由服务商向你收取')`,
    after: `(async () => { const list = await window.api.llmList(); for (const p of list.providers) await window.api.llmRemove(p.id); })()`,
  },
  // 2.2.4 AI 讲解：接上假服务，学习页句子菜单 → AI 讲解 → 抽屉流式出内容；关掉再开一次走缓存
  // Q1（2026-11-23）：「帮助 / 关于」显示维护者联系邮箱，不再显示原版反馈邮箱
  {
    name: 'about-contact',
    go: `(async () => {
      document.querySelector('.iconb[title="帮助 / 关于"]').click();
      for (let i = 0; i < 30 && !document.querySelector('.about-mail'); i++) await new Promise((r) => setTimeout(r, 100));
    })()`,
    wait: 300,
    check: ['.about-modal', '.about-name', '.about-mail', '.about-credits'],
    expect: `document.querySelector('.about-mail').textContent === 'wang19903387297@gmail.com' && document.querySelector('.about-name').textContent === 'M-shadow Studio' && !document.querySelector('.about-modal').textContent.includes('zxq2933@qq.com') && document.querySelector('.about-modal').textContent.includes('维护者联系')`,
    after: `(async () => { const b = document.querySelector('.about-modal .btn.primary'); if (b) b.click(); })()`,
  },
  {
    name: 'ai-explain',
    go: async () => {
      const port = await startFakeAi();
      return `(async () => {
        const list = await window.api.llmList();
        for (const p of list.providers) await window.api.llmRemove(p.id);
        const r = await window.api.llmSave({ preset: 'deepseek', name: '测试服务', baseUrl: 'http://127.0.0.1:${port}/v1', model: 'fake-explain', needsKey: true }, 'sk-fake-deepseek');
        await window.api.llmRoutes({ explain: r.saved });
        document.querySelectorAll('.tab')[0].click();
        for (let i = 0; i < 40 && !document.querySelector('.seg-more'); i++) await new Promise((r) => setTimeout(r, 100));
        const open = async () => {
          document.querySelector('.seg-more').click();
          await new Promise((r) => setTimeout(r, 150));
          document.querySelector('.seg-menu-ai').click();
          for (let i = 0; i < 60 && document.querySelector('.explain-drawer')?.dataset.state !== 'done'; i++) await new Promise((r) => setTimeout(r, 100));
          return document.querySelector('.explain-drawer')?.dataset.state;
        };
        window.__ex = { first: await open() };
        window.__ex.firstMeta = document.querySelector('.explain-meta').textContent;
        document.querySelector('.explain-head .iconb').click();
        await new Promise((r) => setTimeout(r, 200));
        window.__ex.second = await open();
        window.__ex.secondMeta = document.querySelector('.explain-meta').textContent;
      })()`;
    },
    wait: 400,
    check: [
      '.explain-title',
      '.explain-sentence',
      '.explain-zh',
      '.md h4',
      '.md li',
      '.md strong',
      '.md p',
      '.explain-meta',
      '.explain-foot .btn',
    ],
    expect: `window.__ex.first === 'done' && /刚刚生成/.test(window.__ex.firstMeta) && /来自缓存/.test(window.__ex.secondMeta) && document.querySelectorAll('.explain-md h4').length === 4 && document.querySelectorAll('.explain-md li').length === 5`,
    after: `(async () => { document.querySelector('.explain-head .iconb').click(); const list = await window.api.llmList(); for (const p of list.providers) await window.api.llmRemove(p.id); })()`,
  },
  // Q8：AI 用量提醒阈值（可选，只提醒不拦截）：上一个视图用假服务产生了用量，设成 1 tokens 后显示「今天已超过」
  {
    name: 'ai-usage-alert',
    go: async () => {
      const port = await startFakeAi();
      return `(async () => {
        const S = window.__msStore;
        const list = await window.api.llmList();
        for (const p of list.providers) await window.api.llmRemove(p.id);
        await window.api.llmSave({ preset: 'deepseek', name: '测试服务', baseUrl: 'http://127.0.0.1:${port}/v1', model: 'fake-explain', needsKey: true }, 'sk-fake-deepseek');
        document.querySelector('.iconb[title="设置"]').click();
        for (let i = 0; i < 40 && !document.querySelector('.ai-usage-limit'); i++) await new Promise((r) => setTimeout(r, 100));
        ${setInput('.ai-usage-limit', "'1'")};
        document.querySelector('.ai-usage-limit').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        for (let i = 0; i < 40 && !(S.getState().settings.llmUsageAlert === 1 && document.querySelector('.ai-usage-over')); i++) await new Promise((r) => setTimeout(r, 100));
        document.querySelector('.ai-usage-alert').scrollIntoView({ block: 'center' });
      })()`;
    },
    wait: 400,
    check: ['.ai-usage', '.ai-usage-alert', '.ai-usage-limit', '.ai-usage-over'],
    expect: `window.__msStore.getState().settings.llmUsageAlert === 1 && document.querySelector('.ai-usage-limit').value === '1'`,
    after: `(async () => {
      await window.__msStore.getState().patchSettings({ llmUsageAlert: 0 });
      const list = await window.api.llmList();
      for (const p of list.providers) await window.api.llmRemove(p.id);
      ${clickText('.tab', '学习跟读')};
    })()`,
  },
  // 2.2.4 没配模型时：抽屉提示去设置
  {
    name: 'ai-explain-empty',
    go: `(async () => {
      document.querySelectorAll('.tab')[0].click();
      for (let i = 0; i < 40 && !document.querySelector('.seg-more'); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.seg-more').click();
      await new Promise((r) => setTimeout(r, 150));
      document.querySelector('.seg-menu-ai').click();
    })()`,
    wait: 600,
    check: ['.explain-empty-title', '.explain-empty-hint', '.explain-empty .btn.primary'],
    expect: `document.querySelector('.explain-drawer').dataset.state === 'nollm'`,
    after: `document.querySelector('.explain-head .iconb').click()`,
  },
  // 2.2.3 纠错：AI 练习页 → 填入示例 → 开始纠错 → 词级 diff、逐条说明、更地道说法
  {
    name: 'ai-correct',
    go: async () => {
      const port = await startFakeAi();
      return `(async () => {
        const list = await window.api.llmList();
        for (const p of list.providers) await window.api.llmRemove(p.id);
        await window.api.llmSave({ preset: 'deepseek', name: '测试服务', baseUrl: 'http://127.0.0.1:${port}/v1', model: 'fake-correct', needsKey: true }, 'sk-fake-deepseek');
        ${clickText('.tab', 'AI 练习')};
        for (let i = 0; i < 40 && !document.querySelector('.ai-tabs'); i++) await new Promise((r) => setTimeout(r, 100));
        ${clickText('.ai-tabs .mode-btn', '语法纠错')};
        await new Promise((r) => setTimeout(r, 100));
        const ta = document.querySelector('.corr-card .corr-input');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Yesterday I go to the park with my friend and we very enjoy it.');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 100));
        ${clickText('.corr-actions .btn.primary', '开始纠错')};
        for (let i = 0; i < 60 && !document.querySelector('.corr-diff'); i++) await new Promise((r) => setTimeout(r, 100));
      })()`;
    },
    wait: 400,
    check: [
      '.stats-head h2',
      '.corr-title',
      '.corr-input',
      '.corr-hint',
      '.corr-count',
      '.corr-overall',
      '.corr-diff span',
      '.corr-del',
      '.corr-ins',
      '.corr-label',
      '.corr-type',
      '.corr-type.t-chinglish',
      '.corr-from',
      '.corr-to',
      '.corr-reason',
      '.corr-alt-text',
      '.corr-alt-note',
      '.corr-foot',
      '.mode-btn.on',
    ],
    expect: `document.querySelectorAll('.corr-edits li').length === 2 && document.querySelector('.corr-del').textContent.trim() === 'go' && document.querySelector('.corr-ins').textContent.trim() === 'went' && /改了 2 处/.test(document.querySelector('.corr-count').textContent) && !!document.querySelector('.corr-add')`,
    after: `(async () => { const list = await window.api.llmList(); for (const p of list.providers) await window.api.llmRemove(p.id); ${clickText('.tab', '学习跟读')}; })()`,
  },
  // 2.2.1 对话陪练：角色列表
  {
    name: 'ai-chat-roles',
    go: `(async () => {
      ${clickText('.tab', 'AI 练习')};
      for (let i = 0; i < 40 && document.querySelectorAll('.chat-role').length < 6; i++) await new Promise((r) => setTimeout(r, 100));
    })()`,
    wait: 300,
    check: [
      '.corr-title',
      '.chat-pick-hint',
      '.chat-role-name',
      '.chat-role-en',
      '.chat-role-scene',
      '.level-badge',
      '.corr-label',
      '.ai-tabs .mode-btn.on',
      '.ai-tabs .mode-btn:not(.on)',
    ],
    expect: `document.querySelectorAll('.chat-role').length === 6 && !!document.querySelector('.chat-role[data-role="barista"]')`,
  },
  // 2.2.1 对话陪练：选咖啡店店员 → 开场白 → 发一句 → 流式回复 → 纠错我的发言
  {
    name: 'ai-chat',
    go: async () => {
      const port = await startFakeAi();
      global.__smokeSaveTo = require('path').join(require('os').tmpdir(), 'ms-chat-summary-' + Date.now() + '.md');
      return `(async () => {
        const list = await window.api.llmList();
        for (const p of list.providers) await window.api.llmRemove(p.id);
        await window.api.llmSave({ preset: 'deepseek', name: '测试服务', baseUrl: 'http://127.0.0.1:${port}/v1', model: 'fake-chat', needsKey: true }, 'sk-fake-deepseek');
        ${clickText('.tab', 'AI 练习')};
        const until = async (fn, ms) => { for (let t = 0; t < ms && !fn(); t += 100) await new Promise((r) => setTimeout(r, 100)); };
        // 等「未配置 AI」提示消失、角色列表出现（深色主题那轮偶尔慢一拍）
        await until(() => !document.querySelector('.ai-banner') && document.querySelector('.chat-role[data-role="barista"]'), 8000);
        document.querySelector('.chat-role[data-role="barista"]').click();
        await until(() => document.querySelector('.chat-input'), 4000);
        await new Promise((r) => setTimeout(r, 200));
        const ta = document.querySelector('.chat-input');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Yesterday I go to the park. Can I have a iced latte?');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 100));
        ${clickText('.chat-input-row .btn.primary', '发送')};
        // 等第二条 AI 回复流式输出完整（含纠正内容），而不只是气泡出现
        await until(() => { const m = document.querySelectorAll('.chat-msg.ai'); return m.length >= 2 && /large or medium/.test(m[1].textContent); }, 10000);
        await new Promise((r) => setTimeout(r, 300));
        ${clickText('.chat-head-actions .btn', '纠错我的发言')};
        await until(() => document.querySelector('.chat-report .corr-diff'), 10000);
        // Q17：对话默认不自动保存，手动保存练习摘要
        document.querySelector('.chat-save-summary').click();
        await until(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('已保存到练习记录')), 4000);
        window.__chatSaved = [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('已保存到练习记录'));
      })()`;
    },
    wait: 400,
    check: [
      '.chat-head .corr-title',
      '.chat-head-sub',
      '.chat-msg.ai .chat-bubble',
      '.chat-msg.me .chat-bubble',
      '.chat-head-actions .btn',
      '.chat-save-summary',
      '.chat-input',
      '.chat-report .corr-label',
      '.chat-report .corr-ins',
    ],
    expect: `window.__chatSaved && !document.querySelector('.ai-banner') && document.querySelectorAll('.chat-msg.ai').length === 2 && document.querySelectorAll('.chat-msg.me').length === 1 && /large or medium/.test(document.querySelectorAll('.chat-msg.ai')[1].textContent) && !!document.querySelector('.chat-report .corr-diff')`,
    after: `(async () => { ${clickText('.chat-head-actions .btn', '换个角色')}; const list = await window.api.llmList(); for (const p of list.providers) await window.api.llmRemove(p.id); ${clickText('.tab', '学习跟读')}; })()`,
  },
  // Q90 练习记录：AI 练习页「练习记录」→ 列表（新的在前）→ 点一条看摘要 → 导出 Markdown → 删除（先确认）
  {
    name: 'practice-records',
    go: async () => {
      global.__smokeSaveTo = require('path').join(require('os').tmpdir(), 'ms-pr-export-' + Date.now() + '.md');
      return `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const until = async (fn, ms) => { for (let t = 0; t < ms && !fn(); t += 100) await sleep(100); };
        for (const r of await window.api.practiceList()) await window.api.practiceRemove(r.id);
        await window.api.practiceAdd({ type: 'retell', topic: 'My Morning', summary: '# 复述练习 · My Morning\\n\\n- 时间：2026-11-18 09:00\\n- 关键词覆盖（本地计算）：60%\\n\\n## 原文\\nI wake up at seven.' });
        await window.api.practiceAdd({ type: 'chat', topic: '咖啡店店员', summary: '# 对话练习 · 咖啡店店员\\n\\n- 难度：A2 · 我说了 3 轮' });
        ${clickText('.tab', 'AI 练习')};
        await until(() => document.querySelector('.pr-open'), 4000);
        document.querySelector('.pr-open').click();
        await until(() => document.querySelectorAll('.pr-item').length === 2, 4000);
        const r = { n: document.querySelectorAll('.pr-item').length, first: document.querySelector('.pr-item .pr-topic').textContent, types: [...document.querySelectorAll('.pr-type')].map((x) => x.textContent).join('|') };
        document.querySelectorAll('.pr-item')[1].click();
        await until(() => document.querySelector('.pr-body'), 3000);
        r.body = document.querySelector('.pr-body').textContent;
        document.querySelector('.pr-export').click();
        await until(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('已导出')), 4000);
        r.exported = [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('已导出'));
        window.__pr = r;
      })()`;
    },
    wait: 400,
    check: ['.pr-modal .modal-title', '.pr-item .pr-type', '.pr-item .pr-date', '.pr-topic', '.pr-detail-title', '.pr-body', '.pr-export', '.pr-del', '.pr-close'],
    expect: `window.__pr.n === 2 && window.__pr.first === '咖啡店店员' && window.__pr.types === '对话练习|复述练习' && /My Morning/.test(window.__pr.body) && /I wake up at seven/.test(window.__pr.body) && window.__pr.exported`,
    after: `document.querySelector('.pr-del').click()`,
  },
  {
    name: 'practice-records-del',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await sleep(300);
      const r = { dialog: !!document.querySelector('.confirm-modal'), still: (await window.api.practiceList()).length };
      document.querySelector('.confirm-modal .btn.primary').click();
      await sleep(600);
      r.left = (await window.api.practiceList()).length;
      r.rows = document.querySelectorAll('.pr-item').length;
      r.detailGone = !document.querySelector('.pr-body');
      window.__prDel = r;
    })()`,
    wait: 300,
    check: ['.pr-modal .modal-title', '.pr-item .pr-topic', '.pr-empty'],
    expect: `window.__prDel.dialog && window.__prDel.still === 2 && window.__prDel.left === 1 && window.__prDel.rows === 1 && window.__prDel.detailGone`,
    after: `(async () => { for (const r of await window.api.practiceList()) await window.api.practiceRemove(r.id); document.querySelector('.pr-close') && document.querySelector('.pr-close').click(); ${clickText('.tab', '学习跟读')}; })()`,
  },
  // 2.2.1 语音模式：打开语音模式 → 按住麦克风 1 秒（假麦克风）→ 识别（自检用预设文字）→ AI 流式回复并分句配音播放
  {
    name: 'ai-chat-voice',
    go: async () => {
      const port = await startFakeAi();
      return `(async () => {
        const list = await window.api.llmList();
        for (const p of list.providers) await window.api.llmRemove(p.id);
        await window.api.llmSave({ preset: 'deepseek', name: '测试服务', baseUrl: 'http://127.0.0.1:${port}/v1', model: 'fake-chat', needsKey: true }, 'sk-fake-deepseek');
        ${clickText('.tab', 'AI 练习')};
        for (let i = 0; i < 40 && !document.querySelector('.chat-role[data-role="barista"]'); i++) await new Promise((r) => setTimeout(r, 100));
        document.querySelector('.chat-role[data-role="barista"]').click();
        await new Promise((r) => setTimeout(r, 200));
        document.querySelector('.chat-voice-toggle').click();
        for (let i = 0; i < 40 && !document.querySelector('.chat-mic'); i++) await new Promise((r) => setTimeout(r, 100));
        await new Promise((r) => setTimeout(r, 500));
        const mic = document.querySelector('.chat-mic');
        mic.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 1200));
        window.__voiceRec = document.querySelector('.chat-voice-bar').dataset.phase;
        mic.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        for (let i = 0; i < 150 && !document.querySelector('.chat-latency')?.textContent.includes('开口'); i++) await new Promise((r) => setTimeout(r, 100));
      })()`;
    },
    wait: 300,
    check: [
      '.chat-voice-toggle.on',
      '.chat-mic-label',
      '.chat-voice-phase',
      '.chat-latency',
      '.chat-msg.me .chat-bubble',
      '.chat-msg.ai .chat-bubble',
    ],
    expect: `window.__voiceRec === 'recording' && document.querySelectorAll('.chat-msg.me').length === 1 && /iced latte/.test(document.querySelector('.chat-msg.me').textContent) && document.querySelectorAll('.chat-msg.ai').length === 2 && /开口/.test(document.querySelector('.chat-latency').textContent)`,
    after: `(async () => { document.querySelector('.chat-voice-toggle').click(); ${clickText('.chat-head-actions .btn', '换个角色')}; const list = await window.api.llmList(); for (const p of list.providers) await window.api.llmRemove(p.id); ${clickText('.tab', '学习跟读')}; })()`,
  },
  {
    // 2.1.1：跟读评分卡里的音标和「哪个音读错了」。主进程把识别结果换成「把某个词读偏一个音」
    name: 'score-ipa',
    go: async () => {
      const g2p = require('../../electron/lib/pron/g2p.js');
      const SWAPS = [[/^th/, 's'], [/^v/, 'w'], [/^r/, 'l'], [/^l/, 'n'], [/^n/, 'l'], [/^w/, 'v'], [/^s/, 'th'], [/^b/, 'p'], [/^p/, 'b'], [/^d/, 't'], [/^t/, 'd'], [/^f/, 'p']];
      global.__smokeScoreHeard = (target) => {
        const words = target.split(/\s+/);
        for (let i = 0; i < words.length; i++) {
          const w = words[i].toLowerCase().replace(/[^a-z']/g, '');
          if (w.length < 3 || !g2p.phonesOf(w)) continue;
          for (const [re, to] of SWAPS) {
            const c = w.replace(re, to);
            if (c !== w && g2p.phonesOf(c)) {
              words[i] = c;
              return words.join(' ');
            }
          }
          // 再试少一个字母（world → word）
          for (let k = 0; k < w.length; k++) {
            const c = w.slice(0, k) + w.slice(k + 1);
            if (c.length >= 3 && g2p.phonesOf(c)) {
              words[i] = c;
              return words.join(' ');
            }
          }
        }
        return words.slice(1).join(' ');
      };
      return `(async () => {
        document.querySelectorAll('.tab')[0].click();
        await new Promise((r) => setTimeout(r, 400));
        const pre = document.querySelector('.ctrl-line .toggle');
        window.__preWasOn = !!(pre && pre.classList.contains('on'));
        if (window.__preWasOn) pre.click();
        await new Promise((r) => setTimeout(r, 200));
        document.querySelector('.shadow-btn').click();
        for (let i = 0; i < 40 && !document.querySelector('.rec-head'); i++) await new Promise((r) => setTimeout(r, 100));
        await new Promise((r) => setTimeout(r, 1500));
        ${clickText('.rec-actions .btn', '停止并评分')};
        for (let i = 0; i < 150 && !document.querySelector('.score-card'); i++) await new Promise((r) => setTimeout(r, 100));
        document.querySelector('.score-card').scrollIntoView({ block: 'center' });
      })()`;
    },
    wait: 400,
    check: ['.word-chip.ok', '.word-chip.ok .word-ipa', '.word-chip.wrong', '.phone-issue', '.phone-tips li', '.pace-block', '.pace-title', '.pace-est', '.pace-wpm', '.pace-note'],
    expect: `document.querySelectorAll('.pace-word').length >= 2 && /词\\/分/.test(document.querySelector('.pace-wpm').textContent) && document.querySelectorAll('.word-ipa').length >= 2 && !!document.querySelector('.word-chip.wrong .word-ipa') && /读成了|漏了|多了/.test(document.querySelector('.phone-issue')?.textContent || '') && !!document.querySelector('.word-chip.ok .word-ipa')`,
    after: `(async () => { if (window.__preWasOn) document.querySelector('.ctrl-line .toggle').click(); })()`,
  },  // 2.1.2 音高对比图：在评分卡里点开，原声和录音各自估音高、对齐后画两条曲线（假麦克风只有蜂鸣声，这里用配音当「我的」）
  {
    name: 'score-pitch',
    go: `(async () => {
      const r = await window.api.ttsOne({ text: 'Hello world.' });
      window.__pitchMineOverride = window.api.mediaUrl(r.file);
      document.querySelector('.pitch-toggle').click();
      for (let i = 0; i < 100 && !document.querySelector('.pitch-canvas') && !document.querySelector('.pitch-error'); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.pitch-block').scrollIntoView({ block: 'center' });
    })()`,
    wait: 300,
    check: ['.pitch-toggle', '.pitch-legend', '.pitch-key.ref', '.pitch-key.mine', '.pitch-key.est', '.pitch-msg', '.pitch-note'],
    expect: `!!document.querySelector('.pitch-canvas') && document.querySelector('.pitch-canvas').width > 0 && document.querySelector('.pitch-msg').textContent.includes('接近')`,
    after: `(async () => { delete window.__pitchMineOverride; document.querySelector('.pitch-toggle').click(); })()`,
  },

  {
    // 2.2.2：雅思模考，答完 Part 1 进到 Part 2 陈述
    name: 'ai-exam',
    go: async () => {
      const port = await startFakeAi();
      return `(async () => {
        const list = await window.api.llmList();
        for (const p of list.providers) await window.api.llmRemove(p.id);
        await window.api.llmSave({ preset: 'deepseek', name: '测试服务', baseUrl: 'http://127.0.0.1:${port}/v1', model: 'fake-exam', needsKey: true }, 'sk-fake-deepseek');
        ${clickText('.tab', 'AI 练习')};
        await new Promise((r) => setTimeout(r, 200));
        ${clickText('.ai-tabs .mode-btn', '雅思模考')};
        await new Promise((r) => setTimeout(r, 200));
        document.querySelector('.exam-start').click();
        for (let i = 0; i < 30 && !document.querySelector('.exam-run'); i++) await new Promise((r) => setTimeout(r, 100));
        for (let i = 0; i < 4; i++) {
          ${setText('.exam-answer', 'I really enjoy pop music because it helps me relax after a long day at work.')};
          await new Promise((r) => setTimeout(r, 1100));
          document.querySelector('.exam-next').click();
          await new Promise((r) => setTimeout(r, 120));
        }
        ${setText('.exam-notes', 'guitar, teacher, YouTube')};
        await new Promise((r) => setTimeout(r, 100));
        document.querySelector('.exam-next').click();
        await new Promise((r) => setTimeout(r, 150));
        ${setText('.exam-answer', 'I would like to talk about learning to play the guitar, which was really difficult at first.')};
      })()`;
    },
    wait: 500,
    check: ['.exam-part', '.exam-timer', '.exam-question', '.exam-points li', '.exam-mynotes', '.exam-answer', '.exam-rec', '.exam-next'],
    expect: `document.querySelector('.exam-run').dataset.part === 'p2talk' && /剩余/.test(document.querySelector('.exam-timer').textContent) && document.querySelectorAll('.exam-points li').length >= 4 && /guitar/.test(document.querySelector('.exam-mynotes').textContent)`,
  },
  {
    name: 'ai-exam-report',
    go: `(async () => {
      for (let i = 0; i < 4 && document.querySelector('.exam-run'); i++) {
        if (!document.querySelector('.exam-answer').value) ${setText('.exam-answer', 'I think young people should learn how to manage money and communicate well.')};
        await new Promise((r) => setTimeout(r, 1100));
        document.querySelector('.exam-next').click();
        await new Promise((r) => setTimeout(r, 150));
      }
      for (let i = 0; i < 80 && !document.querySelector('.exam-report'); i++) await new Promise((r) => setTimeout(r, 100));
    })()`,
    wait: 400,
    check: ['.exam-overall-num', '.exam-overall-label', '.exam-band-name', '.exam-band-val', '.exam-band-na', '.exam-disclaimer', '.exam-comment', '.exam-list li', '.exam-better-text'],
    expect: `document.querySelector('.exam-overall-num').textContent === '6.0' && document.querySelector('.exam-overall-label').textContent.includes('不是雅思总分') && document.querySelector('.exam-band-na').textContent === '发音未评估' && !/粗估/.test(document.querySelector('.exam-disclaimer').textContent) && document.querySelectorAll('.exam-band-row').length === 4 && /仅供练习参考/.test(document.querySelector('.exam-report .exam-disclaimer').textContent) && /indie pop/.test(document.querySelector('.exam-better-text').textContent) && /8 题/.test(document.querySelector('.exam-transcript summary').textContent)`,
    after: `(async () => { ${clickText('.exam-actions .btn', '再考一次')}; ${clickText('.ai-tabs .mode-btn', '对话陪练')}; const list = await window.api.llmList(); for (const p of list.providers) await window.api.llmRemove(p.id); ${clickText('.tab', '学习跟读')}; })()`,
  },
  {
    // 2.1.1 第二步：打开「音素级评分（实验）」后评分卡多出每个音的得分（主进程给预设的音素结果，不下载模型）
    name: 'score-phonemes',
    go: async () => {
      const g2p = require('../../electron/lib/pron/g2p.js');
      if (!global.__smokeScoreHeard) global.__smokeScoreHeard = (t) => t;
      global.__smokePhonemes = (text) => {
        const words = g2p.sentencePhones(text);
        let marked = false;
        return {
          ok: true,
          score: 82,
          words: words.map((w, wi) => ({
            word: w.word,
            known: !!w.phones,
            score: w.phones ? (wi === words.length - 1 ? 55 : 90) : null,
            phones: (w.phones || []).map((p, j) => {
              const bad = !marked && wi === words.length - 1 && j === 0;
              if (bad) marked = true;
              return { phone: p, ipa: g2p.ipaOf(p), score: bad ? 12 : 88, level: bad ? 'bad' : p === 'AH0' ? 'skip' : j === 1 && wi === 0 ? 'warn' : 'good', heard: bad ? 's' : null };
            }),
          })),
        };
      };
      return `(async () => {
        await window.api.setSettings({ phonemeScoring: true });
        document.querySelectorAll('.tab')[0].click();
        await new Promise((r) => setTimeout(r, 400));
        const pre = document.querySelector('.ctrl-line .toggle');
        window.__preWasOn = !!(pre && pre.classList.contains('on'));
        if (window.__preWasOn) pre.click();
        await new Promise((r) => setTimeout(r, 200));
        document.querySelector('.shadow-btn').click();
        for (let i = 0; i < 40 && !document.querySelector('.rec-head'); i++) await new Promise((r) => setTimeout(r, 100));
        await new Promise((r) => setTimeout(r, 1500));
        ${clickText('.rec-actions .btn', '停止并评分')};
        for (let i = 0; i < 150 && !document.querySelector('.phoneme-block'); i++) await new Promise((r) => setTimeout(r, 100));
        document.querySelector('.phoneme-block').scrollIntoView({ block: 'center' });
      })()`;
    },
    wait: 400,
    check: ['.phoneme-head .accent-ipa', '.phoneme-head b', '.phoneme-total', '.phoneme-word-text', '.ph-good', '.ph-bad', '.ph-warn'],
    expect: `document.querySelectorAll('.phoneme-word').length >= 2 && !!document.querySelector('.ph-bad') && document.querySelector('.ph-bad').title.includes('听起来像 /s/') && document.querySelector('.phoneme-head .accent-ipa').textContent === '美式音标'`,
    after: `(async () => { await window.api.setSettings({ phonemeScoring: false }); if (window.__preWasOn) document.querySelector('.ctrl-line .toggle').click(); })()`,
  },
  {
    // 1.3.2：最小对立词对 · 辨音题（选一个词后显示对错）
    name: 'pron-listen',
    go: `(async () => {
      ${clickText('.tab', '发音练习')};
      for (let i = 0; i < 30 && !document.querySelector('.mp-group'); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.mp-group[data-id="th-s"]').click();
      await new Promise((r) => setTimeout(r, 200));
      document.querySelector('.mp-choice').click();
    })()`,
    wait: 400,
    check: ['.mp-title .accent-demo', '.mp-group.on .mp-group-ipa', '.mp-group:not(.on) .mp-group-title', '.mp-title', '.mp-tip', '.mp-word', '.mp-zh', '.mp-result', '.mp-stats'],
    expect: `document.querySelectorAll('.mp-group').length >= 34 && !!document.querySelector('.mp-group[data-id="uh-uw"]') && !!document.querySelector('.mp-group[data-id="dh-z"]') && document.querySelector('.mp-group.on').dataset.id === 'th-s' && !!document.querySelector('.mp-choice.right') && !!document.querySelector('.mp-result') && /本组 [01]\\/1/.test(document.querySelector('.mp-stats').textContent) && document.querySelector('.mp-title .accent-demo').title.includes('Jenny')`,
  },
  {
    // 1.3.2：发音题（假麦克风 + 预设识别结果，识别不出目标词时提示再读）
    name: 'pron-speak',
    go: async () => {
      // 发音题打开音素评分：主进程给一段「读成了 th」的假 logits，不下载模型
      global.__smokePairLogits = () => {
        const vocab = { '<pad>': 0, s: 5, 'eɪ': 44, 'θ': 52, 'ɪ': 17, 'ŋ': 42, 'k': 11, 'ə': 7, 'ɡ': 35, 'ɛ': 14, n: 4, 'iː': 30, 'æ': 36, t: 6, 'ð': 22, f: 23, 'ʌ': 33, 'ɹ': 27, l: 8, 'ɔ': 40, z: 21, w: 32, v: 25, 'ʃ': 38, m: 13, d: 12, p: 18, b: 26, 'oʊ': 49, 'aɪ': 37, 'aʊ': 53, 'uː': 46, 'ʊ': 29, h: 39, j: 24, 'tʃ': 66, 'dʒ': 60, 'ʒ': 65, 'ɑː': 41, 'ɜː': 63, 'ɚ': 43, 'ɔɪ': 100 };
        const frames = ['_', 's', 'eɪ', '_', 'θ', 'ɪ', 'ŋ', '_', 'ə', 'ɡ', 'ɛ', 'n', '_'].flatMap((f) => [f, f, f]);
        const V = 101;
        const logits = new Float32Array(frames.length * V);
        frames.forEach((tok, t) => (logits[t * V + (tok === '_' ? 0 : vocab[tok])] = 8));
        return { logits, T: frames.length, V, vocab };
      };
      return `(async () => {
      await window.api.setSettings({ phonemeScoring: true });
      ${clickText('.mp-modes .mode-btn', '发音')};
      await new Promise((r) => setTimeout(r, 200));
      document.querySelector('.mp-rec').click();
      await new Promise((r) => setTimeout(r, 1200));
      document.querySelector('.mp-rec').click();
      for (let i = 0; i < 80 && !document.querySelector('.mp-q[data-mode="speak"] .mp-result'); i++) await new Promise((r) => setTimeout(r, 100));
    })()`;
    },
    wait: 300,
    check: ['.mp-prompt', '.mp-carrier', '.mp-target', '.mp-zh-line', '.mp-rec', '.mp-result', '.mp-heard', '.mp-gop', '.mp-note'],
    expect: `/Say .+ again/.test(document.querySelector('.mp-carrier').textContent) && /latte/.test(document.querySelector('.mp-heard').textContent) && document.querySelector('.mp-result').textContent.includes('听起来') && !!document.querySelector('.mp-gop') && document.querySelectorAll('.mp-gop .ph').length >= 2`,
    after: `(async () => { await window.api.setSettings({ phonemeScoring: false }); ${clickText('.mp-modes .mode-btn', '辨音')}; ${clickText('.tab', '学习跟读')}; })()`,
  },
  {
    // 2.1.6：自由复述（切到 10 句的示例素材，假麦克风 + 预设识别结果 + 假 AI）
    name: 'retell',
    go: async () => {
      const port = await startFakeAi();
      global.__smokeSaveTo = require('path').join(require('os').tmpdir(), 'ms-retell-summary-' + Date.now() + '.md');
      return `(async () => {
        const list = await window.api.llmList();
        for (const p of list.providers) await window.api.llmRemove(p.id);
        await window.api.llmSave({ preset: 'deepseek', name: '测试服务', baseUrl: 'http://127.0.0.1:${port}/v1', model: 'fake-retell', needsKey: true }, 'sk-fake-deepseek');
        ${clickText('.tab', '学习跟读')};
        await new Promise((r) => setTimeout(r, 300));
        window.__origDoc = document.querySelector('.lib-item.active .lib-title')?.textContent || '';
        ${clickText('.lib-item', 'My Morning')};
        for (let i = 0; i < 30 && !document.querySelector('.retell-open'); i++) await new Promise((r) => setTimeout(r, 100));
        document.querySelector('.retell-open').click();
        await new Promise((r) => setTimeout(r, 200));
        document.querySelector('.retell-rec').click();
        await new Promise((r) => setTimeout(r, 1800));
        document.querySelector('.retell-rec').click();
        for (let i = 0; i < 100 && !document.querySelector('.retell-result'); i++) await new Promise((r) => setTimeout(r, 100));
        // Q17 / Q35：手动保存练习摘要（测试里保存位置已预设）；AI 评价和关键词覆盖率分开显示
        document.querySelector('.retell-save').click();
        for (let i = 0; i < 40 && ![...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('已保存到练习记录')); i++) await new Promise((r) => setTimeout(r, 100));
        window.__retellSaved = [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('已保存到练习记录'));
        window.__retellScores = [...document.querySelectorAll('.retell-score')].map((x) => x.textContent).join('|');
      })()`;
    },
    wait: 400,
    check: ['.modal-title', '.retell-pick', '.retell-source', '.retell-total', '.retell-total-label', '.retell-score-ai', '.retell-score-cov', '.retell-save', '.retell-chip.miss', '.retell-points li', '.exam-comment', '.retell-better', '.retell-note'],
    expect: `window.__retellSaved && /^64AI 评价\\|\\d+%关键词覆盖（本地计算）$/.test(window.__retellScores) && !document.querySelector('.retell-result').textContent.includes('总分') && document.querySelector('.retell-total').textContent === '64' && document.querySelectorAll('.retell-points li').length === 2 && document.querySelectorAll('.retell-chip').length >= 5 && /really like coffee/.test(document.querySelector('.retell-better').textContent)`,
    after: `(async () => { ${clickText('.modal-foot .btn', '关闭')}; const list = await window.api.llmList(); for (const p of list.providers) await window.api.llmRemove(p.id); if (window.__origDoc) [...document.querySelectorAll('.lib-item')].find((x) => x.textContent.includes(window.__origDoc))?.click(); })()`,
  },  // 2.3.4 Anki：导出弹窗多了 Anki 格式和「单词发音」选项；直接导出到默认目录，返回条数
  {
    name: 'vocab-anki',
    go: `(async () => {
      ${clickText('.tab', '生词背诵')};
      await new Promise((r) => setTimeout(r, 400));
      ${clickText('.seg-tab', '生词库')};
      for (let i = 0; i < 30 && document.querySelector('.vocab-export-btn')?.disabled; i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.vocab-export-btn').click();
      for (let i = 0; i < 30 && !document.querySelector('.export-anki'); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.export-anki').click();
      // 导出过程中页头的导出按钮会变成进度条，所以先打开弹窗再直接调接口导出
      const info = await window.api.vocabExportInfo();
      window.__ankiExport = await window.api.vocabExport({ format: 'anki', rows: [{ word: 'though', zh: 'conj. 虽然', phonetic: 'ðəʊ', sentence: 'Though it rained, we went out.' }], fields: { phonetic: true, meaning: true }, targetPath: info.dir });
    })()`,
    wait: 300,
    check: ['.export-modal', '.export-anki.on', '.export-audio', '.export-tip'],
    expect: `window.__ankiExport && window.__ankiExport.ok && window.__ankiExport.count === 1 && /Anki-.*\\.txt$/.test(window.__ankiExport.path) && document.querySelector('.export-tip').textContent.includes('文件 → 导入')`,
    after: `(async () => { ${clickText('.export-modal .btn', '取消')}; ${clickText('.seg-tab', '背单词')}; })()`,
  },
  // 2.3.3 错题本：听写和背词的错误记进来，按来源筛选，重练答对一次显示连对 1/2
  {
    name: 'mistakes',
    go: `(async () => {
      // 前面的听写 / 背词界面自检也会记错题，先清空再造数据
      for (const x of (await window.api.mistakesList({})).items) await window.api.mistakesRemove({ id: x.id });
      await window.api.mistakesAdd({ kind: 'word', target: 'though', answer: 'tho', zh: 'conj. 虽然；尽管', source: { view: 'vocab' } });
      await window.api.mistakesAdd({ kind: 'word', target: 'though', answer: 'thogh', source: { view: 'vocab' } });
      await window.api.mistakesAdd({ kind: 'sentence', target: 'I usually wake up at half past six.', answer: 'I usually wake up at half pass six.', zh: '我通常六点半起床。', source: { view: 'spelling', title: 'My Morning' } });
      await window.api.mistakesAdd({ kind: 'word', target: 'quiet', source: { view: 'quiz' } });
      ${clickText('.tab', '生词背诵')};
      await new Promise((r) => setTimeout(r, 400));
      document.querySelector('.mistakes-tab').click();
      for (let i = 0; i < 30 && document.querySelectorAll('.mistake-item').length < 3; i++) await new Promise((r) => setTimeout(r, 100));
    })()`,
    wait: 300,
    check: ['.mk-bar', '.mk-view', '.mk-stats', '.mk-practice-start', '.mistake-item', '.mk-target', '.mk-zh', '.mk-answer s', '.mk-tag', '.mk-del'],
    expect: `document.querySelectorAll('.mistake-item').length === 3 && document.querySelector('.mistake-item .mk-target').textContent.includes('quiet') && [...document.querySelectorAll('.mistake-item')].some((x) => x.textContent.includes('错 2 次') && x.querySelectorAll('.mk-answer s').length === 2)`,
  },
  {
    name: 'mistakes-practice',
    go: `(async () => {
      document.querySelector('.mk-view').value = 'spelling';
      document.querySelector('.mk-view').dispatchEvent(new Event('change', { bubbles: true }));
      for (let i = 0; i < 30 && document.querySelectorAll('.mistake-item').length !== 1; i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.mk-practice-start').click();
      await new Promise((r) => setTimeout(r, 200));
      const el = document.querySelector('.mk-input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'i usually wake up at half past six');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.mk-submit').click();
      for (let i = 0; i < 30 && !document.querySelector('.mk-feedback'); i++) await new Promise((r) => setTimeout(r, 100));
    })()`,
    wait: 300,
    check: ['.mk-practice-title', '.mk-practice-sub', '.mk-play', '.mk-zh', '.mk-input', '.mk-feedback', '.mk-answer-line', '.mk-next'],
    expect: `document.querySelector('.mk-feedback.ok') && document.querySelector('.mk-feedback').textContent.includes('连对 1/2')`,
    after: `(async () => {
      document.querySelector('.mk-quit').click();
      const r = await window.api.mistakesList({});
      for (const x of r.items) await window.api.mistakesRemove({ id: x.id });
      ${clickText('.seg-tab', '背单词')};
      ${clickText('.tab', '学习跟读')};
    })()`,
  },  // 1.2.4 我的难词：拼错的实词收进来（虚词不收），已在生词本的标出来
  {
    name: 'mywords',
    go: `(async () => {
      await window.api.mistakesAdd({ kind: 'word', target: 'journey', answer: 'jurney', source: { view: 'spelling' } });
      await window.api.mistakesAdd({ kind: 'word', target: 'journey', answer: 'journy', source: { view: 'spelling' } });
      await window.api.mistakesAdd({ kind: 'word', target: 'the', answer: 'teh', source: { view: 'spelling' } });
      ${clickText('.tab', '生词背诵')};
      await new Promise((r) => setTimeout(r, 400));
      document.querySelector('.mywords-tab').click();
      for (let i = 0; i < 30 && !document.querySelector('.mw-item'); i++) await new Promise((r) => setTimeout(r, 100));
    })()`,
    wait: 300,
    check: ['.mw-bar', '.mw-source', '.mw-hint', '.mw-item', '.mw-rank', '.mw-word', '.mw-src', '.mw-del'],
    expect: `(() => { const it = [...document.querySelectorAll('.mw-item')].find((x) => x.querySelector('.mw-word').textContent.startsWith('journey')); return !!it && /拼错 [2-9]\\d* 次/.test(it.textContent) && !!it.querySelector('.mw-in-bank') && ![...document.querySelectorAll('.mw-word')].some((x) => x.textContent.startsWith('the')); })()`,
    after: `(async () => {
      for (const x of (await window.api.mistakesList({})).items) await window.api.mistakesRemove({ id: x.id });
      ${clickText('.seg-tab', '背单词')};
      ${clickText('.tab', '学习跟读')};
    })()`,
  },
  // Q41：在「我的难词」里手动收藏 though（停用词，自动不收），马上出现在列表里，标「收藏 1 次」
  {
    name: 'mywords-favorite',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      ${clickText('.tab', '生词背诵')};
      await sleep(400);
      document.querySelector('.mywords-tab').click();
      for (let i = 0; i < 30 && !document.querySelector('.mw-fav-input'); i++) await sleep(100);
      ${setInput('.mw-fav-input', "'though'")};
      await sleep(100);
      document.querySelector('.mw-fav-go').click();
      for (let i = 0; i < 30 && ![...document.querySelectorAll('.mw-word')].some((x) => x.textContent.startsWith('though')); i++) await sleep(100);
    })()`,
    wait: 300,
    check: ['.mw-fav-input', '.mw-fav-go', '.mw-src-manual'],
    expect: `(() => { const it = [...document.querySelectorAll('.mw-item')].find((x) => x.querySelector('.mw-word').textContent.startsWith('though')); return !!it && /收藏 1 次/.test(it.textContent) && document.querySelector('.mw-fav-input').value === ''; })()`,
    after: `(async () => {
      await window.api.mywordsRemove({ word: 'though' });
      ${clickText('.seg-tab', '背单词')};
      ${clickText('.tab', '学习跟读')};
    })()`,
  },
  // 1.2.4 我的难词 → 单词听写：在「我的难词」页点「去听写」，跳到听写页并切到「我的难词」题源
  {
    name: 'mywords-dictation',
    go: `(async () => {
      await window.api.mistakesAdd({ kind: 'word', target: 'journey', answer: 'jurney', source: { view: 'spelling' } });
      ${clickText('.tab', '生词背诵')};
      await new Promise((r) => setTimeout(r, 400));
      document.querySelector('.mywords-tab').click();
      for (let i = 0; i < 30 && !(document.querySelector('.mw-dictate') && !document.querySelector('.mw-dictate').disabled); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.mw-dictate').click();
      for (let i = 0; i < 30 && !document.querySelector('.spell-source-mywords.active'); i++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 600));
    })()`,
    wait: 300,
    check: ['.spell', '.spell-head', '.spell-source', '.spell-source-mywords.active'],
    expect: `!document.querySelector('.empty-title')`,
    after: `(async () => {
      for (const x of (await window.api.mistakesList({})).items) await window.api.mistakesRemove({ id: x.id });
      ${clickText('.spell-source .seg-tab', '本篇')};
      // 生词页各分页的状态是常驻的，切回「背单词」，免得影响后面主题的截图
      ${clickText('.tab', '生词背诵')};
      await new Promise((r) => setTimeout(r, 300));
      ${clickText('.seg-tab', '背单词')};
      ${clickText('.tab', '学习跟读')};
    })()`,
  },
  // Q44/Q51：桌面提醒、全局快捷键默认关；说明里写明关闭主窗口就是退出（不做托盘常驻）
  {
    name: 'settings-defaults',
    go: `(async () => {
      document.querySelector('.top-right .iconb[title="设置"]').click();
      for (let i = 0; i < 30 && !document.querySelector('.reminder-on'); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.reminder-on').scrollIntoView({ block: 'center' });
    })()`,
    wait: 400,
    check: ['.reminder-on', '.reminder-times', '.ghk-on'],
    expect: `!document.querySelector('.reminder-on').checked && !document.querySelector('.ghk-on').checked && [...document.querySelectorAll('.field-help')].some((h) => h.textContent.includes('关闭主窗口就是退出软件'))`,
    after: `(async () => {
      ${clickText('.tab', '学习跟读')};
    })()`,
  },
  // Q1：独立数据目录 + 迁移标记：设置「数据目录」下说明放在哪，迁移过的显示从哪个旧目录复制过来
  {
    name: 'data-dir-marker',
    go: async () => {
      const fs = require('fs');
      const path = require('path');
      const base = path.resolve(process.env.APP_DATA_DIR);
      const from = path.join(path.dirname(base), 'M-shadow Studio');
      fs.writeFileSync(path.join(base, 'migrated-from.json'), JSON.stringify({ from, at: 'T', mode: 'copy', copied: ['store.json'], skipped: ['secrets.json'] }));
      return `(async () => {
        document.querySelector('.top-right .iconb[title="设置"]').click();
        for (let i = 0; i < 40 && !document.querySelector('.data-migrated'); i++) await new Promise((r) => setTimeout(r, 100));
        const el = document.querySelector('.data-migrated');
        if (el) el.scrollIntoView({ block: 'center' });
        window.__dataFrom = ${JSON.stringify(from)};
      })()`;
    },
    wait: 400,
    check: ['.data-migrated', '.path-line'],
    expect: `document.querySelector('.data-migrated').textContent.endsWith(window.__dataFrom) && [...document.querySelectorAll('.field-help')].some((h) => h.textContent.includes('和原版 M-shadow Studio 分开'))`,
    after: `(async () => {
      ${clickText('.tab', '学习跟读')};
    })()`,
  },
  // 2.4.3 学习计划：设置里填每日目标和考试日期，顶栏出现进度环和“距雅思 30 天”
  {
    name: 'goals',
    go: `(async () => {
      document.querySelector('.top-right .iconb[title="设置"]').click();
      for (let i = 0; i < 30 && !document.querySelector('[data-goal="attempts"]'); i++) await new Promise((r) => setTimeout(r, 100));
      const pause = () => new Promise((r) => setTimeout(r, 250));
      ${setInput('[data-goal="attempts"]', "'5'")}; await pause();
      ${setInput('[data-goal="reviews"]', "'10'")}; await pause();
      const d = new Date(); d.setDate(d.getDate() + 30);
      const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      ${setInput('.exam-name', "'雅思'")}; await pause();
      ${setInput('.exam-date', 'iso')}; await pause();
      for (let i = 0; i < 30 && !document.querySelector('.exam-countdown'); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('[data-goal="attempts"]').scrollIntoView({ block: 'center' });
    })()`,
    wait: 400,
    check: ['.goal-ring', '.goal-ring-fg', '.goal-ring-pct', '.exam-countdown', '.goal-inputs', '.goal-input', '.exam-date', '.reminder-on', '.reminder-times', '.reminder-test', '.ghk-on', '.ghk-input'],
    expect: `document.querySelector('.reminder-times').value === '20:30' && document.querySelector('.exam-countdown').textContent.replace(/\\s+/g, '') === '距雅思30天' && /^\\d+%$/.test(document.querySelector('.goal-ring-pct').textContent) && document.querySelector('.goal-ring').title.includes('背词 ')`,
    after: `(async () => {
      const pause = () => new Promise((r) => setTimeout(r, 250));
      ${setInput('[data-goal="attempts"]', "'20'")}; await pause();
      ${setInput('[data-goal="reviews"]', "'0'")}; await pause();
      ${setInput('.exam-name', "''")}; await pause();
      ${setInput('.exam-date', "''")}; await pause();
      ${clickText('.tab', '学习跟读')};
    })()`,
  },
  // 2.5.3 截取片段：学习页「截取」弹窗（选第 1–2 句），并直接调用 doc:clip 另存一句、核对后删掉，免得影响后面的截图
  {
    name: 'clip',
    go: `(async () => {
      ${clickText('.tab', '学习跟读')};
      await new Promise((r) => setTimeout(r, 300));
      const docs = await window.api.getDocs();
      const d = docs.find((x) => x.segments && x.segments.length > 1);
      const c = await window.api.docClip({ docId: d.id, from: 0, to: 0 });
      window.__clipCheck = c.segments.length === 1 && c.segments[0].text === d.segments[0].text && c.clipOf.docId === d.id && c.id !== d.id;
      await window.api.removeDoc(c.id);
      document.querySelector('.clip-open').click();
      for (let i = 0; i < 20 && !document.querySelector('.clip-modal'); i++) await new Promise((r) => setTimeout(r, 100));
      ${setInput('.clip-from', "'1'")};
      await new Promise((r) => setTimeout(r, 150));
      ${setInput('.clip-to', "'2'")};
    })()`,
    wait: 300,
    check: ['.import-range', '.clip-modal', '.clip-row', '.clip-from', '.clip-to', '.clip-preview', '.clip-first', '.clip-save'],
    expect: `window.__clipCheck === true && /共 2 句/.test(document.querySelector('.clip-preview').textContent)`,
    after: `(async () => { document.querySelector('.clip-modal .modal-foot .btn').click(); delete window.__clipCheck; })()`,
  },
  // 2.7.1 备份与恢复：先直接备份一份到 backups 目录（不弹保存框），再打开设置看「最近的备份」列表；恢复会重启程序，不在这里点
  {
    name: 'backup',
    go: `(async () => {
      const info = await window.api.info();
      window.__bk = await window.api.backupCreate({ recordings: false, out: info.dataDir + '/backups/ui-test.msbackup' });
      document.querySelector('.top-right .iconb[title="设置"]').click();
      for (let i = 0; i < 30 && !(document.querySelector('.backup-item') && document.querySelector('.storage-area')); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.backup-panel').scrollIntoView({ block: 'center' });
    })()`,
    wait: 300,
    check: ['.backup-panel', '.backup-rec', '.backup-media', '.backup-create', '.backup-restore', '.backup-list', '.backup-item', '.backup-item-restore', '.restore-mode', '.restore-merge', '.storage-panel', '.storage-total', '.storage-area'],
    expect: `window.__bk && window.__bk.files > 0 && document.querySelector('.restore-merge').checked && document.querySelectorAll('.storage-area').length >= 2 && !document.querySelector('.backup-media').checked && [...document.querySelectorAll('.backup-name')].some((x) => x.textContent.includes('ui-test.msbackup'))`,
    after: `(async () => { delete window.__bk; ${clickText('.tab', '学习跟读')}; })()`,
  },
  // 2.4.4 成就徽章：学习统计页的徽章墙，种子数据里有跟读记录，「开口第一句」应已解锁，其余显示进度
  {
    name: 'badges',
    go: `(async () => {
      ${clickText('.tab', '学习统计')};
      for (let i = 0; i < 40 && !document.querySelector('.badge-item'); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.badge-wall').scrollIntoView({ block: 'start' });
    })()`,
    wait: 400,
    check: ['.badge-wall', '.badge-count', '.badge-grid', '.badge-item.on', '.badge-item.off', '.badge-icon', '.badge-name', '.badge-bar'],
    expect: `document.querySelectorAll('.badge-item').length >= 20 && [...document.querySelectorAll('.badge-item.on .badge-name')].some((x) => x.textContent === '开口第一句')`,
    after: `${clickText('.tab', '学习跟读')}`,
  },
  // 2.4.5 周报 / 月报：学习统计页的报告卡片，切到月报再切回周报，并把卡片导出成 PNG（直接给路径，不弹保存框）
  {
    name: 'report',
    go: `(async () => {
      ${clickText('.tab', '学习统计')};
      for (let i = 0; i < 40 && !document.querySelector('.report-card'); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.report-month').click();
      await new Promise((r) => setTimeout(r, 300));
      window.__rpMonth = document.querySelector('.report-card h3').textContent;
      document.querySelector('.report-week').click();
      await new Promise((r) => setTimeout(r, 300));
      document.querySelector('.report-card').scrollIntoView({ block: 'start' });
      await new Promise((r) => setTimeout(r, 200));
      const b = document.querySelector('.report-card').getBoundingClientRect();
      const info = await window.api.info();
      window.__rpFile = await window.api.reportPng({ rect: { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) }, out: info.dataDir + '/exports/ui-report.png' });
      window.__rpPdf = await window.api.reportPng({ rect: { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) }, out: info.dataDir + '/exports/ui-report.pdf', format: 'pdf' });
    })()`,
    wait: 300,
    check: ['.report-card', '.report-head', '.report-range', '.report-week.active', '.report-png'],
    expect: `window.__rpMonth.startsWith('上月') && document.querySelector('.report-card h3').textContent.startsWith('上周') && /ui-report\\.png$/.test(window.__rpFile || '') && /ui-report\\.pdf$/.test(window.__rpPdf || '') && !!(document.querySelector('.report-grid') || document.querySelector('.report-empty'))`,
    after: `(async () => { delete window.__rpMonth; delete window.__rpFile; delete window.__rpPdf; ${clickText('.tab', '学习跟读')}; })()`,
  },
  // 2.6.1 迷你窗：打开迷你窗，用迷你窗的「下一句 / 上一句」命令（经主进程转发）控制主窗口切句，再关掉
  {
    name: 'mini',
    go: `(async () => {
      ${clickText('.tab', '学习跟读')};
      await new Promise((r) => setTimeout(r, 300));
      const rows = () => [...document.querySelectorAll('.sentence-row')];
      rows()[0].click();
      await new Promise((r) => setTimeout(r, 200));
      window.__miniOpened = await window.api.miniToggle(true);
      await new Promise((r) => setTimeout(r, 800));
      await window.api.miniCommand('next');
      await new Promise((r) => setTimeout(r, 300));
      window.__miniAfterNext = rows().findIndex((x) => x.classList.contains('active'));
      const st = await window.api.miniGet();
      window.__miniState = st && st.idx === window.__miniAfterNext && !!st.en;
      await window.api.miniCommand('prev');
      await new Promise((r) => setTimeout(r, 300));
      window.__miniAfterPrev = rows().findIndex((x) => x.classList.contains('active'));
      window.__miniBad = await window.api.miniCommand('rm -rf');
    })()`,
    wait: 200,
    check: ['.mini-open', '.sentence-row.active'],
    expect: `window.__miniOpened === true && window.__miniAfterNext === 1 && window.__miniAfterPrev === 0 && window.__miniState === true && window.__miniBad === false`,
    after: `(async () => { await window.api.miniToggle(false); for (const k of ['__miniOpened', '__miniAfterNext', '__miniAfterPrev', '__miniState', '__miniBad']) delete window[k]; })()`,
  },
  // 2.5.4 处理队列：导入一个不存在的文件，任务失败后留在侧栏的队列面板里，可以重试或清除
  {
    name: 'queue',
    go: `(async () => {
      ${clickText('.tab', '学习跟读')};
      window.__qErr = await window.api.importFile('C:/__no_such_dir__/missing.mp3').then(() => '', (e) => String(e.message || e));
      for (let i = 0; i < 30 && !document.querySelector('.queue-item.failed'); i++) await new Promise((r) => setTimeout(r, 100));
      window.__qLimits = (await window.api.queueList()).limits;
    })()`,
    wait: 300,
    check: ['.queue-panel', '.queue-head', '.queue-item.failed', '.queue-kind', '.queue-title', '.queue-state', '.queue-error', '.queue-retry', '.queue-clear'],
    expect: `/文件不存在/.test(window.__qErr) && document.querySelector('.queue-item.failed .queue-kind').textContent === '识别' && window.__qLimits.asr === 1 && window.__qLimits.net === 3`,
    after: `(async () => { await window.api.queueClear(); delete window.__qErr; delete window.__qLimits; })()`,
  },
  // 2.6.2 护眼主题：设置里切到「护眼（暖色）」截图（自检会检查这套配色的对比度），结束后切回原来的主题
  {
    name: 'theme-sepia',
    go: `(async () => {
      window.__prevTheme = document.documentElement.getAttribute('data-theme');
      document.querySelector('.top-right .iconb[title="设置"]').click();
      for (let i = 0; i < 30 && !document.querySelector('.theme-select'); i++) await new Promise((r) => setTimeout(r, 100));
      ${setSelect('.theme-select', 'sepia')};
      await new Promise((r) => setTimeout(r, 400));
      document.querySelector('.theme-select').scrollIntoView({ block: 'center' });
    })()`,
    wait: 300,
    check: ['.theme-select', '.accent-select', '.theme-system'],
    expect: `document.documentElement.getAttribute('data-theme') === 'sepia' && getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() === '#f4ecd8'`,
    after: `(async () => {
      ${setSelect('.theme-select', "' + window.__prevTheme + '")};
      await new Promise((r) => setTimeout(r, 300));
      delete window.__prevTheme;
      ${clickText('.tab', '学习跟读')};
    })()`,
  },
  // 3.6 日语素材在学习页：3 句（引号里的问号不断句）、文字完整显示、不出英语音标；结束后删掉并回到原素材
  {
    name: 'ja-study',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      ${clickText('.tab', '学习跟读')};
      await sleep(200);
      window.__jaPrev = S.getState().activeId;
      const doc = await window.api.importText({ text: '今日は晴れです。「本当？」と聞いた。明日も一緒に行きましょう！', title: '日本語テスト', lang: 'ja' });
      S.setState((st) => ({ docs: [doc, ...st.docs], doc, activeId: doc.id, currentIdx: 0, view: 'study' }));
      window.__jaId = doc.id;
      for (let i = 0; i < 30 && document.querySelectorAll('.sentence-row').length !== 3; i++) await sleep(100);
      // 音色下拉只有日语音色；换成 Keita 只改 jaVoice，英语音色不动；最后换回默认
      const sel = document.querySelector('.voice-select');
      const en = S.getState().settings.voice;
      window.__jaVoice = { opts: [...sel.querySelectorAll('option')].map((o) => o.value), cur: sel.value, en };
      await S.getState().patchSettings({ autoPreviewVoice: false });
      ${setSelect('.voice-select', 'ja-JP-KeitaNeural')};
      await sleep(400);
      window.__jaVoice.after = { ja: S.getState().settings.jaVoice, en: S.getState().settings.voice };
      ${setSelect('.voice-select', 'ja-JP-NanamiNeural')};
      await sleep(300);
      await S.getState().patchSettings({ autoPreviewVoice: true });
      // 点「播放这一句」：配音用日语音色（之前误用了全局英语音色）
      document.querySelectorAll('.sentence-row')[0].querySelector('button[title="播放这一句"]').click();
      for (let i = 0; i < 400 && !(S.getState().doc.segments[0].ttsVoice); i++) await sleep(100);
      window.__jaVoice.played = S.getState().doc.segments[0].ttsVoice || '';
      document.querySelector('.audio-stop, .btn-stop') && document.querySelector('.audio-stop, .btn-stop').click();
    })()`,
    wait: 300,
    check: ['.sentence-row'],
    expect: `(() => { const rows = [...document.querySelectorAll('.sentence-row')]; return rows.length === 3 && rows[0].textContent.includes('今日は晴れです。') && rows[1].textContent.includes('「本当？」と聞いた。') && !document.querySelector('.sentence-row .ipa') && window.__jaVoice.opts.join() === 'ja-JP-NanamiNeural,ja-JP-KeitaNeural' && window.__jaVoice.cur === 'ja-JP-NanamiNeural' && window.__jaVoice.after.ja === 'ja-JP-KeitaNeural' && window.__jaVoice.after.en === window.__jaVoice.en && window.__jaVoice.played === 'ja-JP-NanamiNeural' && [...document.querySelectorAll('.mode-btn')].map((b) => b.textContent).slice(0, 2).join() === '中日,原文'; })()`,
    after: `(async () => {
      const S = window.__msStore;
      S.getState().removeDoc(window.__jaId);
      if (window.__jaPrev) S.getState().selectDoc(window.__jaPrev);
      delete window.__jaId; delete window.__jaPrev;
      await new Promise((r) => setTimeout(r, 300));
    })()`,
  },
  // 3.6 日语评分卡：词块按文节显示（言いました 不再拆成 言/いま/した），漏读建议按连续的一段说
  {
    name: 'ja-score',
    go: async () => {
      const prev = global.__smokeScoreHeard;
      global.__smokeScoreHeard = (t) => (t.includes('友達') ? '明日は晴れるかな' : prev ? prev(t) : t);
      global.__smokeKeepHistory = 1; // 审查：这次评分写进历史，检查日语语速趋势按字/分
      return `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const S = window.__msStore;
        ${clickText('.tab', '学习跟读')};
        await sleep(200);
        window.__jsPrev = S.getState().activeId;
        const doc = await window.api.importText({ text: '「明日は晴れるかな？」と友達が言いました。', title: '日本語評価', lang: 'ja' });
        S.setState((st) => ({ docs: [doc, ...st.docs], doc, activeId: doc.id, currentIdx: 0, view: 'study' }));
        window.__jsId = doc.id;
        await sleep(400);
        const pre = document.querySelector('.ctrl-line .toggle');
        window.__jsPreOn = !!(pre && pre.classList.contains('on'));
        if (window.__jsPreOn) pre.click();
        await sleep(200);
        document.querySelector('.shadow-btn').click();
        for (let i = 0; i < 40 && !document.querySelector('.rec-head'); i++) await sleep(100);
        await sleep(1500);
        ${clickText('.rec-actions .btn', '停止并评分')};
        for (let i = 0; i < 150 && !document.querySelector('.score-card'); i++) await sleep(100);
        for (let i = 0; i < 30 && !document.querySelector('.pace-curve'); i++) await sleep(100);
        window.__jsCurve = JSON.stringify(await window.api.historyProgress(window.__jsId));
        document.querySelector('.words-diff').scrollIntoView({ block: 'center' });
      })()`;
    },
    wait: 400,
    check: ['.score-card', '.word-chip.ok', '.word-chip.miss', '.sugg-item', '.pace-block', '.pace-wpm'],
    expect: `(() => { const chips = [...document.querySelectorAll('.word-chip')].map((c) => c.textContent); const sug = [...document.querySelectorAll('.sugg-item')].map((x) => x.textContent).join(' '); return chips.join('|') === '明日は|晴れるかな|と|友達が|言いました' && sug.includes('有 1 处没读出来：「と友達が言いました」') && !sug.includes('言、いま') && /字\\/分/.test(document.querySelector('.score-note').textContent) && !/wpm/.test(document.querySelector('.score-note').textContent) && document.querySelectorAll('.pace-word').length === 4 && /字\\/分/.test(document.querySelector('.pace-wpm').textContent) && !sug.includes('语速偏快') && (() => { const pc = document.querySelector('.pace-curve .pc-title'); window.__diag = pc ? pc.textContent : 'no pace-curve ' + window.__jsCurve; return !!pc && pc.textContent.includes('字/分') && !pc.textContent.includes('词/分') && pc.textContent.includes('参考约 300'); })(); })()`,
    after: `(async () => {
      const S = window.__msStore;
      if (window.__jsPreOn) document.querySelector('.ctrl-line .toggle').click();
      S.getState().removeDoc(window.__jsId);
      if (window.__jsPrev) S.getState().selectDoc(window.__jsPrev);
      delete window.__jsId; delete window.__jsPrev;
      await new Promise((r) => setTimeout(r, 300));
    })()`,
  },
  // 3.6 假名注音（Q79）：日语素材的学习页有「假名注音」开关，打开后汉字上方出平假名（送假名不重复标）；英语的「发音标注」不出现
  {
    name: 'ja-furigana',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      ${clickText('.tab', '学习跟读')};
      await sleep(200);
      window.__jfPrev = S.getState().activeId;
      const doc = await window.api.importText({ text: '「明日は晴れるかな？」と友達が言いました。毎日少しずつ練習するのが大切です。', title: '日本語ふりがな', lang: 'ja' });
      S.setState((st) => ({ docs: [doc, ...st.docs], doc, activeId: doc.id, currentIdx: 0, view: 'study' }));
      window.__jfId = doc.id;
      for (let i = 0; i < 30 && !document.querySelector('.furi-toggle'); i++) await sleep(100);
      window.__jf = { pros: !!document.querySelector('.prosody-toggle'), offRuby: document.querySelectorAll('.sentence-row ruby').length };
      document.querySelector('.furi-toggle').click();
      for (let i = 0; i < 50 && !document.querySelector('.sentence-row ruby'); i++) await sleep(100);
      await sleep(200);
    })()`,
    wait: 300,
    check: ['.furi-toggle.on', '.furi-text', '.sentence-row ruby rt'],
    expect: `(() => { const rubies = [...document.querySelectorAll('.sentence-row ruby')].map((r) => r.firstChild.textContent + ':' + r.querySelector('rt').textContent); const row = document.querySelector('.sentence-row .furi-text'); return window.__jf.pros === false && window.__jf.offRuby === 0 && rubies.includes('明日:あした') && rubies.includes('晴:は') && rubies.includes('友達:ともだち') && rubies.includes('練習:れんしゅう') && !!row && row.textContent.replace(/[ぁ-ゖ]+(?=[^ぁ-ゖ])/g, (m) => m).length > 0; })()`,
    after: `(async () => {
      const S = window.__msStore;
      await S.getState().patchSettings({ furigana: false });
      S.getState().removeDoc(window.__jfId);
      if (window.__jfPrev) S.getState().selectDoc(window.__jfPrev);
      delete window.__jfId; delete window.__jfPrev; delete window.__jf;
      await new Promise((r) => setTimeout(r, 300));
    })()`,
  },
  // 3.6 学习语言：粘贴框里有学习语言下拉，默认跟设置（英语）；主进程按 lang 导入日语（带 lang、按「。」断句），不传就是英语、不带 lang
  {
    name: 'learn-lang-paste',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const ja = await window.api.importText({ text: '今日は晴れです。「本当？」と聞いた。明日も行きます！', title: 'ja-test', lang: 'ja' });
      const en = await window.api.importText({ text: 'I like tea. Do you?', title: 'en-test' });
      window.__ll = { ja: ja.lang, jaN: ja.segments.length, enHas: 'lang' in en };
      await window.api.removeDoc(ja.id);
      await window.api.removeDoc(en.id);
      ${clickText('.tab', '学习跟读')};
      await sleep(200);
      ${clickText('.btn', '粘贴文本')};
      for (let i = 0; i < 20 && !document.querySelector('.paste-lang'); i++) await sleep(100);
      window.__ll.def = document.querySelector('.paste-lang').value;
      window.__ll.opts = document.querySelectorAll('.paste-lang option').length;
      ${setSelect('.paste-lang', 'ja')};
      await sleep(150);
    })()`,
    wait: 300,
    check: ['.modal-lang', '.paste-lang', '.modal-title-input'],
    expect: `window.__ll.ja === 'ja' && window.__ll.jaN === 3 && window.__ll.enHas === false && window.__ll.def === 'en' && window.__ll.opts === 2 && document.querySelector('.paste-lang').value === 'ja' && document.querySelector('.modal-title').textContent === '粘贴日语文本'`,
    after: `${clickText('.modal-foot .btn', '取消')}`,
  },
  {
    name: 'learn-lang-settings',
    go: `(async () => {
      document.querySelector('.top-right .iconb[title="设置"]').click();
      for (let i = 0; i < 30 && !document.querySelector('.learn-lang'); i++) await new Promise((r) => setTimeout(r, 100));
      // 选日语时出现「要下载多语种模型」的提示，再换回英语
      ${setSelect('.learn-lang', 'ja')};
      for (let i = 0; i < 20 && !document.querySelector('.learn-lang-asr'); i++) await new Promise((r) => setTimeout(r, 100));
      window.__llJa = !!document.querySelector('.learn-lang-asr');
      ${setSelect('.learn-lang', 'en')};
      for (let i = 0; i < 20 && document.querySelector('.learn-lang-asr'); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.learn-lang').scrollIntoView({ block: 'center' });
    })()`,
    wait: 300,
    check: ['.learn-lang'],
    expect: `document.querySelector('.learn-lang').value === 'en' && document.querySelectorAll('.learn-lang option').length === 2 && !document.querySelector('.learn-lang-asr') && window.__llJa === true`,
    after: `${clickText('.tab', '学习跟读')}`,
  },
  // Q87：公共翻译备用服务开关——第一次开启前先说明文字会发到哪些服务，取消不开启，确认后才开启；关闭不再追问
  {
    name: 'public-translate',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      // 明暗两轮各跑一遍，先回到「从没开过」的状态
      await window.__msStore.getState().patchSettings({ allowPublicTranslateFallback: false, publicTranslateAck: false });
      document.querySelector('.top-right .iconb[title="设置"]').click();
      for (let i = 0; i < 30 && !document.querySelector('.public-tr-toggle'); i++) await sleep(100);
      const tg = () => document.querySelector('.public-tr-toggle');
      const st = async () => (await window.api.getSettings()).allowPublicTranslateFallback === true;
      const r = { start: await st() };
      tg().click();
      await sleep(300);
      r.ack = !!document.querySelector('.public-tr-ack');
      r.ackText = document.querySelector('.public-tr-ack') ? document.querySelector('.public-tr-ack').textContent : '';
      r.afterAsk = await st();
      document.querySelector('.public-tr-cancel').click();
      await sleep(300);
      r.cancelled = !document.querySelector('.public-tr-ack') && !(await st()) && !tg().checked;
      tg().click();
      await sleep(300);
      document.querySelector('.public-tr-ack').scrollIntoView({ block: 'center' });
      window.__pt = r;
    })()`,
    wait: 300,
    check: ['.public-tr-ack'],
    expect: `window.__pt.start === false && window.__pt.ack && window.__pt.afterAsk === false && window.__pt.cancelled && /MyMemory/.test(window.__pt.ackText) && /Google/.test(window.__pt.ackText) && /Ollama/.test(window.__pt.ackText)`,
    after: `document.querySelector('.public-tr-ok').click()`,
  },
  {
    name: 'public-translate-on',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await sleep(400);
      const s = await window.api.getSettings();
      window.__pt2 = { on: s.allowPublicTranslateFallback === true, ack: s.publicTranslateAck === true, checked: document.querySelector('.public-tr-toggle').checked, panel: !!document.querySelector('.public-tr-ack') };
      document.querySelector('.public-tr-toggle').scrollIntoView({ block: 'center' });
    })()`,
    wait: 300,
    check: ['.public-tr-toggle'],
    expect: `window.__pt2.on && window.__pt2.ack && window.__pt2.checked && !window.__pt2.panel`,
    after: `document.querySelector('.public-tr-toggle').click()`,
  },
  {
    name: 'public-translate-off',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await sleep(400);
      const s = await window.api.getSettings();
      window.__pt3 = { off: s.allowPublicTranslateFallback === false, ack: s.publicTranslateAck === true, checked: document.querySelector('.public-tr-toggle').checked, panel: !!document.querySelector('.public-tr-ack') };
    })()`,
    wait: 200,
    check: ['.public-tr-toggle'],
    expect: `window.__pt3.off && window.__pt3.ack && !window.__pt3.checked && !window.__pt3.panel`,
    after: `${clickText('.tab', '学习跟读')}`,
  },
  // 设置页排版：全局快捷键的「开启」勾选框和自己的标题在同一项、顶端对齐（之前上下居中，看起来像属于「外观」）
  {
    name: 'settings-ghk-layout',
    go: `(async () => {
      document.querySelector('.top-right .iconb[title="设置"]').click();
      for (let i = 0; i < 30 && !document.querySelector('.ghk-on'); i++) await new Promise((r) => setTimeout(r, 100));
      document.querySelector('.ghk-on').scrollIntoView({ block: 'center' });
    })()`,
    wait: 300,
    check: ['.ghk-on', '.ghk-label'],
    expect: `(() => { const cb = document.querySelector('.ghk-on'); const f = cb.closest('.field'); const lab = f.querySelector('.field-label'); const dy = Math.abs(cb.getBoundingClientRect().top - lab.getBoundingClientRect().top); return lab.textContent === '全局快捷键' && f.classList.contains('field-top') && dy < 14 && cb.parentElement.textContent.includes('开启全局快捷键'); })()`,
    after: `${clickText('.tab', '学习跟读')}`,
  },
  // 审查 2026-11-17 高优先级 d：识别模型只在文件真的随包时标「内置」；本机没有的标「未下载」并给出联网提示
  {
    name: 'settings-asr-honest',
    go: `(async () => {
      document.querySelector('.top-right .iconb[title="设置"]').click();
      for (let i = 0; i < 30 && !document.querySelector('.asr-model-select'); i++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 300));
      document.querySelector('.asr-model-select').scrollIntoView({ block: 'center' });
    })()`,
    wait: 300,
    check: ['.asr-model-select'],
    expect: `(() => { const sel = document.querySelector('.asr-model-select'); const opts = [...sel.options].map((o) => o.textContent); const cur = sel.options[sel.selectedIndex].textContent; const okLabels = opts.every((t) => /（(内置|已下载|未下载，首次使用需联网|自定义)/.test(t)); const missing = cur.includes('未下载'); return okLabels && opts.some((t) => t.startsWith('small.en')) && missing === !!document.querySelector('.asr-missing') && !document.body.textContent.includes('装好就能离线识别'); })()`,
    after: `${clickText('.tab', '学习跟读')}`,
  },
  // 1.1.3 角色扮演：粘贴一段「Name: 台词」对话 → 句子带说话人标签 → 选我演 Tom 开始：Waiter 的句子先播放，轮到 Tom 时不播放而是进入录音（假麦克风）；结束后删掉这篇
  {
    name: 'roleplay',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      ${clickText('.tab', '学习跟读')};
      await sleep(300);
      const act = document.querySelector('.lib-item.active .lib-title');
      window.__rpPrev = act ? act.textContent : '';
      ${clickText('.btn', '粘贴文本')};
      for (let i = 0; i < 20 && !document.querySelector('.modal-textarea'); i++) await sleep(100);
      ${setText('.modal-textarea', 'Waiter: Good morning. What would you like?\nTom: A coffee with milk, please.\nWaiter: Small or large?\nTom: A small one, please.')};
      await sleep(100);
      ${clickText('.modal-foot .btn.primary', '导入')};
      for (let i = 0; i < 300 && !document.querySelector('.rp-select'); i++) await sleep(100);
      ${setSelect('.rp-select', 'Tom')};
      await sleep(200);
      window.__rpTrace = [];
      document.querySelector('.rp-start').click();
      for (let i = 0; i < 300 && !document.querySelector('.rp-turn'); i++) await sleep(100);
    })()`,
    wait: 400,
    check: ['.rp-block .panel-title', '.rp-turn-head', '.rp-turn-text', '.seg-speaker'],
    expect: `(() => { const t = window.__rpTrace || []; const rec = t.find((x) => x.kind === 'record'); return document.querySelectorAll('.seg-speaker').length === 5 && !!document.querySelector('.rp-turn') && t[0] && t[0].kind === 'play' && t[0].i === 0 && !!rec && rec.i === 2 && rec.playing === false && !t.some((x) => x.kind === 'play' && x.i === 2); })()`,
    after: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('.rp-start').click();
      await sleep(300);
      delete window.__rpTrace;
      const item = document.querySelector('.lib-item.active');
      item.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 120, clientY: 200 }));
      for (let i = 0; i < 20 && !document.querySelector('.lib-menu .danger'); i++) await sleep(100);
      document.querySelector('.lib-menu .danger').click();
      for (let i = 0; i < 20 && !document.querySelector('.confirm-modal .btn.primary.danger'); i++) await sleep(100);
      document.querySelector('.confirm-modal .btn.primary.danger').click();
      await sleep(400);
      const prev = [...document.querySelectorAll('.lib-item')].find((x) => x.querySelector('.lib-title').textContent === window.__rpPrev);
      if (prev) prev.click();
      delete window.__rpPrev;
      await sleep(300);
    })()`,
  },
  // 1.1.5 AI 生成素材：接假的 AI 服务，侧栏「AI 生成素材」→ 选 C1 生成 → 预览里显示标题、词数和复核等级（比 C1 低两级以上，提示偏简单）；不导入，关掉弹窗
  {
    name: 'ai-generate',
    go: async () => {
      const port = await startFakeAi();
      return `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const list = await window.api.llmList();
        for (const p of list.providers) await window.api.llmRemove(p.id);
        const r = await window.api.llmSave({ preset: 'deepseek', name: '测试服务', baseUrl: 'http://127.0.0.1:${port}/v1', model: 'fake-gen', needsKey: true }, 'sk-fake-deepseek');
        await window.api.llmRoutes({ generate: r.saved });
        ${clickText('.tab', '学习跟读')};
        await sleep(300);
        document.querySelector('.gen-open').click();
        for (let i = 0; i < 20 && !document.querySelector('.gen-topic'); i++) await sleep(100);
        ${setInput('.gen-topic', "'a Saturday market'")};
        ${setSelect('.gen-level', 'C1')};
        await sleep(100);
        document.querySelector('.gen-run').click();
        for (let i = 0; i < 100 && !document.querySelector('.gen-preview'); i++) await sleep(100);
        // Q55：重试由用户点「重新生成」触发，上一版留着，可以翻回去
        window.__genVer = [];
        document.querySelector('.gen-run').click();
        for (let i = 0; i < 100 && !document.querySelector('.gen-versions'); i++) await sleep(100);
        window.__genVer.push(document.querySelector('.gen-ver').textContent);
        document.querySelector('.gen-prev').click();
        await sleep(100);
        window.__genVer.push(document.querySelector('.gen-ver').textContent);
        document.querySelector('.gen-next').click();
        await sleep(100);
      })()`;
    },
    wait: 300,
    check: ['.gen-modal .modal-title', '.gen-title', '.gen-meta', '.gen-warn', '.gen-text p', '.gen-form label', '.gen-versions', '.gen-prev', '.gen-next'],
    expect: `window.__genVer.join('|') === '第 2 / 2 版|第 1 / 2 版' && document.querySelector('.gen-ver').textContent === '第 2 / 2 版' && document.querySelector('.gen-title').textContent === 'A Day at the Market' && document.querySelectorAll('.gen-text p').length === 2 && !!document.querySelector('.gen-warn') && ['A1', 'A2', 'B1'].includes(document.querySelector('.gen-level-tag').textContent) && !!document.querySelector('.gen-import')`,
    after: `(async () => {
      ${clickText('.gen-modal .modal-foot .btn', '关闭')};
      await new Promise((r) => setTimeout(r, 200));
      const list = await window.api.llmList();
      for (const p of list.providers) await window.api.llmRemove(p.id);
    })()`,
  },
  // 1.3.3 发音标注：学习页打开「发音标注」后句子按词渲染（重读、弱读、连读弧线、句末语调箭头），关掉恢复原样
  {
    name: 'prosody',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      ${clickText('.tab', '学习跟读')};
      await sleep(300);
      document.querySelector('.prosody-toggle').click();
      for (let i = 0; i < 30 && !document.querySelector('.row-en .pros'); i++) await sleep(100);
    })()`,
    wait: 300,
    check: ['.row-en .pw-stress', '.row-en .pw-weak', '.prosody-toggle.on'],
    expect: `document.querySelectorAll('.row-en .pros').length >= 2 && !!document.querySelector('.row-en .pw-stress') && !!document.querySelector('.row-en .pw-tone')`,
    after: `(async () => {
      document.querySelector('.prosody-toggle').click();
      for (let i = 0; i < 30 && document.querySelector('.row-en .pros'); i++) await new Promise((r) => setTimeout(r, 100));
      if (document.querySelector('.row-en .pros')) throw new Error('关掉发音标注后还在');
    })()`,
  },
  // 1.3.3 连读弱读专项：发音练习 → 连读弱读 → 连读组 10 句都有连读弧线；切到语调组每句都有箭头；切回最小对立词对
  {
    name: 'pron-connected',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      ${clickText('.tab', '发音练习')};
      await sleep(300);
      document.querySelector('.pron-tab-cs').click();
      for (let i = 0; i < 30 && !document.querySelector('.cs-text .pros'); i++) await sleep(100);
      window.__csLinks = [...document.querySelectorAll('.cs-row')].filter((r) => r.querySelector('.pw-link')).length;
      document.querySelector('.cs-group[data-key="tone"]').click();
      await sleep(400);
      window.__csTones = document.querySelectorAll('.cs-row .pw-tone').length;
      document.querySelector('.cs-group[data-key="weak"]').click();
      await sleep(400);
    })()`,
    wait: 300,
    check: ['.cs-legend .accent-rules', '.cs-tip', '.cs-text', '.cs-text .pw-weak', '.cs-legend', '.cs-group.on'],
    expect: `window.__csLinks === 10 && window.__csTones === 10 && document.querySelectorAll('.cs-row').length === 10 && document.querySelector('.cs-legend .accent-rules').textContent === '美式规则'`,
    after: `(async () => {
      delete window.__csLinks; delete window.__csTones;
      document.querySelector('.cs-group[data-key="link"]').click();
      ${clickText('.pron-tabs .mode-btn', '最小对立词对')};
      await new Promise((r) => setTimeout(r, 200));
      ${clickText('.tab', '学习跟读')};
    })()`,
  },
  // 2.5.2 原视频画面：生成一段 6 秒的 H.264 mkv → 走真实的转封装（prepareVideo）得到 mp4 → 挂到一篇素材上；
  // 学习页显示视频区域，选第 2 句画面跳到这一句开头；音色切到原声后点播放，用的是视频元素（画面在走）；结束后删掉
  {
    name: 'video',
    go: async () => {
      const os = require('os');
      const fs = require('fs');
      const path = require('path');
      const ff = require('../../electron/lib/ffmpeg');
      const { prepareVideo } = require('../../electron/lib/video');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-video-'));
      const mkv = path.join(dir, 'source.mkv');
      await ff.run(['-y', '-hide_banner', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', mkv]);
      const info = await ff.probe(mkv);
      const mp4 = await prepareVideo(mkv, info, { run: ff.run, outDir: dir });
      if (!mp4 || !mp4.endsWith('video.mp4')) throw new Error('转封装失败：' + mp4);
      return `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const S = window.__msStore;
        ${clickText('.tab', '学习跟读')};
        await sleep(200);
        window.__vPrev = S.getState().activeId;
        window.__vVoice = S.getState().settings.voice;
        const doc = await window.api.importText({ text: 'This is the first line of the video. Here is the second line of it. And this is the last one.', title: 'Video test' });
        await window.api.updateDoc(doc.id, { videoPath: ${JSON.stringify(mp4)}, playbackPath: ${JSON.stringify(mp4)}, sourceType: 'video', duration: 6 });
        const fresh = await window.api.getDoc(doc.id);
        S.setState((st) => ({ docs: [fresh, ...st.docs], doc: fresh, activeId: fresh.id, currentIdx: 0, view: 'study' }));
        window.__vId = fresh.id;
        for (let i = 0; i < 50 && !(document.querySelector('.video-el') && document.querySelector('.video-el').readyState >= 2); i++) await sleep(100);
        const v = document.querySelector('.video-el');
        S.getState().setCurrentIdx(1);
        await sleep(500);
        window.__vSeek = Math.abs(v.currentTime - fresh.segments[1].start);
        await S.getState().patchSettings({ voice: 'original' });
        await sleep(200);
        document.querySelectorAll('.sentence-row')[1].querySelector('button[title="播放这一句"]').click();
        await sleep(900);
        window.__vPlaying = !v.paused && v.currentTime > fresh.segments[1].start;
      })()`;
    },
    wait: 200,
    check: ['.video-title', '.video-pip', '.video-toggle'],
    expect: `!!document.querySelector('.video-el') && window.__vSeek < 0.3 && window.__vPlaying === true`,
    after: `(async () => {
      const S = window.__msStore;
      document.querySelector('.video-el') && document.querySelector('.video-el').pause();
      await S.getState().patchSettings({ voice: window.__vVoice });
      S.getState().removeDoc(window.__vId);
      if (window.__vPrev) S.getState().selectDoc(window.__vPrev);
      delete window.__vId; delete window.__vPrev; delete window.__vVoice; delete window.__vSeek; delete window.__vPlaying;
      await new Promise((r) => setTimeout(r, 300));
    })()`,
  },
  // 2.5.1 更多来源：本机起一个小网站（一篇带导航/广告/评论的文章 + 一个播客 RSS）；
  // 弹窗里列出 RSS 剧集（截图）；网页导入走真实的抓取+正文提取，只留正文；结束后删掉导入的素材
  {
    name: 'sources',
    go: async () => {
      const http = require('http');
      const para = (n) => `<p>${'Paragraph ' + n + ' of the story talks about a small town by the sea, where people walk to the market every morning and buy fresh bread. '.repeat(2)}</p>`;
      const html = `<html><head><title>A Morning by the Sea | Daily Site</title><script>var ad=1</script></head><body>
        <nav><a href="/">Home</a> <a href="/news">News</a> <a href="/sport">Sport</a></nav>
        <article><h1>A Morning by the Sea</h1>${para(1)}${para(2)}${para(3)}<div class="share-buttons"><p>Share this article on social media now please</p></div></article>
        <aside><p>Advertisement: buy the best shoes in town today at our shop</p></aside>
        <div class="comments"><p>Great article, thanks for writing it, I loved every word!</p></div>
        <footer><p>Copyright Daily Site. All rights reserved. Privacy policy.</p></footer></body></html>`;
      const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>Easy English Talks</title>
        <item><title>Episode 2: At the Market</title><pubDate>Tue, 10 Nov 2026 08:00:00 GMT</pubDate><itunes:duration>12:30</itunes:duration><enclosure url="http://x.invalid/ep2.mp3" type="audio/mpeg"/></item>
        <item><title>Episode 1: Saying Hello</title><pubDate>Tue, 03 Nov 2026 08:00:00 GMT</pubDate><itunes:duration>10:05</itunes:duration><enclosure url="http://x.invalid/ep1.mp3" type="audio/mpeg"/></item>
        <item><title>Blog post without audio</title></item></channel></rss>`;
      const port = await new Promise((resolve) => {
        const srv = http.createServer((req, res) => {
          if (req.url.startsWith('/feed')) {
            res.writeHead(200, { 'content-type': 'application/rss+xml' });
            res.end(rss);
          } else {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
            res.end(html);
          }
        });
        srv.listen(0, '127.0.0.1', () => resolve(srv.address().port));
        srv.unref();
      });
      return `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const S = window.__msStore;
        ${clickText('.tab', '学习跟读')};
        await sleep(200);
        window.__srcPrev = S.getState().activeId;
        const doc = await window.api.importWeb('http://127.0.0.1:${port}/story');
        window.__srcId = doc.id;
        const t = doc.segments.map((x) => x.text).join(' ');
        window.__srcOk = doc.title === 'A Morning by the Sea' && /small town by the sea/.test(t) && !/Advertisement|Great article|Copyright|Share this/.test(t) && doc.sourceType === 'web';
        document.querySelector('.sources-open').click();
        await sleep(200);
        document.querySelector('.src-tab[data-key="rss"]').click();
        await sleep(100);
        ${setInput('.src-url', JSON.stringify('http://127.0.0.1:' + port + '/feed.xml'))};
        document.querySelector('.src-go').click();
        for (let i = 0; i < 30 && !document.querySelector('.src-item'); i++) await sleep(100);
      })()`;
    },
    wait: 300,
    check: ['.src-modal', '.src-tabs', '.src-list-title'],
    expect: `window.__srcOk === true && document.querySelectorAll('.src-item').length === 2 && /Easy English Talks/.test(document.querySelector('.src-list-title').textContent)`,
    after: `(async () => {
      const S = window.__msStore;
      const m = document.querySelector('.modal-mask'); if (m) m.click();
      if (window.__srcId) await window.api.removeDoc(window.__srcId).catch(() => {});
      if (window.__srcPrev) S.getState().selectDoc(window.__srcPrev);
      delete window.__srcId; delete window.__srcPrev; delete window.__srcOk;
      await new Promise((r) => setTimeout(r, 300));
    })()`,
  },
  // 2.6.3 字号与无障碍：设置里调成特大字号 + 衬线体 + 宽松行距，学习页句子跟着变；
  // 纯图标按钮都有可读的名称；键盘聚焦有可见的焦点环；截设置页的新控件
  {
    name: 'a11y-reading',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      const st = S.getState().settings;
      window.__a11yPrev = { readingSize: st.readingSize || 3, readingFont: st.readingFont || 'sans', readingLeading: st.readingLeading || 'normal' };
      ${clickText('.tab', '学习跟读')};
      await S.getState().patchSettings({ readingSize: 5, readingFont: 'serif', readingLeading: 'relaxed' });
      await sleep(400);
      const en = document.querySelector('.row-en');
      const cs = en ? getComputedStyle(en) : null;
      window.__a11yFont = cs ? cs.fontSize + '|' + cs.fontFamily + '|' + cs.lineHeight : '';
      const icons = [...document.querySelectorAll('button')].filter((b) => !(b.textContent || '').trim() && b.offsetParent);
      window.__a11yUnnamed = icons.filter((b) => !b.getAttribute('aria-label')).map((b) => b.className);
      const b = document.querySelector('.tab');
      b.focus({ focusVisible: true });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      window.__a11yRing = getComputedStyle(document.activeElement).boxShadow;
      document.querySelector('.iconb[title="设置"]').click();
      await sleep(300);
      const f = document.querySelector('.reading-size');
      f && f.scrollIntoView({ block: 'center' });
      await sleep(200);
    })()`,
    wait: 300,
    check: ['.reading-size', '.reading-font', '.ui-zoom', '.reading-preview'],
    expect: `window.__a11yFont.startsWith('19px|') && /Georgia/.test(window.__a11yFont) && window.__a11yUnnamed.length === 0 && getComputedStyle(document.querySelector('.reading-preview')).fontSize === '19px'`,
    after: `(async () => {
      const S = window.__msStore;
      await S.getState().patchSettings(window.__a11yPrev);
      ${clickText('.tab', '学习跟读')};
      delete window.__a11yPrev; delete window.__a11yFont; delete window.__a11yUnnamed; delete window.__a11yRing;
      await new Promise((r) => setTimeout(r, 300));
    })()`,
  },
  // 2.6.5 新手引导：从「帮助 / 关于」重新打开；第 3 步（跟读）高亮麦克风并截图；之后一路下一步到完成，onboardingDone 变成 true
  {
    name: 'onboarding',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      window.__tourPrev = !!S.getState().settings.onboardingDone;
      await S.getState().patchSettings({ onboardingDone: false });
      document.querySelector('.iconb[title="帮助 / 关于"]').click();
      await sleep(300);
      document.querySelector('.tour-again').click();
      await sleep(400);
      window.__tourFirst = document.querySelector('.tour-card').dataset.step;
      document.querySelector('.tour-next').click();
      await sleep(200);
      document.querySelector('.tour-next').click();
      await sleep(400);
      window.__tourStep = document.querySelector('.tour-card').dataset.step;
    })()`,
    wait: 300,
    check: ['.tour-card', '.tour-hole', '.tour-skip', '.tour-prev'],
    expect: `window.__tourFirst === '0' && window.__tourStep === '2' && /跟读评分/.test(document.querySelector('.tour-title').textContent)`,
    after: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      for (let k = 0; k < 8 && document.querySelector('.tour-next'); k++) { document.querySelector('.tour-next').click(); await sleep(150); }
      await sleep(300);
      window.__tourDone = !document.querySelector('.tour-card') && S.getState().settings.onboardingDone === true;
      if (!window.__tourDone) throw new Error('引导没有正常结束');
      await S.getState().patchSettings({ onboardingDone: window.__tourPrev });
      delete window.__tourPrev; delete window.__tourFirst; delete window.__tourStep; delete window.__tourDone;
    })()`,
  },
  // 2.6.4 英文界面：设置里切到 English，顶栏、素材栏、更多来源弹窗立即变英文（截图）；切回中文
  {
    name: 'i18n-en',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      ${clickText('.tab', '学习跟读')};
      await S.getState().patchSettings({ uiLang: 'en' });
      await sleep(400);
      window.__enTabs = [...document.querySelectorAll('.tab span')].map((x) => x.textContent).join('|');
      document.querySelector('.sources-open').click();
      await sleep(300);
    })()`,
    wait: 300,
    check: ['.tab', '.src-modal', '.modal-title'],
    expect: `window.__enTabs.startsWith('Study|Dictation|Vocabulary') && document.documentElement.lang === 'en' && document.querySelector('.modal-title').textContent === 'More import sources' && /Import file/.test(document.querySelector('.import-row').textContent)`,
    after: `(async () => {
      const S = window.__msStore;
      const m = document.querySelector('.modal-mask'); if (m) m.click();
      await S.getState().patchSettings({ uiLang: 'zh-CN' });
      delete window.__enTabs;
      await new Promise((r) => setTimeout(r, 300));
    })()`,
  },
  // 2.4.5 自动弹出：模拟「周一打开」（直接设 reportPopup）；有学习记录就弹出报告弹窗（截图），没有就静默记为已弹；关掉后记下这个周期
  {
    name: 'report-popup',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      window.__rpPrev = S.getState().settings.reportLastShown || '';
      S.setState({ reportPopup: { kind: 'week', id: 'week:ui-test' } });
      for (let i = 0; i < 30 && !(document.querySelector('.report-modal .report-grid') || document.querySelector('.report-modal .report-empty') || !S.getState().reportPopup); i++) await sleep(100);
      await sleep(300);
      window.__rpShown = !!document.querySelector('.report-modal .report-grid');
    })()`,
    wait: 300,
    check: [],
    expect: `window.__rpShown ? getComputedStyle(document.querySelector('.report-mask')).visibility === 'visible' && !!document.querySelector('.report-close') : window.__msStore.getState().settings.reportLastShown === 'week:ui-test'`,
    after: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      const c = document.querySelector('.report-close'); if (c) c.click();
      await sleep(300);
      if (S.getState().reportPopup) throw new Error('报告弹窗没有关掉');
      if (S.getState().settings.reportLastShown !== 'week:ui-test') throw new Error('没有记下已弹出的周期');
      await S.getState().patchSettings({ reportLastShown: window.__rpPrev });
      delete window.__rpPrev; delete window.__rpShown;
    })()`,
  },
  // 2.5.4 翻译、配音进队列：导入一篇 12 句的文本，配音任务出现在队列里（种类「配音」），中途取消后任务状态是已取消、
  // 已配好的句子保留；翻译任务也走队列（种类「翻译」）
  {
    name: 'queue-tts',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const text = Array.from({ length: 12 }, (_, i) => 'Queue test sentence number ' + (i + 1) + ' is here for you.').join(' ');
      const doc = await window.api.importText({ text, title: 'Queue TTS test' });
      window.__qtId = doc.id;
      const tr = window.api.translateDoc(doc.id, 'all', true).catch((e) => ({ error: e.message }));
      const p = window.api.ttsDoc(doc.id, true, true).then(() => 'done', (e) => e.message);
      let job = null;
      for (let i = 0; i < 50 && !job; i++) {
        await sleep(50);
        job = (await window.api.queueList()).jobs.find((j) => j.kind === 'tts' && j.meta && j.meta.docId === doc.id && j.state === 'running');
      }
      window.__qtKinds = (await window.api.queueList()).jobs.filter((j) => j.meta && j.meta.docId === doc.id).map((j) => j.kind).sort().join(',');
      if (job) await window.api.queueCancel(job.id);
      window.__qtRes = await p;
      await tr;
      window.__qtState = ((await window.api.queueList()).jobs.find((j) => job && j.id === job.id) || {}).state;
      window.__qtLimits = (await window.api.queueList()).limits;
    })()`,
    wait: 200,
    check: [],
    expect: `window.__qtKinds === 'translate,tts' && ((window.__qtRes === '已取消' || /已取消/.test(window.__qtRes)) && window.__qtState === 'canceled' || window.__qtRes === 'done') && window.__qtLimits.tts === 2 && window.__qtLimits.translate === 2`,
    after: `(async () => { if (window.__qtId) await window.api.removeDoc(window.__qtId).catch(() => {}); await window.api.queueClear(); delete window.__qtId; delete window.__qtKinds; delete window.__qtRes; delete window.__qtState; delete window.__qtLimits; })()`,
  },
  // 2.6.4 英文界面（第二批）：设置页、学习统计切到英文后基本没有中文（统计页里中文占比 < 15%，素材标题等用户内容除外）
  {
    name: 'i18n-en-pages',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      await S.getState().patchSettings({ uiLang: 'en' });
      S.getState().setView('stats');
      await sleep(800);
      const txt = (document.querySelector('.main') || document.body).innerText;
      const cjk = (txt.match(/[\u4e00-\u9fa5]/g) || []).length;
      window.__enRatio = cjk / Math.max(1, txt.replace(/\\s/g, '').length);
      S.getState().setView('settings');
      await sleep(500);
      window.__enSettings = document.body.innerText.includes('Interface language') && document.body.innerText.includes('Daily goals');
    })()`,
    wait: 300,
    check: ['.tab'],
    expect: `window.__enSettings === true && window.__enRatio < 0.15`,
    after: `(async () => {
      const S = window.__msStore;
      await S.getState().patchSettings({ uiLang: 'zh-CN' });
      S.getState().setView('study');
      delete window.__enRatio; delete window.__enSettings;
      await new Promise((r) => setTimeout(r, 300));
    })()`,
  },
  // 2.5.4 暂停 / 继续：配音并发调成 1，两篇素材同时配音，第二个（排队中）暂停 → 面板显示「已暂停」和「继续」（截图）；
  // 继续后两个都做完；并发改回 2
  {
    name: 'queue-pause',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      ${clickText('.tab', '学习跟读')};
      window.__qpPrev = window.__msStore.getState().activeId;
      await window.api.queueLimit('tts', 1);
      const stamp = String(Date.now() % 100000);
      const mk = (n) => Array.from({ length: 8 }, (_, i) => 'Pause test ' + n + ' run ' + stamp + ' sentence ' + (i + 1) + ' is right here.').join(' ');
      const d1 = await window.api.importText({ text: mk('one'), title: 'Pause test one' });
      const d2 = await window.api.importText({ text: mk('two'), title: 'Pause test two' });
      window.__qpIds = [d1.id, d2.id];
      window.__qpP = [window.api.ttsDoc(d1.id, true, true).then(() => 'done', (e) => e.message), window.api.ttsDoc(d2.id, true, true).then(() => 'done', (e) => e.message)];
      let j2 = null;
      for (let i = 0; i < 40 && !j2; i++) {
        await sleep(25);
        j2 = (await window.api.queueList()).jobs.find((j) => j.kind === 'tts' && j.meta && j.meta.docId === d2.id && j.state === 'queued');
      }
      window.__qpJob = j2 && j2.id;
      if (j2) await window.api.queuePause(j2.id);
      await sleep(300);
      window.__qpState = ((await window.api.queueList()).jobs.find((j) => j.id === window.__qpJob) || {}).state;
    })()`,
    wait: 200,
    check: ['.queue-panel', '.queue-state'],
    expect: `window.__qpState === 'paused' && !!document.querySelector('.queue-item.paused .queue-resume')`,
    after: `(async () => {
      if (window.__qpJob) await window.api.queueResume(window.__qpJob);
      const r = await Promise.all(window.__qpP || []);
      await window.api.queueLimit('tts', 2);
      for (const id of window.__qpIds || []) if (window.__msStore.getState().docs.some((d) => d.id === id)) window.__msStore.getState().removeDoc(id); else await window.api.removeDoc(id).catch(() => {});
      await window.api.queueClear();
      if (window.__qpPrev) window.__msStore.getState().selectDoc(window.__qpPrev);
      delete window.__qpPrev;
      if (r.some((x) => x !== 'done')) throw new Error('继续后没有做完：' + r.join(','));
      delete window.__qpIds; delete window.__qpP; delete window.__qpJob; delete window.__qpState;
    })()`,
  },
  // 2.5.4 重启恢复：往数据目录写一份 queue.json（一个网页导入任务，模拟上次没做完），让程序按启动流程恢复；
  // 任务重新入队并做完，新素材出现在列表里
  {
    name: 'queue-restore',
    go: async () => {
      const http = require('http');
      const para = '<p>' + 'The old lighthouse keeper climbed the stairs every evening and lit the great lamp for the ships at sea. '.repeat(3) + '</p>';
      const port = await new Promise((resolve) => {
        const srv = http.createServer((req, res) => {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end('<html><head><title>The Lighthouse Keeper</title></head><body><article><h1>The Lighthouse Keeper</h1>' + para + para + '</article></body></html>');
        });
        srv.listen(0, '127.0.0.1', () => resolve(srv.address().port));
        srv.unref();
      });
      // 要恢复的任务交给 queue:restore 在恢复前一刻写盘（之前在这里直接写，前面视图的翻译任务一变化就被延迟写盘覆盖，PC 上偶发失败）
      global.__smokeQueueSpec = [{ type: 'web', args: { url: 'http://127.0.0.1:' + port + '/lh' }, title: 'restore test' }];
      return `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const S = window.__msStore;
        window.__qrPrev = S.getState().activeId;
        window.__qrN = await window.api.queueRestore({ force: true });
        let d = null;
        for (let i = 0; i < 150 && !d; i++) {
          await sleep(100);
          d = S.getState().docs.find((x) => x.title === 'The Lighthouse Keeper');
        }
        window.__qrId = d && d.id;
      })()`;
    },
    wait: 300,
    check: [],
    expect: `window.__qrN === 1 && !!window.__qrId`,
    after: `(async () => {
      const S = window.__msStore;
      await new Promise((r) => setTimeout(r, 1500));
      if (window.__qrId) S.getState().removeDoc(window.__qrId);
      await window.api.queueClear();
      if (window.__qrPrev) S.getState().selectDoc(window.__qrPrev);
      delete window.__qrN; delete window.__qrId; delete window.__qrPrev;
      await new Promise((r) => setTimeout(r, 300));
    })()`,
  },
  // 2.6.4 剩余文字：英文界面下设置、发音、AI、素材库页面里的中文字符占比（截图：设置页）。
  // 角色卡、素材包简介、例句译文、音素对名称这些内容本身是中文（Q66），所以 AI / 素材库 / 发音页只限比例，防止回退
  {
    name: 'i18n-en-rest',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const S = window.__msStore;
      await S.getState().patchSettings({ uiLang: 'en' });
      const ratio = () => {
        const txt = (document.querySelector('.main') || document.body).innerText;
        return (txt.match(/[\u4e00-\u9fa5]/g) || []).length / Math.max(1, txt.replace(/\\s/g, '').length);
      };
      const r = {};
      for (const v of ['pron', 'ai', 'library', 'settings']) {
        S.getState().setView(v);
        await sleep(600);
        r[v] = Math.round(ratio() * 1000) / 1000;
        // 失败时方便定位：每页前几段还带中文的文字
        const w = document.createTreeWalker(document.querySelector('.main') || document.body, NodeFilter.SHOW_TEXT);
        const zh = [];
        for (let n = w.nextNode(); n && zh.length < 12; n = w.nextNode()) if (/[\u4e00-\u9fa5]/.test(n.textContent) && n.parentElement && n.parentElement.offsetParent) zh.push(n.textContent.trim().slice(0, 30));
        r[v + 'Zh'] = zh;
      }
      window.__enRest = r;
      window.__diag = JSON.stringify(r);
    })()`,
    wait: 300,
    check: ['.tab'],
    expect: `window.__enRest && window.__enRest.settings < 0.02 && window.__enRest.pron < 0.12 && window.__enRest.ai < 0.26 && window.__enRest.library < 0.2`,
    after: `(async () => {
      const S = window.__msStore;
      await S.getState().patchSettings({ uiLang: 'zh-CN' });
      S.getState().setView('study');
      delete window.__enRest;
      await new Promise((r) => setTimeout(r, 300));
    })()`,
  },
  // 3.3 浏览器插件：模拟插件打开 mshadow://import 链接（带片段）→ 弹确认框（截图）；不合法的链接被忽略；取消后不导入
  {
    name: 'protocol-import',
    go: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      ${clickText('.tab', '学习跟读')};
      window.__pTasks = window.__msStore.getState().tasks.length;
      window.__pBad = await window.api.protocolTest('mshadow://import?url=' + encodeURIComponent('http://127.0.0.1/x'));
      const ok = await window.api.protocolTest('mshadow://import?url=' + encodeURIComponent('https://www.bilibili.com/video/BV1xx411c7mD') + '&start=90&end=150');
      window.__pOk = !!ok && ok.range === '90-150';
      for (let i = 0; i < 20 && !document.querySelector('.proto-import'); i++) await sleep(100);
    })()`,
    wait: 300,
    check: ['.confirm-modal .modal-title', '.proto-host', '.proto-url', '.proto-part', '.proto-tip'],
    expect: `window.__pBad === null && window.__pOk === true && document.querySelector('.proto-host').textContent === 'www.bilibili.com' && /1:30.*2:30/.test(document.querySelector('.proto-part').textContent)`,
    after: `(async () => {
      [...document.querySelectorAll('.confirm-modal .btn')].find((b) => b.textContent.includes('取消')).click();
      await new Promise((r) => setTimeout(r, 300));
      const left = !!document.querySelector('.proto-import');
      const started = window.__msStore.getState().tasks.length !== window.__pTasks;
      delete window.__pBad; delete window.__pOk; delete window.__pTasks;
      if (left || started) throw new Error('取消后确认框还在或者开始导入了');
    })()`,
  },
];
