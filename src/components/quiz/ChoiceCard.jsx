import React, { useEffect, useRef, useState } from 'react';
import { IconVolume } from '../Icons.jsx';
import ClozePrompt from './ClozeCard.jsx';
import { t as tr } from '../../i18n/index.js';

const KIND_TITLE = {
  en2zh: '选出这个词的中文意思',
  zh2en: '选出对应的英文单词',
  listen: '听发音，选出你听到的单词',
  cloze: '选出填进空格的词',
};

/**
 * 选择题卡片（规划 2.3.2）：英选中 / 中选英 / 听音选词 / 例句填空。
 * 数字键 1–4 直接选；选完先标出对错，停一下再交给上层（onPick(correct, option)）。
 */
export default function ChoiceCard({ question, onPick, onPlay }) {
  const [picked, setPicked] = useState(-1);
  const timer = useRef(null);

  useEffect(() => {
    setPicked(-1);
    if (question && question.kind === 'listen' && onPlay) onPlay();
    return () => clearTimeout(timer.current);
  }, [question]);

  function choose(i) {
    if (picked >= 0 || !question.options[i]) return;
    setPicked(i);
    const opt = question.options[i];
    timer.current = setTimeout(() => onPick && onPick(opt.correct, opt), opt.correct ? 450 : 900);
  }

  useEffect(() => {
    const onKey = (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= question.options.length) {
        e.preventDefault();
        e.stopPropagation();
        choose(n - 1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  if (!question) return null;
  const { kind, prompt, options } = question;
  return (
    <div className={`quiz-card quiz-${kind}`} data-kind={kind}>
      <div className="quiz-title">{tr(KIND_TITLE[kind])}</div>
      <div className="quiz-prompt">
        {kind === 'listen' ? (
          <button className="spell-btn quiz-play" onClick={onPlay} title={tr('再听一遍')}>
            <IconVolume size={20} />
          </button>
        ) : kind === 'cloze' ? (
          <ClozePrompt text={prompt} onPlay={onPlay} />
        ) : (
          <span className={kind === 'en2zh' ? 'quiz-word' : 'quiz-zh'}>{prompt}</span>
        )}
        {kind === 'en2zh' && onPlay ? (
          <button className="icon-btn" onClick={onPlay} title={tr('听发音')}>
            <IconVolume size={14} />
          </button>
        ) : null}
      </div>
      <div className="quiz-options" role="listbox">
        {options.map((o, i) => {
          const state = picked < 0 ? '' : o.correct ? 'right' : i === picked ? 'wrong' : 'dim';
          return (
            <button
              key={o.word + i}
              className={`quiz-option ${state}`}
              onClick={() => choose(i)}
              disabled={picked >= 0}
              role="option"
              aria-selected={i === picked}
            >
              <kbd>{i + 1}</kbd>
              <span className={kind === 'en2zh' ? 'zh' : 'en'}>{o.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
