import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

const LEVEL_HINT = {
  A1: '入门',
  A2: '基础：日常话题，短句',
  B1: '进阶：熟悉话题，能讲经历',
  B2: '中高级：观点与论证',
  C1: '高级',
  C2: '精通',
};
const LICENSE_TEXT = { 'CC0-1.0': 'CC0 公有领域', original: '原创' };

/** 素材库（规划 1.1.1）：按 CEFR 分级浏览内置素材包，点一下导入成普通素材 */
export default function LibraryView() {
  const importLibrary = useStore((s) => s.importLibrary);
  const selectDoc = useStore((s) => s.selectDoc);
  const setView = useStore((s) => s.setView);
  const docsInStore = useStore((s) => s.docs);
  const [packs, setPacks] = useState(null);
  const [level, setLevel] = useState('all');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    getPlatform()
      .libraryList()
      .then((p) => {
        setPacks(p);
        setErr('');
      })
      .catch((e) => setErr(String((e && e.message) || e)));
  }, []);
  useEffect(() => load(), [load]);

  const levels = useMemo(() => {
    const set = new Set();
    (packs || []).forEach((p) => p.docs.forEach((d) => set.add(d.level)));
    return [...set].sort();
  }, [packs]);

  const imported = (pack, d) => docsInStore.find((x) => x.pack && x.pack.id === pack.id && x.pack.docId === d.id);

  async function doImport(pack, ids, key) {
    setBusy(key);
    try {
      await importLibrary(pack.id, ids);
      load();
    } catch (e) {
      setErr(String((e && e.message) || e));
    } finally {
      setBusy('');
    }
  }

  function study(doc) {
    selectDoc(doc.id);
    setView('study');
  }

  if (err)
    return (
      <div className="library-wrap">
        <div className="card-note">{tr('素材库加载失败：{a}', { a: err })}</div>
      </div>
    );
  if (!packs)
    return (
      <div className="library-wrap">
        <div className="chart-empty">{tr('正在读取素材库…')}</div>
      </div>
    );

  return (
    <div className="library-wrap">
      <div className="library-inner">
        <div className="stats-head">
          <h2>{tr('素材库')}</h2>
          <div className="mode-switch" role="group" aria-label={tr('按等级筛选')}>
            <button className={`mode-btn ${level === 'all' ? 'on' : ''}`} onClick={() => setLevel('all')}>
              {tr('全部')}
            </button>
            {levels.map((l) => (
              <button key={l} className={`mode-btn ${level === l ? 'on' : ''}`} onClick={() => setLevel(l)}>
                {l}
              </button>
            ))}
          </div>
        </div>
        {!packs.length ? <div className="card-note">{tr('没有找到内置素材包。')}</div> : null}
        {packs.map((pack) => {
          const list = pack.docs.filter((d) => level === 'all' || d.level === level);
          const todo = list.filter((d) => !imported(pack, d)).map((d) => d.id);
          return (
            <section key={pack.id} className="setting-card library-pack">
              <div className="library-pack-head">
                <div>
                  <h3>{pack.title}</h3>
                  <p className="setting-desc">
                    {pack.description}
                    {pack.error ? tr('（读取失败：{a}）', { a: pack.error }) : ''}
                  </p>
                </div>
                <button className="btn" disabled={!todo.length || !!busy} onClick={() => doImport(pack, todo, pack.id)}>
                  {busy === pack.id
                    ? tr('导入中…')
                    : todo.length
                      ? tr('导入{a}（{b} 篇）', { a: level === 'all' ? tr('全部') : ` ${level} `, b: todo.length })
                      : tr('都已导入')}
                </button>
              </div>
              {level !== 'all' && LEVEL_HINT[level] ? (
                <div className="library-level-hint">
                  {level}：{LEVEL_HINT[level]}
                </div>
              ) : null}
              <div className="library-grid">
                {list.map((d) => {
                  const mine = imported(pack, d);
                  return (
                    <div key={d.id} className="library-card" data-level={d.level}>
                      <div className="library-card-top">
                        <span className={`level-badge lv-${d.level}`}>{d.level}</span>
                        {d.topic ? <span className="library-topic">{d.topic}</span> : null}
                        <span className="library-meta">{tr('{a} 词 · {b} 句', { a: d.words, b: d.sentences })}</span>
                      </div>
                      <div className="library-title">{d.title}</div>
                      <div className="library-preview">{d.preview}</div>
                      <div className="library-preview-zh">{d.previewZh}</div>
                      {d.suggested && d.suggested !== d.level ? (
                        <div className="library-suggest">{tr('自动定级 {a}（仅供参考）', { a: d.suggested })}</div>
                      ) : null}
                      <div className="library-actions">
                        {mine ? (
                          <button className="btn primary" onClick={() => study(mine)}>
                            {tr('去学习')}
                          </button>
                        ) : (
                          <button
                            className="btn primary"
                            disabled={!!busy}
                            onClick={() => doImport(pack, [d.id], d.id)}
                          >
                            {busy === d.id ? tr('导入中…') : tr('导入')}
                          </button>
                        )}
                        {mine ? <span className="library-done">{tr('已导入')}</span> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="library-foot">
                许可证：{LICENSE_TEXT[pack.license] || pack.license || tr('未注明')} · 来源：
                {LICENSE_TEXT[pack.source] || pack.source || tr('未注明')}
                {pack.author ? ` · ${pack.author}` : ''}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
