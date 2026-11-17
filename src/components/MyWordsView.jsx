import React, { useEffect, useState } from 'react';
import { useStore } from '../store.js';
import { IconVolume } from './Icons.jsx';
import * as player from '../lib/player.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

const api = getPlatform();

const SOURCE_LABEL = { shadow: '跟读读错', lookup: '查过', spelling: '拼错', manual: '收藏' };

/** 1.2.4 我的难词：跟读读错、查过、拼错的实词，按热度（次数 × 最近程度）排序 */
export default function MyWordsView({ bank = {}, voice, rate = 1, onAdded }) {
  const notify = useStore((s) => s.notify);
  const [source, setSource] = useState('');
  const [list, setList] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [fav, setFav] = useState('');

  async function reload() {
    try {
      setList((await api.mywordsList({ source })) || []);
    } catch (e) {
      notify(e.message || tr('读取难词失败'), 'error');
    }
    setLoaded(true);
  }

  useEffect(() => {
    reload();
  }, [source]);

  async function play(word) {
    try {
      const r = await api.ttsOne({ text: word, voice, rate });
      player.play({ src: api.mediaUrl(r.file) });
    } catch (e) {
      notify(tr('配音失败：') + (e.message || ''), 'error');
    }
  }

  async function addToBank(words) {
    const fresh = words.filter((w) => !bank[w]);
    if (!fresh.length) {
      notify(tr('这些词已经都在生词本里了'), 'info');
      return;
    }
    try {
      for (const w of fresh) {
        const x = list.find((y) => y.word === w);
        const c = x && x.contexts.find((y) => y.text);
        await api.vocabAdd({ word: w, reason: 'wrong', sentence: (c && c.text) || '' });
      }
      api.vocabEnrich({ words: fresh }).catch(() => {});
      notify(tr('已把 {a} 个难词加入生词本，可以去「背单词」或「听写」里练', { a: fresh.length }), 'info');
      if (onAdded) onAdded();
    } catch (e) {
      notify(tr('加入生词本失败：') + (e.message || ''), 'error');
    }
  }

  function goSentence(c) {
    const st = useStore.getState();
    if (!c.alive) return;
    st.selectDoc(c.docId);
    useStore.setState({ currentIdx: c.idx });
    st.setView('study');
  }

  // Q41：自己收藏总读不准的词，though、thought 这类常用词（自动收录会跳过）也能加
  async function favorite() {
    const w = fav.trim();
    if (!w) return;
    if (!api.mywordsFavorite) return;
    const x = await api.mywordsFavorite({ word: w }).catch(() => null);
    if (!x) {
      notify(tr('只能收藏英文单词'), 'error');
      return;
    }
    setFav('');
    notify(tr('已收藏「{a}」', { a: x.word }), 'info');
    reload();
  }

  async function remove(word) {
    await api.mywordsRemove({ word }).catch(() => {});
    reload();
  }

  const notInBank = list.filter((x) => !bank[x.word]).map((x) => x.word);

  return (
    <div className="mywords-page">
      <div className="vocab-bar mw-bar">
        <span className="ctrl-label">{tr('来源')}</span>
        <select className="mini-select mw-source" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">{tr('全部')}</option>
          {Object.entries(SOURCE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <span className="mw-hint">
          {tr('跟读读错的词至少错 2 次才收录（识别可能听错）；虚词不自动收，可以自己收藏')}
        </span>
        {api.mywordsFavorite ? (
          <form
            className="mw-fav"
            onSubmit={(e) => {
              e.preventDefault();
              favorite();
            }}
          >
            <input
              className="mw-fav-input"
              value={fav}
              placeholder={tr('收藏一个词，如 though')}
              aria-label={tr('收藏一个难词')}
              onChange={(e) => setFav(e.target.value)}
            />
            <button className="btn sm mw-fav-go" type="submit" disabled={!fav.trim()}>
              {tr('收藏')}
            </button>
          </form>
        ) : null}
        <button
          className="btn sm mw-dictate"
          disabled={!list.length}
          title={tr('用这些词出单词听写题（按热度排）')}
          onClick={() => {
            useStore.setState({ spellingSource: 'mywords' });
            useStore.getState().setView('spelling');
          }}
        >
          {tr('去听写')}
        </button>
        <button className="btn sm primary mw-add-all" disabled={!notInBank.length} onClick={() => addToBank(notInBank)}>
          {tr('全部加入生词本')}
          {notInBank.length ? `（${notInBank.length}）` : ''}
        </button>
      </div>
      {list.length ? (
        <div className="mw-list">
          {list.map((x, i) => (
            <div key={x.word} className="mw-item">
              <div className="mw-rank">{i + 1}</div>
              <div className="mw-main">
                <div className="mw-word">
                  {x.word}
                  <button className="icon-btn mk-say" title={tr('听发音')} onClick={() => play(x.word)}>
                    <IconVolume size={12} />
                  </button>
                  {bank[x.word] && bank[x.word].zh ? <span className="mw-zh">{bank[x.word].zh}</span> : null}
                </div>
                <div className="mw-sources">
                  {Object.entries(x.sources).map(([k, n]) => (
                    <span key={k} className={`mw-src mw-src-${k}`}>
                      {tr('{a} {b} 次', { a: tr(SOURCE_LABEL[k] || k), b: n })}
                    </span>
                  ))}
                </div>
                {x.contexts
                  .filter((c) => c.text)
                  .slice(0, 2)
                  .map((c, j) => (
                    <div key={j} className="mw-ctx">
                      <span className="mw-ctx-text">{c.text}</span>
                      {c.alive ? (
                        <button
                          className="mw-goto"
                          title={tr('回到《{a}》第 {b} 句', { a: c.title, b: c.idx + 1 })}
                          onClick={() => goSentence(c)}
                        >
                          {tr('回到原句')}
                        </button>
                      ) : null}
                    </div>
                  ))}
              </div>
              <div className="mw-actions">
                {bank[x.word] ? (
                  <span className="mw-in-bank">{tr('已在生词本')}</span>
                ) : (
                  <button className="btn sm mw-add" onClick={() => addToBank([x.word])}>
                    {tr('加入生词本')}
                  </button>
                )}
                <button className="btn sm mw-del" title={tr('不再显示这个词')} onClick={() => remove(x.word)}>
                  {tr('移出')}
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : loaded ? (
        <div className="empty">
          <div className="empty-title">{tr('还没有难词')}</div>
          <div className="empty-hint">
            {tr('跟读时读错的词、双击查过的词、听写拼错的词会自动收进来，按出错次数和最近程度排序。')}
          </div>
        </div>
      ) : null}
    </div>
  );
}
