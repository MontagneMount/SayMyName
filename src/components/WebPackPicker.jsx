import React, { useMemo, useState } from 'react';
import { useStore } from '../store.js';
import { t as tr } from '../i18n/index.js';

const LICENSE_TEXT = { 'CC0-1.0': 'CC0 公有领域', original: '原创' };

/**
 * 3.2 网页版素材包逐篇选择（Q85）：和桌面版素材库一样看每篇的标题、句数、第一句再决定导入哪些；
 * 顶上显示包的来源、许可证、作者；这个浏览器里已经导入过的篇目默认不勾、标「已导入」。
 */
export default function WebPackPicker() {
  const pick = useStore((s) => s.packPick);
  const close = useStore((s) => s.closePackPick);
  const importPicked = useStore((s) => s.importPackPicked);
  const busy = useStore((s) => s.busy);
  const [sel, setSel] = useState(() => new Set(pick.docs.filter((d) => !d.imported).map((d) => d.id)));
  const audio = useMemo(() => pick.docs.reduce((n, d) => n + (d.audio || 0), 0), [pick]);
  const toggle = (id) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const all = sel.size === pick.docs.length;
  const p = pick.pack;
  return (
    <div className="modal-mask" onClick={close}>
      <div className="modal web-pack-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{tr('导入素材包：{a}', { a: p.title })}</div>
        <div className="modal-hint web-pack-source">
          {tr('来源：{a}', { a: LICENSE_TEXT[p.source] || p.source || tr('未注明') })}
          {' · '}
          {tr('许可证：{a}', { a: LICENSE_TEXT[p.license] || p.license || tr('未注明') })}
          {p.author ? ` · ${p.author}` : ''}
          {p.createdAt ? ` · ${String(p.createdAt).slice(0, 10)}` : ''}
          {p.description ? <div>{p.description}</div> : null}
          {audio ? <div>{tr('包里有 {a} 句配音，网页版只导入文字和时间轴。', { a: audio })}</div> : null}
        </div>
        <label className="web-pack-all">
          <input
            type="checkbox"
            checked={all}
            onChange={() => setSel(all ? new Set() : new Set(pick.docs.map((d) => d.id)))}
          />{' '}
          {tr('全选（{a} 篇）', { a: pick.docs.length })}
        </label>
        <div className="web-pack-list">
          {pick.docs.map((d) => (
            <label key={d.id} className={`web-pack-item ${sel.has(d.id) ? 'on' : ''}`}>
              <input type="checkbox" checked={sel.has(d.id)} onChange={() => toggle(d.id)} />
              <div className="web-pack-body">
                <div className="web-pack-top">
                  {d.level ? <span className={`level-badge lv-${d.level}`}>{d.level}</span> : null}
                  <span className="web-pack-title">{d.title}</span>
                  <span className="library-meta">
                    {tr(d.lang === 'ja' ? '{a} 字 · {b} 句' : '{a} 词 · {b} 句', { a: d.words, b: d.sentences })}
                  </span>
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
