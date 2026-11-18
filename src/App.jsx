import React, { useEffect, useRef, useState } from 'react';
import { useStore } from './store.js';
import { useT } from './i18n/index.js';
import logoUrl from './assets/logo.png';
import BRAND from './brand.js';
import Sidebar from './components/Sidebar.jsx';
import StudyView from './components/StudyView.jsx';
import SpellingView from './components/SpellingView.jsx';
import VocabView from './components/VocabView.jsx';
import SettingsView from './components/SettingsView.jsx';
import AboutModal from './components/AboutModal.jsx';
import Tour from './components/Tour.jsx';
import ReportModal from './components/stats/ReportModal.jsx';
import { dueReport } from './lib/report.js';
import StatsView from './components/StatsView.jsx';
import LibraryView from './components/LibraryView.jsx';
import AiView from './components/AiView.jsx';
import PronunciationView from './components/PronunciationView.jsx';
import GoalRing from './components/GoalRing.jsx';
import ProtocolImport from './components/ProtocolImport.jsx';
import { BadgeWatcher } from './components/stats/BadgeWall.jsx';
import { startHeartbeat } from './lib/heartbeat.js';
import { applyReading, labelIconButtons } from './lib/a11y.js';
import PackPicker from './components/PackPicker.jsx';
import { IconBook, IconEdit, IconHelp, IconCards, IconSun, IconMoon, IconCog, IconChart, IconLibrary, IconSpark, IconMic } from './components/Icons.jsx';
import { getPlatform, platformName } from './platform/index.js';

const TABS = [
  { key: 'study', label: '学习跟读', Icon: IconBook },
  { key: 'spelling', label: '听写拼写', Icon: IconEdit },
  { key: 'vocab', label: '生词背诵', Icon: IconCards },
  { key: 'stats', label: '学习统计', Icon: IconChart },
  { key: 'library', label: '素材库', Icon: IconLibrary },
  { key: 'ai', label: 'AI 练习', Icon: IconSpark },
  { key: 'pron', label: '发音练习', Icon: IconMic },
];
/** 不显示左侧素材栏、正文占满的页面 */
const WIDE = new Set(['settings', 'stats', 'library', 'ai', 'pron']);

