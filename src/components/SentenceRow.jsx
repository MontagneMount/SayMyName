import React from 'react';
import { IconPlay, IconMic, IconHeadphone } from './Icons.jsx';
import { fmtTime, scoreColor } from '../lib/utils.js';
import ProsodyText from './ProsodyText.jsx';
import { t as tr } from '../i18n/index.js';

// 3.6 假名注音：[{t, r?}] → 带 r 的片段用 <ruby>
function FuriText({ parts }) {
  return (
    <span className="furi-text">
      {parts.map((p, i) => (p.r ? <ruby key={i}>{p.t}<rt>{p.r}</rt></ruby> : <React.Fragment key={i}>{p.t}</React.Fragment>))}
    </span>
  );
}

/**
 * 四种显示模式：
 *   both 中英对照 / en 只看英文 / zh 只看中文 / blur 模糊（练纯听力）
 *
 * 一行句子右侧固定五个位置：评分 · 播放 · 跟读 · 回放我的录音 · A/B 对比（2.1.4）。
 * 模糊模式下只有鼠标移到「左边文字区」才临时变清晰，移到右侧按钮区不变。
 */
export default function SentenceRow({ seg, idx, active, mode = 'both', onSelect, onPlay, onShadow, onReplay, onCompare, comparing = false, onHistory, onWord, onMenu, editing = false, editText = '', onEditText, onEditSave, onEditCancel, pros = null, furi = null }) {
  const score = seg.bestScore || seg.lastScore;
  const badgeClass = score >= 85 ? 'great' : score >= 70 ? 'mid' : 'low';
  const showEn = mode !== 'zh';
  const showZh = (mode === 'both' || mode === 'zh') && !!seg.zh;
  // 2.1.5 之后明细在 history 里，句子上只有 attempts / lastRec；老数据兜底读 recordings
  const legacy = Array.isArray(seg.recordings) ? seg.recordings : [];
  const attempts = seg.attempts != null ? seg.attempts : legacy.length;
  const lastRec = seg.lastRec || (legacy.length ? legacy[legacy.length - 1] : null);

  return (
    <div className={`sentence-row ${active ? 'active' : ''}`}>
      <div
        className="row-tap"
        tabIndex={0}
        aria-current={active ? 'true' : undefined}
        aria-label={tr('第 {a} 句', { a: idx + 1 })}
        onClick={() => onSelect(idx)}
        onKeyDown={(e) => {
          // 键盘：焦点在这一行本身时，Enter / 空格选中这一句（里面的输入框、按钮自己处理按键）
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onSelect(idx);
          }
        }}
      >
        <div className="row-idx">{idx + 1}</div>
        <div className="row-main">
          {editing && (
            <div className="row-editing" onClick={(e) => e.stopPropagation()}>
              <textarea
                className="row-edit-input"
                autoFocus
                spellCheck={false}
                value={editText}
                onChange={(e) => onEditText && onEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onEditCancel && onEditCancel();
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onEditSave && onEditSave(); }
                }}
              />
              <div className="row-edit-actions">
                <span className="row-edit-hint">{tr('可直接改词、删词，Enter 保存 · Esc 取消')}</span>
                <button className="btn sm" onClick={onEditCancel}>{tr('取消')}</button>
                <button className="btn sm primary" onClick={onEditSave}>{tr('保存')}</button>
              </div>
            </div>
          )}
          {showEn && !editing && (
            <div
              className={`row-en ${mode === 'blur' ? 'blurred' : ''}`}
              onDoubleClick={(e) => {
                if (!onWord) return;
                const w = String(window.getSelection() || '').trim().replace(/^[^A-Za-z]+|[^A-Za-z'’-]+$/g, '');
                // 双击只取一个单词；短语/长句走「拖选 + 右键」
                if (!/^[A-Za-z][A-Za-z'’-]*$/.test(w)) return;
                e.stopPropagation();
                onWord(w, e.clientX, e.clientY, seg);
              }}
              onContextMenu={(e) => {
                if (!onWord) return;
                const sel = window.getSelection();
                let w = String(sel || '').trim();
                w = w.replace(/^[^A-Za-z]+/, '').replace(/[^A-Za-z.!?,;:'’-]+$/g, '').replace(/\s+/g, ' ').trim();
                if (!/\s/.test(w)) return;
                if (!/^[A-Za-z]/.test(w)) return;
                if (sel.anchorNode && !e.currentTarget.contains(sel.anchorNode)) return;
                e.preventDefault();
                e.stopPropagation();
                onWord(w, e.clientX, e.clientY, seg, { phrase: true });
              }}
            >{seg.speaker ? <span className="seg-speaker">{seg.speaker}</span> : null}{furi ? <FuriText parts={furi} /> : pros ? <ProsodyText pros={pros} /> : seg.text}</div>
          )}
          {mode === 'zh' && !seg.zh && !editing && <div className="row-en muted">{seg.text}</div>}
          {showZh && !editing && <div className="row-zh">{seg.zh}</div>}
          <div className="row-sub">
            <span>{fmtTime(seg.start)} – {fmtTime(seg.end)}</span>
            {attempts ? (
              <button
                className="row-history"
                title={tr('查看这句的跟读历史和进步')}
                onClick={(e) => { e.stopPropagation(); onHistory && onHistory(idx); }}
              >
                {tr('已跟读 {a} 次', { a: attempts })}
              </button>
            ) : null}
          </div>
        </div>
      </div>
      <div className="row-actions">
        <span data-tour="score" className={`score-slot ${score ? badgeClass : 'none'}`} style={score ? { color: scoreColor(score) } : null}>
          {score || '—'}
        </span>
        <button className="icon-btn" data-tour="play" title={tr('播放这一句')} onClick={() => onPlay(idx)}>
          <IconPlay size={13} />
        </button>
        <button className="icon-btn rec" data-tour="shadow" title={tr('跟读这一句（点击开始录音）')} onClick={() => onShadow(idx)}>
          <IconMic size={13} />
        </button>
        <button
          className="icon-btn"
          title={lastRec ? tr('回放我的录音') : tr('还没有跟读录音')}
          disabled={!lastRec}
          onClick={() => lastRec && onReplay(lastRec)}
        >
          <IconHeadphone size={13} />
        </button>
        {onCompare && (
          <button
            className={`icon-btn row-ab ${comparing ? 'on' : ''}`}
            title={lastRec ? (comparing ? tr('停止对比') : tr('原声和我的录音对比着听（A/B）')) : tr('跟读一次后可以对比')}
            disabled={!lastRec}
            onClick={() => lastRec && onCompare(idx, lastRec)}
          >
            A/B
          </button>
        )}
      </div>
      {onMenu && (
        <button
          className="seg-more"
          title={tr('编辑 / 删除这一句')}
          onClick={(e) => { e.stopPropagation(); onMenu(idx, e.currentTarget); }}
        >
          ⋯
        </button>
      )}
    </div>
  );
}
