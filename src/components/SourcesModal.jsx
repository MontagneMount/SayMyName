/** 2.5.1 更多导入来源：网页文章 / 播客 RSS / epub 电子书（带字幕的本地视频直接用「导入文件」，自动用字幕跳过识别） */
import React, { useState } from 'react';
import { useStore } from '../store.js';
import { useT } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

const TABS = [
  { key: 'web', label: '网页文章' },
  { key: 'rss', label: '播客 RSS' },
  { key: 'epub', label: 'epub 电子书' },
];

export default function SourcesModal({ onClose }) {
  const tr = useT();
  const importVia = useStore((s) => s.importVia);
  const [tab, setTab] = useState('web');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [feed, setFeed] = useState(null);
  const [book, setBook] = useState(null); // { file, name, chapters }

  const fail = (e) =>
    setErr(String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));

  function importWeb() {
    if (!url.trim()) return;
    const u = url.trim();
    onClose();
    importVia(() => getPlatform().importWeb(u), '网页文章');
  }

  async function loadFeed() {
    setBusy(true);
    setErr('');
    try {
      setFeed(await getPlatform().rssList(url.trim()));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function pickBook() {
    setErr('');
    const file = await getPlatform().pickEpub();
    if (!file) return;
    setBusy(true);
    try {
      const chapters = await getPlatform().epubList(file);
      if (!chapters.length) throw new Error('这本书里没有读到正文章节');
      setBook({
        file,
        name: file
          .split(/[\\/]/)
          .pop()
          .replace(/\.epub$/i, ''),
        chapters,
      });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal src-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{tr('更多导入来源')}</div>
        <div className="mode-switch src-tabs">
          {TABS.map((t) => (
            <button
              key={t.key}
              className={`mode-btn src-tab ${tab === t.key ? 'on' : ''}`}
              data-key={t.key}
              onClick={() => {
                setTab(t.key);
                setErr('');
              }}
            >
              {tr(t.label)}
            </button>
          ))}
        </div>
        {tab === 'web' && (
          <div className="src-pane">
            <div className="modal-hint">
              {tr(
                '粘贴文章链接，自动提取正文（去掉导航和广告），成为文本素材。需要登录、付费或靠脚本加载的页面可能取不到。',
              )}
            </div>
            <div className="url-box">
              <input
                className="src-url"
                placeholder="https://…"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && importWeb()}
              />
              <button className="btn primary src-go" disabled={!url.trim()} onClick={importWeb}>
                {tr('导入')}
              </button>
            </div>
          </div>
        )}
        {tab === 'rss' && (
          <div className="src-pane">
            <div className="modal-hint">
              {tr('输入播客的订阅地址（RSS），列出剧集后选一集导入：下载音频后自动识别断句（耗时和普通音频一样）。')}
            </div>
            <div className="url-box">
              <input
                className="src-url"
                placeholder="https://…/podcast.xml"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadFeed()}
              />
              <button className="btn primary src-go" disabled={!url.trim() || busy} onClick={loadFeed}>
                {busy ? tr('读取中…') : tr('列出剧集')}
              </button>
            </div>
            {feed && (
              <div className="src-list">
                <div className="src-list-title">
                  {feed.title || tr('剧集')}（{feed.items.length}）
                </div>
                {feed.items.map((it) => (
                  <div className="src-item" key={it.audio}>
                    <div className="src-item-main">
                      <div className="src-item-title">{it.title}</div>
                      <div className="src-item-meta">{[it.date, it.duration].filter(Boolean).join(' · ')}</div>
                    </div>
                    <button
                      className="btn sm"
                      onClick={() => {
                        onClose();
                        importVia(() => getPlatform().rssEpisode({ audio: it.audio, title: it.title }), it.title);
                      }}
                    >
                      {tr('导入')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {tab === 'epub' && (
          <div className="src-pane">
            <div className="modal-hint">
              {tr('选一本 epub（建议用公有领域的书，比如 Project Gutenberg），按章节导入；每章是一篇文本素材。')}
            </div>
            <button className="btn primary src-pick" disabled={busy} onClick={pickBook}>
              {busy ? tr('读取中…') : tr('选择 epub 文件')}
            </button>
            {book && (
              <div className="src-list">
                <div className="src-list-title">
                  {book.name}（{book.chapters.length} 章）
                </div>
                {book.chapters.map((c) => (
                  <div className="src-item" key={c.index}>
                    <div className="src-item-main">
                      <div className="src-item-title">{c.title}</div>
                      <div className="src-item-meta">
                        {c.words} 词 · {c.preview}
                      </div>
                    </div>
                    <button
                      className="btn sm"
                      onClick={() => {
                        onClose();
                        importVia(
                          () => getPlatform().epubChapter({ file: book.file, index: c.index, book: book.name }),
                          c.title,
                        );
                      }}
                    >
                      {tr('导入')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {err && <div className="gen-msg error src-err">{err}</div>}
        <div className="modal-foot">
          <span className="modal-tip">
            {tr('带字幕的本地视频直接用「导入文件」：会优先用同名 .srt / .vtt 或内嵌英文字幕，跳过语音识别。')}
          </span>
          <button className="btn" onClick={onClose}>
            {tr('关闭')}
          </button>
        </div>
      </div>
    </div>
  );
}
