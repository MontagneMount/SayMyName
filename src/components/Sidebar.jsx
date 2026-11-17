import React, { useEffect, useRef, useState } from 'react';
import GenerateModal from './GenerateModal.jsx';
import SourcesModal from './SourcesModal.jsx';
import { useStore } from '../store.js';
import { useT } from '../i18n/index.js';
import { IconPlus, IconLink, IconText, IconSearch } from './Icons.jsx';
import { fmtTime } from '../lib/utils.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import QueuePanel from './QueuePanel.jsx';
import { getPlatform, platformName } from '../platform/index.js';
import { LEARN_LANGS } from '../lib/learnLang.js';

const TYPE_LABEL = { text: 'TXT', pdf: 'PDF', docx: 'DOC', audio: 'MP3', video: 'MP4', url: 'URL', subtitle: 'SRT', web: 'WEB', rss: 'POD', epub: 'EPUB' };

export default function Sidebar() {
  const t = useT();
  const docs = useStore((s) => s.docs);
  const activeId = useStore((s) => s.activeId);
  const selectDoc = useStore((s) => s.selectDoc);
  const removeDoc = useStore((s) => s.removeDoc);
  const pickAndImport = useStore((s) => s.pickAndImport);
  const reorderDocs = useStore((s) => s.reorderDocs);
  const importUrl = useStore((s) => s.importUrl);
  const importRange = useStore((s) => s.importRange);
  const importText = useStore((s) => s.importText);
  const renameDoc = useStore((s) => s.renameDoc);
  const togglePinDoc = useStore((s) => s.togglePinDoc);
  const notify = useStore((s) => s.notify);
  // 3.2 网页版：素材包导入的素材，鼠标悬停显示包名、来源、许可证（桌面版维持原来的提示）
  const libItemTip = (d) => {
    const base = t('右键可改名 / 置顶 / 删除');
    if (platformName() !== 'web' || !d.pack || !d.pack.title) return base;
    const lic = { 'CC0-1.0': 'CC0 公有领域', original: '原创' };
    const parts = [
      t('来自「{a}」', { a: d.pack.title }),
      t('来源：{a}', { a: lic[d.pack.source] || d.pack.source || t('未注明') }),
      t('许可证：{a}', { a: lic[d.pack.license] || d.pack.license || t('未注明') }),
    ];
    if (d.pack.author) parts.push(d.pack.author);
    return parts.join(' · ') + '\n' + base;
  };
  /** 1.1.6：导出素材（.mspack 素材包，带每句配音；withMedia 时连原声一起放进去）。Q84：动作统一叫「导出素材」，完整学习备份是设置里的「备份」 */
  const exportPack = async (id, withMedia) => {
    try {
      const r = await getPlatform().packExport({ docIds: [id], withAudio: true, withMedia });
      if (r && r.web) notify(t('已下载素材包 {a}（{b} 篇，只含文字和时间轴）', { a: r.file, b: r.docs }));
      else if (r) notify(`已导出素材包（${(r.bytes / 1048576).toFixed(1)} MB，含 ${r.audio} 句配音）：${r.file}`);
    } catch (e) {
      notify(e.message || '导出失败', 'error');
    }
  };
  const settings = useStore((s) => s.settings);
  const busy = useStore((s) => s.busy);
  const tasks = useStore((s) => s.tasks);
  const [url, setUrl] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteLang, setPasteLang] = useState('');
  const pasteLangNow = pasteLang || (settings && settings.learnLang) || 'en'; // 3.6 本次粘贴的学习语言
  const [pasting, setPasting] = useState(false);
  const pasteRef = useRef(null);
  const [query, setQuery] = useState('');
  const [ctx, setCtx] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);
  const [renameId, setRenameId] = useState(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDel, setConfirmDel] = useState(null);
  const [genOpen, setGenOpen] = useState(false);
  const [srcOpen, setSrcOpen] = useState(false);

  useEffect(() => {
    if (!pasteOpen) return;
    setPasteText('');
    setPasteTitle('');
    setPasting(false);
    // 刚删完素材时渲染可能还没稳定，多试几次聚焦，避免“点开却打不了字”
    const timers = [0, 80, 260, 600].map((ms) => setTimeout(() => {
      try { pasteRef.current && pasteRef.current.focus(); } catch (_) {}
    }, ms));
    return () => timers.forEach(clearTimeout);
  }, [pasteOpen]);

  async function confirmPaste() {
    if (!pasteText.trim() || pasting) return;
    setPasting(true);
    const ok = await importText(pasteText, pasteTitle.trim(), pasteLangNow);
    setPasting(false);
    if (ok) setPasteOpen(false);
  }

  const pinned = (settings && settings.pinnedDocs) || [];
  const q = query.trim().toLowerCase();
  const shownDocs = docs
    .filter((d) => !q || String(d.title || '').toLowerCase().includes(q))
    .sort((a, b) => {
      const ra = pinned.indexOf(a.id), rb = pinned.indexOf(b.id);
      if (ra >= 0 && rb >= 0) return ra - rb;
      if (ra >= 0) return -1;
      if (rb >= 0) return 1;
      return docs.findIndex((d) => d.id === a.id) - docs.findIndex((d) => d.id === b.id);
    });
  const shownTasks = tasks.filter((t) => !q || String(t.title || '').toLowerCase().includes(q));

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <div className="import-row" data-tour="import">
          <button className="btn primary" disabled={busy} onClick={pickAndImport}>
            <IconPlus size={14} /> {t('导入文件')}
          </button>
          <button className="btn" onClick={() => setPasteOpen(true)} title={t('直接粘贴一段英文')}>
            <IconText size={14} /> {t('粘贴文本')}
          </button>
        </div>
        {platformName() === 'web' ? (
          <div className="web-import-note">{t('网页版可导入 TXT / SRT / VTT / LRC 文件、素材包（.mspack，只取文字）或粘贴文字；音视频、链接、AI 生成请用桌面版')}</div>
        ) : (
        <>
        <div className="import-row more-row">
          <button className="btn gen-open" onClick={() => setGenOpen(true)} title={t('按主题、等级和长度让 AI 写一篇原创短文（1.1.5）')}>
            {t('AI 生成素材')}
          </button>
          <button className="btn sources-open" onClick={() => setSrcOpen(true)} title={t('网页文章、播客 RSS、epub 电子书（2.5.1）')}>
            {t('更多来源')}
          </button>
        </div>
        <div className="url-box">
          <input
            placeholder={t('粘贴视频链接（B站/YouTube）')}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && url.trim()) { importUrl(url.trim()); setUrl(''); }
            }}
          />
          <button
            className="btn"
            disabled={busy || !url.trim()}
            title={t('从链接导入')}
            onClick={() => { importUrl(url.trim()); setUrl(''); }}
          >
            <IconLink size={14} />
          </button>
        </div>
        <input
          className="import-range"
          placeholder={t('只要一段（可选，音视频/链接）：05:30-08:00')}
          title={t('填了之后，下一次导入的音视频或链接只处理这一段，用完自动清空')}
          value={importRange}
          onChange={(e) => useStore.setState({ importRange: e.target.value })}
        />
        </>
        )}
      </div>

      <div className="lib-search">
        <IconSearch size={13} />
        <input
          value={query}
          placeholder={t('搜索文章名…')}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query ? <button className="lib-search-clear" onClick={() => setQuery('')} title={t('清空')}>×</button> : null}
      </div>

      <QueuePanel />

      <div className="lib-list">
        {shownTasks.map((tk) => (
          <div key={tk.id} className="lib-item importing" title={t('正在后台导入，可以先去做别的')}>
            <div className="lib-icon">{tk.kind === 'text' ? 'TXT' : tk.kind === 'file' ? 'FILE' : (tk.url && /bilibili|b23/i.test(tk.url) ? t('B站') : 'URL')}</div>
            <div className="lib-main">
              <div className="lib-title">{tk.title}</div>
              <div className="lib-meta">{tk.phase || '导入中…'} · {Math.round(tk.percent || 0)}%</div>
              <div className="lib-progress"><i style={{ width: `${Math.max(3, Math.min(100, tk.percent || 0))}%` }} /></div>
            </div>
          </div>
        ))}
        {shownDocs.length === 0 && shownTasks.length === 0 && (
          <div style={{ padding: '24px 10px', fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.7 }}>
            {docs.length ? t('没有匹配的文章。') : t('还没有素材。点「导入文件」选 TXT / PDF / Word / MP3 / MP4，或点「粘贴文本」直接把文章贴进来。')}
          </div>
        )}
        {shownDocs.map((d) => {
          const isPinned = pinned.includes(d.id);
          return (
            <div
              key={d.id}
              className={`lib-item ${d.id === activeId ? 'active' : ''} ${dragId === d.id ? 'dragging' : ''} ${overId === d.id && dragId !== d.id ? 'drop-target' : ''}`}
              draggable={!isPinned}
              title={libItemTip(d)}
              onContextMenu={(e) => {
                e.preventDefault();
                setCtx({ id: d.id, x: Math.min(e.clientX, window.innerWidth - 150), y: Math.min(e.clientY, window.innerHeight - 130) });
              }}
              onDragStart={(e) => {
                if (isPinned) return;
                setDragId(d.id);
                e.dataTransfer.effectAllowed = 'move';
                try { e.dataTransfer.setData('text/plain', d.id); } catch (_) {}
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (overId !== d.id) setOverId(d.id);
              }}
              onDragLeave={() => { if (overId === d.id) setOverId(null); }}
              onDrop={(e) => {
                e.preventDefault();
                const fromId = dragId || e.dataTransfer.getData('text/plain');
                const from = docs.findIndex((x) => x.id === fromId);
                const to = docs.findIndex((x) => x.id === d.id);
                if (from >= 0 && to >= 0 && from !== to) reorderDocs(from, to);
                setDragId(null); setOverId(null);
              }}
              onDragEnd={() => { setDragId(null); setOverId(null); }}
              onClick={() => selectDoc(d.id)}
            >
              <div className="lib-icon">{TYPE_LABEL[d.sourceType] || 'FILE'}</div>
              <div className="lib-main">
                <div className="lib-title">
                  {isPinned ? <span className="lib-pin">{t('置顶')}</span> : null}{d.title}
                </div>
                <div className="lib-meta">
                  {d.segments ? t('{n} 句', { n: d.segments.length }) : ''}
                  {d.duration ? ` · ${fmtTime(d.duration)}` : ''}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {ctx && (() => {
        const d = docs.find((x) => x.id === ctx.id);
        if (!d) return null;
        const isPinned = pinned.includes(d.id);
        return (
          <>
            <div className="menu-mask" onClick={() => setCtx(null)} />
            <div className="lib-menu" style={{ left: ctx.x, top: ctx.y }}>
              <button onClick={() => { setRenameId(d.id); setRenameText(d.title); setCtx(null); }}>{t('改名')}</button>
              <button onClick={() => { togglePinDoc(d.id); setCtx(null); }}>{isPinned ? t('取消置顶') : t('置顶')}</button>
              <button className="ctx-export" onClick={() => { setCtx(null); exportPack(d.id, false); }}>{platformName() === 'web' ? t('导出素材（只含文字）') : t('导出素材')}</button>
              {d.playbackPath && platformName() !== 'web' ? (
                <button onClick={() => { setCtx(null); exportPack(d.id, true); }}>{t('导出素材（含原声）')}</button>
              ) : null}
              <button className="danger" onClick={() => { setCtx(null); setConfirmDel({ id: d.id, title: d.title }); }}>{t('删除')}</button>
            </div>
          </>
        );
      })()}

      {confirmDel && (
        <ConfirmDialog
          title={t('删除素材')}
          message={platformName() === 'web'
            ? t('确定删除「{a}」吗？这篇素材和它的跟读录音会从这个浏览器里删除，无法恢复。', { a: confirmDel.title })
            : `确定删除「${confirmDel.title}」吗？这篇素材的音频和跟读录音也会一起从磁盘删除，无法恢复。`}
          confirmText={t('删除')}
          danger
          onCancel={() => setConfirmDel(null)}
          onConfirm={() => { const id = confirmDel.id; setConfirmDel(null); removeDoc(id); }}
        />
      )}

      {renameId && (
        <div className="modal-mask" onClick={() => setRenameId(null)}>
          <div className="modal rename-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">{t('修改文章名')}</div>
            <input
              className="rename-input"
              autoFocus
              value={renameText}
              onChange={(e) => setRenameText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && renameText.trim()) { renameDoc(renameId, renameText).then(() => setRenameId(null)); }
              }}
            />
            <div className="modal-foot">
              <button className="btn" onClick={() => setRenameId(null)}>{t('取消')}</button>
              <button
                className="btn primary"
                disabled={!renameText.trim()}
                onClick={() => renameDoc(renameId, renameText).then(() => setRenameId(null))}
              >{t('保存')}</button>
            </div>
          </div>
        </div>
      )}

      {genOpen && <GenerateModal onClose={() => setGenOpen(false)} />}
      {srcOpen && <SourcesModal onClose={() => setSrcOpen(false)} />}
      {pasteOpen && (
        <div className="modal-mask" onClick={() => setPasteOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">{pasteLangNow === 'ja' ? t('粘贴日语文本') : t('粘贴英文文本')}</div>
            <div className="modal-hint">
              {t('把文章、课文、台词直接贴进来，换行和段落会自动处理，系统会帮你切句、翻译、配音。')}
            </div>
            <input
              className="modal-title-input"
              placeholder={t('标题（可留空，默认取开头几个词）')}
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
            />
            <textarea
              ref={pasteRef}
              className="modal-textarea"
              placeholder={pasteLangNow === 'ja' ? t('在这里粘贴日语内容…') : t('在这里粘贴英文内容…')}
              value={pasteText}
              spellCheck={false}
              autoFocus
              onChange={(e) => setPasteText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) confirmPaste();
              }}
            />
            <label className="modal-lang">
              <span>{t('学习语言')}</span>
              <select
                className="paste-lang"
                value={pasteLangNow}
                onChange={(e) => setPasteLang(e.target.value)}
              >
                {LEARN_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {t(l.label)}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-foot">
              <span className="modal-tip">{pasteText.trim() ? `${pasteText.trim().split(/\s+/).length} 个词` : ''} · Ctrl+Enter 快速导入</span>
              <button className="btn" onClick={() => setPasteOpen(false)}>{t('取消')}</button>
              <button className="btn primary" disabled={pasting || !pasteText.trim()} onClick={confirmPaste}>
                {pasting ? t('导入中…') : t('导入')}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