export default function App() {
  const t = useT();
  const ready = useStore((s) => s.ready);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const init = useStore((s) => s.init);
  const busy = useStore((s) => s.busy);
  const progress = useStore((s) => s.progress);
  const toast = useStore((s) => s.toast);
  const packPick = useStore((s) => s.packPick);
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const [aboutOpen, setAboutOpen] = useState(false);
  const tourOn = useStore((s) => s.tourOn);
  const onboardingDone = useStore((s) => !!(s.settings && s.settings.onboardingDone));
  // 2.6.5 第一次打开自动开始新手引导（自动化测试里不自动弹，由测试自己打开）
  useEffect(() => {
    if (ready && !onboardingDone && !(getPlatform() && getPlatform().smoke)) {
      const t = setTimeout(() => useStore.getState().startTour(), 800);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [ready, onboardingDone]);
  const finishTour = () => useStore.getState().finishTour();
  // Q8：今天的 AI 用量超过设置的提醒阈值（只提醒一次，不拦截请求）
  useEffect(() => {
    const p = getPlatform();
    if (!p || !p.onProgress) return undefined;
    return p.onProgress((d) => {
      if (!d || d.type !== 'llm-usage-alert') return;
      useStore.getState().notify(t('今天的 AI 用量已经约 {a} tokens，超过了你设的提醒值 {b}（只提醒，不会停用 AI）', { a: d.tokens, b: d.limit }), 'info');
    });
  }, []);

  // 2.4.5 每周一 / 每月 1 号自动弹出上一周期的报告（同一周期只弹一次；没有学习记录就不弹；引导进行中先不弹）
  const autoReport = useStore((s) => s.reportPopup);
  const setAutoReport = (v) => useStore.setState({ reportPopup: v });
  useEffect(() => {
    if (!ready || tourOn || (getPlatform() && getPlatform().smoke)) return;
    const st = useStore.getState().settings || {};
    const due = dueReport(new Date(), st.reportLastShown || '', st.reportAuto !== false);
    if (due) setAutoReport(due);
  }, [ready, tourOn]);
  const closeReport = () => {
    if (autoReport) useStore.getState().patchSettings({ reportLastShown: autoReport.id }).catch(() => {});
    setAutoReport(null);
  };
  const reading = useStore((s) => {
    const st = s.settings || {};
    return `${st.readingSize || 3}|${st.readingLeading || 'normal'}|${st.readingFont || 'sans'}|${st.uiZoom || 100}`;
  });

  // 2.6.3 阅读区字号 / 行距 / 字体走 CSS 变量；界面缩放走 webContents.setZoomFactor
  useEffect(() => {
    const [size, leading, font, zoom] = reading.split('|');
    applyReading(document.documentElement, { readingSize: +size, readingLeading: leading, readingFont: font });
    if (getPlatform() && getPlatform().setZoom) getPlatform().setZoom(+zoom).catch(() => {});
  }, [reading]);

  // 2.6.3 纯图标按钮：有 title 没文字的，自动补 aria-label，读屏能读出用途
  useEffect(() => labelIconButtons(document.body), []);
  const lastView = useRef('study');

  useEffect(() => {
    if (getPlatform() && getPlatform().platform === 'win32') {
      document.body.classList.add('win-overlay');
      getPlatform().setTitleBar({
        color: theme === 'dark' ? '#141a20' : '#ffffff',
        symbolColor: theme === 'dark' ? '#c9d1d9' : '#5b6472',
      }).catch(() => {});
    } init(); }, [init]);

  // 2.4.1：有操作或正在播放时每 30 秒心跳一次，主进程据此累计学习时长
  useEffect(() => startHeartbeat(), []);

  // 1.1.6：双击素材包打开、把文件拖进窗口都直接导入
  const importPaths = useStore((s) => s.importPaths);
  useEffect(() => {
    if (!ready || !getPlatform()) return undefined;
    if (getPlatform().packPending) getPlatform().packPending().then((f) => f && f.length && importPaths(f)).catch(() => {});
    const off = getPlatform().onOpenFiles ? getPlatform().onOpenFiles((f) => importPaths(f)) : () => {};
    const over = (e) => {
      if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault();
    };
    const drop = (e) => {
      const files = e.dataTransfer ? [...e.dataTransfer.files] : [];
      if (!files.length || e.defaultPrevented) return;
      e.preventDefault();
      const paths = files.map((f) => getPlatform().pathForFile(f)).filter(Boolean);
      if (paths.length) importPaths(paths);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      off();
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [ready, importPaths]);

  useEffect(() => {
    if (getPlatform() && getPlatform().platform === 'win32') {
      getPlatform().setTitleBar({
        color: theme === 'dark' ? '#141a20' : '#ffffff',
        symbolColor: theme === 'dark' ? '#c9d1d9' : '#5b6472',
      }).catch(() => {});
    }
  }, [theme]);

  if (!ready) {
    return (
      <div className="splash">
        <div className="splash-logo">{BRAND.mark}</div>
        <div className="splash-text">{BRAND.name}</div>
        <div className="splash-sub">{t('正在加载你的素材库…')}</div>
      </div>
    );
  }

  const dark = theme === 'dark';

  return (
    <div className="app">
      {platformName() === 'web' && (
        <div className="web-banner" role="status">
          {t('网页版预览：素材和设置只存在这个浏览器里；导入音视频、配音、识别和 AI 功能请用桌面版。')}
        </div>
      )}
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><img src={logoUrl} alt={BRAND.mark} /></div>
          <div>
            <div className="brand-name">{BRAND.name}</div>
            <div className="brand-sub">{BRAND.tagline}</div>
          </div>
        </div>

        <nav className="tabs">
          {TABS.map(({ key, label, Icon }) => (
            <button
              key={key}
              className={`tab ${view === key ? 'active' : ''}`}
              data-tour={`tab-${key}`}
              onClick={() => setView(key)}
            >
              <Icon size={15} />
              <span>{t(label)}</span>
            </button>
          ))}
        </nav>

        <div className="top-right">
          {busy && <span className="busy-dot" />}
          <GoalRing />
          <BadgeWatcher />
          <button
            className="iconb"
            title={dark ? t('切换到白天模式') : t('切换到夜晚模式')}
            onClick={() => setTheme(dark ? 'light' : 'dark')}
          >
            {dark ? <IconSun size={16} /> : <IconMoon size={16} />}
          </button>
          <button
            className={`iconb ${view === 'settings' ? 'on' : ''}`}
            title={t('设置')}
            onClick={() => {
              if (view === 'settings') setView(lastView.current || 'study');
              else { lastView.current = view; setView('settings'); }
            }}
          >
            <IconCog size={17} />
          </button>
          <button className="iconb" title={t('帮助 / 关于')} onClick={() => setAboutOpen(true)}>
            <IconHelp size={16} />
          </button>
        </div>

        {getPlatform() && getPlatform().platform === 'win32' && (
          <div className="win-controls">
            <button className="win-btn" title={t('最小化')} onClick={() => getPlatform().winMin()}>
              <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 6h8" stroke="currentColor" strokeWidth="1.3" /></svg>
            </button>
            <button className="win-btn" title={t('最大化 / 还原')} onClick={() => getPlatform().winToggleMax()}>
              <svg width="12" height="12" viewBox="0 0 12 12"><rect x="2.2" y="2.2" width="7.6" height="7.6" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
            </button>
            <button className="win-btn close" title={t('关闭')} onClick={() => getPlatform().winClose()}>
              <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2.4 2.4l7.2 7.2M9.6 2.4L2.4 9.6" stroke="currentColor" strokeWidth="1.3" /></svg>
            </button>
          </div>
        )}
      </header>

      {progress && (
        <div className="load-line" aria-hidden="true">
          <div className="load-line-bar" style={{ width: `${Math.max(4, Math.min(100, progress.percent || 0))}%` }} />
        </div>
      )}

      <div className="shell">
        {!WIDE.has(view) && <Sidebar />}
        <main className={`main ${WIDE.has(view) ? 'main-wide' : ''}`}>
          {/* 三个主页面一直挂载，切页不丢进度；只是显示/隐藏 */}
          <section className={`view ${view === 'study' ? 'view-active' : 'view-hidden'}`}><StudyView /></section>
          <section className={`view ${view === 'spelling' ? 'view-active' : 'view-hidden'}`}><SpellingView /></section>
          <section className={`view ${view === 'vocab' ? 'view-active' : 'view-hidden'}`}><VocabView /></section>
          {view === 'stats' && <StatsView />}
          {view === 'library' && <LibraryView />}
          {view === 'ai' && <AiView />}
          {view === 'pron' && <PronunciationView />}
          {view === 'settings' && <SettingsView />}
          {tourOn && <Tour onDone={finishTour} />}
          {ready && <ProtocolImport />}
          {packPick && <PackPicker key={packPick.seq || 0} />}
          {autoReport && <ReportModal kind={autoReport.kind} onClose={closeReport} />}
        </main>
      </div>

      {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}
      {aboutOpen && <AboutModal onClose={() => setAboutOpen(false)} />}
    </div>
  );
}
