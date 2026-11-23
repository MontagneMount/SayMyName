// 3.2 网页版自检：用 Electron 当普通浏览器打开 dist-web/index.html（不加 preload，没有 window.api），
// 检查页面能渲染、走的是网页版实现、没有未捕获的错误；SHOT_DIR 有值时截图。输出一行 WEB_RESULT {json}。
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..', '..');
// 假麦克风：网页版跟读录音不弹权限框
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
const errors = [];
// 每次用全新的浏览器数据目录，IndexedDB 不带上一次的素材
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'ms-web-')));
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  // 截图时让窗口真的显示出来（不抢焦点）：隐藏窗口的 capturePage 可能拿到几秒前的旧画面
  if (process.env.SHOT_DIR) win.showInactive();
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) errors.push(String(message).slice(0, 300));
  });
  win.webContents.on('render-process-gone', (_e, d) => errors.push('render gone: ' + d.reason));
  await win.loadFile(path.join(root, 'dist-web', 'index.html'), { query: { nodemo: '1' } }); // 加 ?nodemo：不导入示范素材，下面的计数才是从 0 开始
  await new Promise((r) => setTimeout(r, 2500));
  const info = await win.webContents.executeJavaScript(`(async () => ({
    hasApi: typeof window.api !== 'undefined',
    rendered: document.querySelector('#root').children.length > 0,
    tabs: document.querySelectorAll('.tab').length,
    banner: !!document.querySelector('.web-banner'),
    text: document.body.innerText.slice(0, 200),
  }))()`);
  // 3.2 粘贴导入：走网页版界面导入一段文字 → 素材列表出现 → 刷新页面后还在（IndexedDB）
  const paste = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const btn = [...document.querySelectorAll('.btn')].find((b) => b.textContent.includes('粘贴文本'));
    if (!btn) return { ok: false, why: 'no paste button' };
    btn.click();
    for (let i = 0; i < 20 && !document.querySelector('.modal-textarea'); i++) await sleep(100);
    const ta = document.querySelector('.modal-textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'I like tea. Do you like coffee? Yes, I do.');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(100);
    [...document.querySelectorAll('.modal-foot .btn.primary')].find((b) => b.textContent.includes('导入')).click();
    for (let i = 0; i < 50 && !document.querySelector('.lib-item'); i++) await sleep(100);
    return { ok: true, items: document.querySelectorAll('.lib-item').length };
  })()`);
  await win.webContents.reload();
  await new Promise((r) => setTimeout(r, 2000));
  paste.afterReload = await win.webContents.executeJavaScript(`document.querySelectorAll('.lib-item').length`);
  info.paste = paste;
  // 3.2 网页版只留能用的按钮：没有补翻译 / 复述 / 发音标注 / 迷你窗 / 截取 / 导出；没有译文时显示方式只有「英文 / 模糊」
  info.trim = await win.webContents.executeJavaScript(`(() => ({
    hidden: ['.retell-open', '.prosody-toggle', '.mini-open', '.clip-open', '.toolbar .mini-select', '.gen-open', '.sources-open', '.url-box', '.import-range'].filter((q) => document.querySelector(q)),
    modes: [...document.querySelectorAll('.mode-btn')].map((b) => b.textContent),
    note: !!document.querySelector('.web-import-note'),
  }))()`);
  // 3.2 网页版跟读：点句子播放 → 浏览器朗读；点麦克风 → 先听（朗读）后录 → 再点停止 → 回放自己的录音（不评分）
  info.practice = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const row = document.querySelector('.sentence-row');
    if (!row) return { ok: false, why: 'no sentence row' };
    row.querySelector('button[title="播放这一句"]').click();
    await sleep(300);
    const spoke = window.__msSpeechLast ? window.__msSpeechLast.text : '';
    row.querySelector('.icon-btn.rec').click();
    for (let i = 0; i < 100 && !document.querySelector('.rec-timer, .recording, .is-recording'); i++) await sleep(100);
    await sleep(1500);
    document.querySelector('.sentence-row .icon-btn.rec').click();
    for (let i = 0; i < 50 && !window.__msLastRec; i++) await sleep(100);
    if (window.__msLastRec && window.__msLastRec.saved) await window.__msLastRec.saved;
    const sel = document.querySelector('.voice-select');
    const voiceOpts = sel ? [...sel.querySelectorAll('option')].map((o) => o.textContent) : [];
    return { ok: true, spoke, recBytes: window.__msLastRec ? window.__msLastRec.bytes : 0, voiceOpts };
  })()`);
  // 录音存在浏览器里：刷新后选中这句还能「听我的录音」
  await win.webContents.reload();
  await new Promise((r) => setTimeout(r, 2000));
  info.practice.recAfterReload = await win.webContents.executeJavaScript(`(async () => {
    const it = document.querySelector('.lib-item');
    if (it) it.click();
    for (let i = 0; i < 30 && !document.querySelector('.web-rec-play'); i++) await new Promise((r) => setTimeout(r, 100));
    return !!document.querySelector('.web-rec-play');
  })()`);
  const out = {};
  if (process.env.SHOT_DIR) {
    fs.mkdirSync(process.env.SHOT_DIR, { recursive: true });
    for (const theme of ['light', 'dark']) {
      await win.webContents.executeJavaScript(`document.documentElement.dataset.theme = '${theme}'`);
      await new Promise((r) => setTimeout(r, 300));
      const img = await win.webContents.capturePage();
      const f = path.join(process.env.SHOT_DIR, `${theme}-web-entry.png`);
      fs.writeFileSync(f, img.toPNG());
      out[theme] = f;
    }
  }
  // 3.2 网页版素材管理：右键改名 → 刷新后还在；菜单里的导出是「只含文字」版本；
  // 删除确认框写「从这个浏览器里删除」→ 确认后素材和它的录音都没了
  const ctxOpen = `(async () => {
    const it = document.querySelector('.lib-item');
    it.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 120, clientY: 260 }));
    for (let i = 0; i < 20 && !document.querySelector('.lib-menu'); i++) await new Promise((r) => setTimeout(r, 50));
  })()`;
  // 先关掉新手引导（网页版也会记住，刷新后不再弹）；周一 / 每月 1 号会自动弹周报 / 月报，也先关掉，免得挡住后面的确认框
  await win.webContents.executeJavaScript(
    `(async () => {
      const b = document.querySelector('.tour-skip');
      if (b) b.click();
      await new Promise((r) => setTimeout(r, 300));
      const rep = [...document.querySelectorAll('.modal')].find((m) => m.textContent.includes('每周一弹出上周周报'));
      const close = rep && rep.querySelector('.btn.primary');
      if (close) close.click();
      await new Promise((r) => setTimeout(r, 200));
    })()`,
  );
  await win.webContents.executeJavaScript(ctxOpen);
  info.manage = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const items = [...document.querySelectorAll('.lib-menu button')].map((b) => b.textContent);
    [...document.querySelectorAll('.lib-menu button')].find((b) => b.textContent === '改名').click();
    for (let i = 0; i < 20 && !document.querySelector('.rename-input'); i++) await sleep(50);
    const inp = document.querySelector('.rename-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, 'My tea dialogue');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(50);
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    for (let i = 0; i < 20 && document.querySelector('.rename-input'); i++) await sleep(50);
    return { items };
  })()`);
  await win.webContents.reload();
  await new Promise((r) => setTimeout(r, 2000));
  info.manage.titleAfterReload = await win.webContents.executeJavaScript(
    `document.querySelector('.lib-item .lib-title') ? document.querySelector('.lib-item .lib-title').textContent : ''`,
  );
  await win.webContents.executeJavaScript(ctxOpen);
  info.manage.confirm = await win.webContents.executeJavaScript(`(async () => {
    [...document.querySelectorAll('.lib-menu button')].find((b) => b.textContent === '删除').click();
    for (let i = 0; i < 20 && !document.querySelector('.confirm-dialog, .modal'); i++) await new Promise((r) => setTimeout(r, 50));
    const m = document.querySelector('.confirm-dialog, .modal');
    return m ? m.textContent : '';
  })()`);
  if (process.env.SHOT_DIR) {
    for (const theme of ['light', 'dark']) {
      await win.webContents.executeJavaScript(`document.documentElement.dataset.theme = '${theme}'`);
      await new Promise((r) => setTimeout(r, 300));
      // 隐藏窗口里弹框的淡入动画可能停在第一帧，截图前关掉动画
      await win.webContents.executeJavaScript(
        `(() => { if (!document.getElementById('no-anim')) { const st = document.createElement('style'); st.id = 'no-anim'; st.textContent = '*{animation:none!important;transition:none!important}'; document.head.appendChild(st); } })()`,
      );
      await new Promise((r) => setTimeout(r, 300));
      const f = path.join(process.env.SHOT_DIR, `${theme}-web-manage.png`);
      fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG());
      out[theme + 'Manage'] = f;
    }
  }
  Object.assign(
    info.manage,
    await win.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const btn = [...document.querySelectorAll('.confirm-dialog button, .modal button')].find((b) => b.textContent.trim() === '删除');
      btn.click();
      for (let i = 0; i < 30 && document.querySelector('.lib-item'); i++) await sleep(100);
      await sleep(300);
      const recs = await new Promise((resolve) => {
        const r = indexedDB.open('m-shadow');
        r.onsuccess = () => {
          const q = r.result.transaction('recs', 'readonly').objectStore('recs').count();
          q.onsuccess = () => resolve(q.result);
          q.onerror = () => resolve(-1);
        };
        r.onerror = () => resolve(-1);
      });
      return { itemsAfterDelete: document.querySelectorAll('.lib-item').length, recsAfterDelete: recs };
    })()`),
  );
  // 3.2 文件导入：点「导入文件」→ 浏览器选文件框（测试里拦下 click，塞一个 SRT 进去）→ 字幕拼成整句、带时间轴
  info.fileImport = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const srt = '1\\n00:00:01,000 --> 00:00:02,500\\nI like tea,\\n\\n2\\n00:00:02,600 --> 00:00:04,000\\nbut I love coffee.\\n\\n3\\n00:00:04,500 --> 00:00:06,000\\nDo you?\\n';
    const orig = HTMLInputElement.prototype.click;
    let accept = '';
    HTMLInputElement.prototype.click = function () {
      if (this.type !== 'file') return orig.call(this);
      accept = this.accept;
      const dt = new DataTransfer();
      dt.items.add(new File([srt], 'movie.srt', { type: 'text/plain' }));
      this.files = dt.files;
      this.dispatchEvent(new Event('change'));
    };
    [...document.querySelectorAll('.btn')].find((b) => b.textContent.includes('导入文件')).click();
    for (let i = 0; i < 50 && document.querySelectorAll('.sentence-row').length !== 2; i++) await sleep(100);
    HTMLInputElement.prototype.click = orig;
    await sleep(300);
    const rows = [...document.querySelectorAll('.sentence-row')];
    return {
      accept,
      items: document.querySelectorAll('.lib-item').length,
      title: document.querySelector('.lib-item .lib-title') ? document.querySelector('.lib-item .lib-title').textContent : '',
      rows: rows.map((r) => r.querySelector('.row-en') ? r.querySelector('.row-en').textContent : ''),
      times: rows.map((r) => r.querySelector('.row-sub span') ? r.querySelector('.row-sub span').textContent : ''),
    };
  })()`);
  if (process.env.SHOT_DIR) {
    for (const theme of ['light', 'dark']) {
      await win.webContents.executeJavaScript(`document.documentElement.dataset.theme = '${theme}'`);
      await new Promise((r) => setTimeout(r, 300));
      const f = path.join(process.env.SHOT_DIR, `${theme}-web-file-import.png`);
      fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG());
      out[theme + 'File'] = f;
    }
  }
  // 3.2 网页版日语：粘贴框选「日语」→ 按「。」断句（引号里的问号不断）→ 朗读用 ja、显示方式「原文 / 模糊」
  info.ja = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    [...document.querySelectorAll('.btn')].find((b) => b.textContent.includes('粘贴文本')).click();
    for (let i = 0; i < 20 && !document.querySelector('.paste-lang'); i++) await sleep(100);
    const ls = document.querySelector('.paste-lang');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(ls, 'ja');
    ls.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(200);
    const ta = document.querySelector('.modal-textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, '「明日は晴れるかな？」と友達が言いました。毎日少しずつ練習するのが大切です。');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(100);
    const title = document.querySelector('.modal-title').textContent;
    [...document.querySelectorAll('.modal-foot .btn.primary')].find((b) => b.textContent.includes('导入')).click();
    for (let i = 0; i < 50 && !(document.querySelector('.sentence-row .row-en') && document.querySelector('.sentence-row .row-en').textContent.startsWith('「明日')); i++) await sleep(100);
    const rows = [...document.querySelectorAll('.sentence-row .row-en')].map((r) => r.textContent);
    document.querySelector('.sentence-row button[title="播放这一句"]').click();
    await sleep(300);
    return { title, rows, modes: [...document.querySelectorAll('.mode-btn')].map((b) => b.textContent), spokeLang: window.__msSpeechLast ? window.__msSpeechLast.lang : '', furi: !!document.querySelector('.furi-toggle') };
  })()`);
  if (process.env.SHOT_DIR) {
    for (const theme of ['light', 'dark']) {
      await win.webContents.executeJavaScript(`document.documentElement.dataset.theme = '${theme}'`);
      await new Promise((r) => setTimeout(r, 300));
      win.webContents.invalidate();
      await new Promise((r) => setTimeout(r, 500));
      const f = path.join(process.env.SHOT_DIR, `${theme}-web-ja.png`);
      fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG());
      out[theme + 'Ja'] = f;
    }
  }
  // 3.2 设置里的「浏览器存储」：塞一条没有素材的旧录音 → 显示条数 → 点「清理无主录音」→ 少一条
  info.storage = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    await new Promise((resolve) => {
      const r = indexedDB.open('m-shadow');
      r.onsuccess = () => {
        const tx = r.result.transaction('recs', 'readwrite');
        tx.objectStore('recs').put({ id: 'gone:s1', docId: 'gone', segId: 's1', mime: 'audio/webm', bytes: new Uint8Array(2048), at: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      };
      r.onerror = () => resolve();
    });
    document.querySelector('.top-right .iconb[title="设置"]').click();
    for (let i = 0; i < 30 && !document.querySelector('.web-storage-line'); i++) await sleep(100);
    for (let i = 0; i < 30 && /读取中/.test(document.querySelector('.web-storage-line').textContent); i++) await sleep(100);
    const before = document.querySelector('.web-storage-line').textContent;
    document.querySelector('.web-storage-card').scrollIntoView({ block: 'center' });
    const h3 = [...document.querySelectorAll('.setting-card h3')].map((h) => h.textContent);
    const labels = [...document.querySelectorAll('.setting-card .field-label, .setting-card label')].map((x) => x.textContent);
    return { before, h3, hotkeys: !!document.querySelector('.hotkey-input, .global-keys'), labels: labels.filter((x) => /桌面提醒|视频画面|数据目录|每句保留/.test(x)) };
  })()`);
  if (process.env.SHOT_DIR) {
    for (const theme of ['light', 'dark']) {
      await win.webContents.executeJavaScript(`document.documentElement.dataset.theme = '${theme}'`);
      await new Promise((r) => setTimeout(r, 400));
      const f = path.join(process.env.SHOT_DIR, `${theme}-web-storage.png`);
      fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG());
      out[theme + 'Storage'] = f;
    }
  }
  info.storage.after = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const before = document.querySelector('.web-storage-line').textContent;
    document.querySelector('.web-cleanup').click();
    for (let i = 0; i < 30 && document.querySelector('.web-storage-line').textContent === before; i++) await sleep(100);
    return document.querySelector('.web-storage-line').textContent;
  })()`);
  // 3.2 素材包（Q84）：设置里「导出全部素材」→ 浏览器下载 .mspack（测试里拦下 a.click）→ 再从「导入文件」选这个包 → 多出同样几篇
  info.pack = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const origA = HTMLAnchorElement.prototype.click;
    let dl = null;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) { dl = this.download; return; }
      return origA.call(this);
    };
    window.__lastDownload = null;
    if (!document.querySelector('.web-export-all')) return { err: 'no export button', h3: [...document.querySelectorAll('h3')].map((h) => h.textContent) };
    document.querySelector('.web-export-all').click();
    for (let i = 0; i < 30 && !window.__lastDownload; i++) await sleep(100);
    HTMLAnchorElement.prototype.click = origA;
    const got = window.__lastDownload;
    const toast = document.querySelector('.toast') ? document.querySelector('.toast').textContent : '';
    document.querySelector('.top-right .iconb[title="设置"]').click();
    for (let i = 0; i < 30 && !document.querySelector('.lib-item'); i++) await sleep(100);
    const before = document.querySelectorAll('.lib-item').length;
    const orig = HTMLInputElement.prototype.click;
    let accept = '';
    HTMLInputElement.prototype.click = function () {
      if (this.type !== 'file') return orig.call(this);
      accept = this.accept;
      const dt = new DataTransfer();
      dt.items.add(new File([got.bytes], got.name, { type: 'application/zip' }));
      this.files = dt.files;
      this.dispatchEvent(new Event('change'));
    };
    [...document.querySelectorAll('.btn')].find((b) => b.textContent.includes('导入文件')).click();
    // 3.2 网页版素材包先弹逐篇选择框（Q85）
    for (let i = 0; i < 50 && !document.querySelector('.web-pack-modal'); i++) await sleep(100);
    HTMLInputElement.prototype.click = orig;
    await sleep(300);
    const m = document.querySelector('.web-pack-modal');
    return {
      dl, name: got && got.name, size: got ? got.size : 0, toast, accept, before,
      pickTitle: m ? m.querySelector('.modal-title').textContent : '',
      pickSource: m ? m.querySelector('.web-pack-source').textContent : '',
      pickItems: m ? [...m.querySelectorAll('.web-pack-title')].map((x) => x.textContent) : [],
      pickChecked: m ? m.querySelectorAll('.web-pack-item input:checked').length : 0,
      pickGo: m ? m.querySelector('.web-pack-go').textContent : '',
      itemsWhilePicking: document.querySelectorAll('.lib-item').length,
    };
  })()`);
  if (process.env.SHOT_DIR) {
    for (const theme of ['light', 'dark']) {
      await win.webContents.executeJavaScript(`document.documentElement.dataset.theme = '${theme}'`);
      await new Promise((r) => setTimeout(r, 300));
      win.webContents.invalidate();
      await new Promise((r) => setTimeout(r, 400));
      const f = path.join(process.env.SHOT_DIR, `${theme}-web-pack-pick.png`);
      fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG());
      out[theme + 'PackPick'] = f;
    }
  }
  Object.assign(
    info.pack,
    await win.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const before = document.querySelectorAll('.lib-item').length;
      const boxes = [...document.querySelectorAll('.web-pack-item input')];
      boxes[boxes.length - 1].click(); // 只导第一篇
      await sleep(200);
      const go = document.querySelector('.web-pack-go');
      const goText = go.textContent;
      go.click();
      for (let i = 0; i < 50 && document.querySelectorAll('.lib-item').length === before; i++) await sleep(100);
      await sleep(500);
      return {
        goText,
        after: document.querySelectorAll('.lib-item').length,
        modalGone: !document.querySelector('.web-pack-modal'),
        titles: [...document.querySelectorAll('.lib-item .lib-title')].map((x) => x.textContent),
        toast2: document.querySelector('.toast') ? document.querySelector('.toast').textContent : '',
        docPack: document.querySelector('.doc-pack') ? document.querySelector('.doc-pack').textContent : '',
        tip: document.querySelector('.lib-item.active') ? document.querySelector('.lib-item.active').title : '',
      };
    })()`),
  );
  await win.webContents.executeJavaScript(ctxOpen);
  info.pack.menu = await win.webContents.executeJavaScript(
    `[...document.querySelectorAll('.lib-menu button')].map((b) => b.textContent)`,
  );
  if (process.env.SHOT_DIR) {
    for (const theme of ['light', 'dark']) {
      await win.webContents.executeJavaScript(`document.documentElement.dataset.theme = '${theme}'`);
      await new Promise((r) => setTimeout(r, 300));
      win.webContents.invalidate();
      await new Promise((r) => setTimeout(r, 400));
      const f = path.join(process.env.SHOT_DIR, `${theme}-web-pack.png`);
      fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG());
      out[theme + 'Pack'] = f;
    }
  }
  // Q5 / Q60 网页版示范素材：另开一个全新的浏览器分区（不带 ?nodemo），第一次打开就有 3 篇示范，刷新后不重复
  const dwin = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, partition: 'ms-web-demo-' + Date.now() },
  });
  if (process.env.SHOT_DIR) dwin.showInactive();
  await dwin.loadFile(path.join(root, 'dist-web', 'index.html'));
  await new Promise((r) => setTimeout(r, 2500));
  const demoQ = `(() => ({
    titles: [...document.querySelectorAll('.lib-item .lib-title')].map((x) => x.textContent),
    rows: document.querySelectorAll('.sentence-row').length,
  }))()`;
  info.demo = await dwin.webContents.executeJavaScript(demoQ);
  await dwin.webContents.reload();
  await new Promise((r) => setTimeout(r, 2000));
  info.demo.afterReload = (await dwin.webContents.executeJavaScript(demoQ)).titles.length;
  if (process.env.SHOT_DIR) {
    for (const theme of ['light', 'dark']) {
      await dwin.webContents.executeJavaScript(`document.documentElement.dataset.theme = '${theme}'`);
      await new Promise((r) => setTimeout(r, 300));
      dwin.webContents.invalidate();
      await new Promise((r) => setTimeout(r, 400));
      const f = path.join(process.env.SHOT_DIR, `${theme}-web-demo.png`);
      fs.writeFileSync(f, (await dwin.webContents.capturePage()).toPNG());
      out[theme + 'Demo'] = f;
    }
  }
  dwin.destroy();
  console.log('WEB_RESULT ' + JSON.stringify({ ...info, errors, shots: out }));
  app.exit(0);
});
