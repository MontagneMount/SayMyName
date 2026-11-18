import React, { useMemo, useState } from 'react';
import { useStore } from '../store.js';
import { t as tr } from '../i18n/index.js';
import { platformName } from '../platform/index.js';
import { filterPackDocs, packLevels, FILTER_MIN } from '../lib/packFilter.js';

const LICENSE_TEXT = { 'CC0-1.0': 'CC0 公有领域', original: '原创' };
/**
 * 素材包逐篇选择（桌面版 1.1.6 / 网页版 3.2，Q85）：和素材库一样看每篇的标题、句数、第一句再决定导入哪些；
 * 顶上显示包的来源、许可证、作者；已经导入过的篇目默认不勾、标「已导入」。篇目多时可以搜索、按等级筛选，
 * 「全选」只作用于筛出来的篇目。
 */
export default function PackPicker() {
  const pick = useStore((s) => s.packPick);
  const close = useStore((s) => s.closePackPick);
  const importPicked = useStore((s) => s.importPackPicked);
  const busy = useStore((s) => s.busy);
  const queued = useStore((s) => (s.packQueue || []).length);
  const isWeb = platformName() === 'web';
  const [sel, setSel] = useState(() => new Set(pick.docs.filter((d) => !d.imported).map((d) => d.id)));
  const [q, setQ] = useState('');
  const [level, setLevel] = useState('all');
  const audio = useMemo(() => pick.docs.reduce((n, d) => n + (d.audio || 0), 0), [pick]);
  const levels = useMemo(() => packLevels(pick.docs), [pick]);
  const showFilter = pick.docs.length >= FILTER_MIN;
  const shown = showFilter ? filterPackDocs(pick.docs, { q, level }) : pick.docs;
  const toggle = (id) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allShown = shown.length > 0 && shown.every((d) => sel.has(d.id));
  const toggleShown = () =>
    setSel((s) => {
      const n = new Set(s);
      for (const d of shown) {
        if (allShown) n.delete(d.id);
        else n.add(d.id);
      }
      return n;
    });
  const p = pick.pack;
  return (
    <div className="modal-mask" onClick={close}>
      <div
        className="modal web-pack-modal pack-pick-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-title">
          {tr('导入素材包：{a}', { a: p.title })}
          {queued ? <span className="pack-queue-note">{tr('（后面还有 {n} 个包）', { n: queued })}</span> : null}
        </div>
        <div className="modal-hint web-pack-source">
          {tr('来源：{a}', { a: LICENSE_TEXT[p.source] || p.source || tr('未注明') })}
          {' · '}
          {tr('许可证：{a}', { a: LICENSE_TEXT[p.license] || p.license || tr('未注明') })}
          {p.author ? ` · ${p.author}` : ''}
          {p.createdAt ? ` · ${String(p.createdAt).slice(0, 10)}` : ''}
          {p.description ? <div>{p.description}</div> : null}
          {audio && isWeb ? <div>{tr('包里有 {a} 句配音，网页版只导入文字和时间轴。', { a: audio })}</div> : null}
        </div>
        {showFilter ? (
          <div className="pack-filter">
            <input
              className="pack-search"
              value={q}
              placeholder={tr('搜索标题或句子…')}
              onChange={(e) => setQ(e.target.value)}
            />
            {levels.length > 1 ? (
              <div className="pack-levels">
                {['all', ...levels].map((lv) => (
                  <button
                    key={lv}
                    className={`mode-btn pack-level ${level === lv ? 'on' : ''}`}
                    onClick={() => setLevel(lv)}
                  >
                    {lv === 'all' ? tr('全部') : lv}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        <label className="web-pack-all">
          <input type="checkbox" checked={allShown} disabled={!shown.length} onChange={toggleShown} />{' '}
          {shown.length === pick.docs.length
            ? tr('全选（{a} 篇）', { a: pick.docs.length })
            : tr('全选筛出的 {a} 篇（共 {b} 篇）', { a: shown.length, b: pick.docs.length })}
        </label>
        <div className="web-pack-list">
          {shown.length ? null : <div className="card-note pack-empty">{tr('没有符合条件的篇目')}</div>}
          {shown.map((d) => (
            <label key={d.id} className={`web-pack-item ${sel.has(d.id) ? 'on' : ''}`}>
              <input type="checkbox" checked={sel.has(d.id)} onChange={() => toggle(d.id)} />
              <div className="web-pack-body">
                <div className="web-pack-top">
                  {d.level ? <span className={`level-badge lv-${d.level}`}>{d.level}</span> : null}
                  <span className="web-pack-title">{d.title}</span>
                  <span className="library-meta">
                    {tr(d.lang === 'ja' ? '{a} 字 · {b} 句' : '{a} 词 · {b} 句', { a: d.words, b: d.sentences })}
                  </span>
                  {!isWeb && d.audio ? <span className="pack-tag">{tr('带配音')}</span> : null}
                  {!isWeb && d.media ? <span className="pack-tag">{tr('带原声')}</span> : null}
                  {d.imported ? <span className="library-done">{tr('已导入')}</span> : null}
                </div>
                <div className="library-preview">{d.preview}</div>
                {d.previewZh ? <div className="library-preview-zh">{d.previewZh}</div> : null}
              </div>
            </label>
          ))}
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={close}>
            {tr('取消')}
          </button>
          <button
            className="btn primary web-pack-go"
            disabled={!sel.size || busy}
            onClick={() => importPicked(pick.docs.filter((d) => sel.has(d.id)).map((d) => d.id))}
          >
            {tr('导入所选（{a} 篇）', { a: sel.size })}
          </button>
        </div>
      </div>
    </div>
  );
}
