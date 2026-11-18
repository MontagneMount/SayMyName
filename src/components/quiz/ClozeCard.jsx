import React from 'react';
import { t as tr } from '../../i18n/index.js';

/** 例句填空题的题干：把 ____ 画成下划线空格（规划 2.3.2） */
export default function ClozePrompt({ text }) {
  const parts = String(text || '').split('____');
  return (
    <span className="quiz-cloze">
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {p}
          {i < parts.length - 1 ? <span className="cloze-blank" aria-label={tr('空格')} /> : null}
        </React.Fragment>
      ))}
    </span>
  );
}
