import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.js';
import { IconVolume } from './Icons.jsx';
import { wordDiff, tokenize } from '../lib/utils.js';
import * as player from '../lib/player.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

const api = getPlatform();

const VIEW_LABEL = { spelling: '听写', vocab: '背词拼写', quiz: '背词选择题' };
const SINCE = [
  { v: 0, label: '全部时间' },
  { v: 1, label: '近 1 天' },
  { v: 7, label: '近 7 天' },
  { v: 30, label: '近 30 天' },
];

function fmtAt(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 答对的判定和听写一致：每个词都对上、词数一样（大小写和标点不计） */
export function isRight(target, typed) {
  const d = wordDiff(target, typed);
  return d.ratio === 1 && tokenize(typed).length === tokenize(target).length;
}

/** 2.3.3 错题本：按来源 / 时间 / 类型筛选，错题重练连续答对 2 次自动移出 */
export default function MistakesView({ voice, rate = 1 }) {
  const notify = useStore((s) => s.notify);
  const [view, setView] = useState('');
  const [kind, setKind] = useState('');
  const [since, setSince] = useState(0);
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [practice, setPractice] = useState(null); // { queue, pos, input, result, done }
  const inputRef = useRef(null);

  async function reload() {
    try {
      const r = await api.mistakesList({ view, kind, sinceDays: since });
      setItems(r.items || []);
      setStats(r.stats || null);
    } catch (e) {
      notify(e.message || tr('读取错题本失败'), 'error');
    }
  }

  useEffect(() => {
    reload();
  }, [view, kind, since]);

  async function play(text) {
    try {
      const r = await api.ttsOne({ text, voice, rate });
      player.play({ src: api.mediaUrl(r.file) });
    } catch (e) {
      notify(tr('配音失败：') + (e.message || ''), 'error');
    }
  }

  function start() {
    if (!items.length) return;
    const queue = items.slice(0, 20);
    setPractice({ queue, pos: 0, input: '', result: null, done: 0, cleared: 0 });
    play(queue[0].target);
    setTimeout(() => inputRef.current && inputRef.current.focus(), 30);
  }

  async function submit() {
    if (!practice || practice.result) return;
    const item = practice.queue[practice.pos];
    const ok = isRight(item.target, practice.input);
    let r = { removed: false, item };
    try {
      r = await api.mistakesPractice({ id: item.id, ok, answer: practice.input });
    } catch (_) {}
    setPractice((p) => ({
      ...p,
      result: { ok, removed: !!r.removed, streak: r.item ? r.item.streak : 0 },
      done: p.done + 1,
      cleared: p.cleared + (r.removed ? 1 : 0),
    }));
  }

  function next() {
    if (!practice) return;
    if (practice.pos + 1 >= practice.queue.length) {
      setPractice({ ...practice, finished: true });
      return;
    }
    const pos = practice.pos + 1;
    setPractice({ ...practice, pos, input: '', result: null });
    play(practice.queue[pos].target);
    setTimeout(() => inputRef.current && inputRef.current.focus(), 30);
  }

  function quit() {
    setPractice(null);
    reload();
  }

  async function removeItem(id) {
    await api.mistakesRemove({ id }).catch(() => {});
    reload();
  }

  if (practice) {
    const item = practice.queue[practice.pos];
    if (practice.finished) {
      return (
        <div className="mistakes-page">
          <div className="mk-practice mk-finished">
            <div className="mk-practice-title">{tr('这一轮练完了')}</div>
            <div className="mk-practice-sub">
              {tr('做了 {a} 题，{b} 题连续答对 2 次已移出错题本', { a: practice.done, b: practice.cleared })}
            </div>
            <button className="btn primary mk-quit" onClick={quit}>
              {tr('回到错题本')}
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="mistakes-page">
        <div className="mk-practice">
          <div className="mk-practice-head">
            <span className="mk-practice-title">{tr('错题重练')}</span>
            <span className="mk-practice-sub">
              {tr('第 {a} / {b} 题 · 听音写出', { a: practice.pos + 1, b: practice.queue.length })}
              {item.kind === 'sentence' ? tr('整句') : tr('单词')}
            </span>
            <button className="btn sm mk-quit" onClick={quit}>
              {tr('结束')}
            </button>
          </div>
          <div className="mk-practice-body">
            <button className="spell-btn mk-play" title={tr('再听一遍')} onClick={() => play(item.target)}>
              <IconVolume size={18} />
            </button>
            {item.zh && <div className="mk-zh">{item.zh}</div>}
          </div>
          <input
            ref={inputRef}
            className={`spell-input mk-input ${practice.result ? (practice.result.ok ? 'right' : 'wrong') : ''}`}
            value={practice.input}
            spellCheck={false}
            placeholder={item.kind === 'sentence' ? tr('写出听到的句子，Enter 提交') : tr('写出听到的单词，Enter 提交')}
            onChange={(e) => setPractice((p) => ({ ...p, input: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (practice.result) next();
              else submit();
            }}
          />
          {practice.result && (
            <div className={`mk-feedback ${practice.result.ok ? 'ok' : 'bad'}`}>
              {practice.result.ok
                ? practice.result.removed
                  ? tr('答对了，已连续答对 2 次，移出错题本')
                  : tr('答对了，再对 1 次就移出（连对 {a}/2）', { a: practice.result.streak })
                : tr('还是错了，连对清零')}
              <div className="mk-answer-line">
                {tr('正确答案：')}
                <b>{item.target}</b>
              </div>
            </div>
          )}
          <div className="mk-practice-actions">
            {practice.result ? (
              <button className="btn primary mk-next" onClick={next}>
                {tr('下一题')}
              </button>
            ) : (
              <button className="btn primary mk-submit" onClick={submit}>
                {tr('提交')}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mistakes-page">
      <div className="vocab-bar mk-bar">
        <span className="ctrl-label">{tr('来源')}</span>
        <select className="mini-select mk-view" value={view} onChange={(e) => setView(e.target.value)}>
          <option value="">{tr('全部')}</option>
          {Object.entries(VIEW_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select className="mini-select mk-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">{tr('单词和整句')}</option>
          <option value="word">{tr('单词')}</option>
          <option value="sentence">{tr('整句')}</option>
        </select>
        <select className="mini-select mk-since" value={since} onChange={(e) => setSince(Number(e.target.value))}>
          {SINCE.map((o) => (
            <option key={o.v} value={o.v}>
              {tr(o.label)}
            </option>
          ))}
        </select>
        <span className="mk-stats">
          {stats
            ? tr('共 {a} 条{b}', {
                a: stats.total,
                b: stats.cleared ? tr('，已练会移出 {a} 条', { a: stats.cleared }) : '',
              })
            : ''}
        </span>
        <button className="btn sm primary mk-practice-start" disabled={!items.length} onClick={start}>
          错题重练{items.length ? tr('（{a} 题）', { a: Math.min(20, items.length) }) : ''}
        </button>
      </div>
      {items.length ? (
        <div className="mk-list">
          {items.map((x) => (
            <div key={x.id} className="mistake-item">
              <div className="mk-main">
                <div className="mk-target">
                  {x.target}
                  <button className="icon-btn mk-say" title={tr('听发音')} onClick={() => play(x.target)}>
                    <IconVolume size={12} />
                  </button>
                </div>
                {x.zh && <div className="mk-zh">{x.zh}</div>}
                <div className="mk-answer">
                  {x.answers && x.answers.length ? (
                    <>
                      {tr('你写过：')}
                      {x.answers.map((a, i) => (
                        <s key={i}>{a}</s>
                      ))}
                    </>
                  ) : (
                    tr('（没有作答 / 选择题选错）')
                  )}
                </div>
              </div>
              <div className="mk-meta">
                <span className="mk-tag">{VIEW_LABEL[x.source.view] || tr('听写')}</span>
                <span>{tr('错 {a} 次', { a: x.count })}</span>
                <span>{fmtAt(x.lastAt)}</span>
                {x.streak ? <span className="mk-streak">{tr('连对 {a}/2', { a: x.streak })}</span> : null}
                {x.source.title ? (
                  <span className="mk-src" title={x.source.title}>
                    {x.source.title}
                  </span>
                ) : null}
                <button className="btn sm mk-del" title={tr('不再练这一条')} onClick={() => removeItem(x.id)}>
                  {tr('移出')}
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty">
          <div className="empty-title">{tr('错题本是空的')}</div>
          <div className="empty-hint">
            {tr('听写、背词拼写和选择题做错的会自动记在这里；重练连续答对 2 次自动移出。')}
          </div>
        </div>
      )}
    </div>
  );
}
