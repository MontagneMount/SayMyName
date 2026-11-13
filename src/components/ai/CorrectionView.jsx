import React, { useMemo } from 'react';
import { wordDiff, countChanges } from '../../lib/diff.js';
import { t as tr } from '../../i18n/index.js';

const TYPE_ZH = {
  grammar: '语法',
  word: '用词',
  spelling: '拼写',
  punctuation: '标点',
  style: '表达',
  chinglish: '中式英语',
};

/**
 * 纠错结果（规划 2.2.3，可复用：AI 练习页、以后的复述 / 对话 / 模考报告都用它）
 * result：ai:correct 的返回值；onAdd(text, sentence)：把好的表达加入生词本
 */
export default function CorrectionView({ result, onAdd, onCopy }) {
  const parts = useMemo(() => wordDiff(result.original, result.corrected), [result.original, result.corrected]);
  const n = countChanges(parts);
  return (
    <div className="corr" data-unchanged={result.unchanged ? '1' : '0'}>
      <div className="corr-summary">
        {result.unchanged ? (
          <span className="corr-ok">{tr('没有发现需要修改的地方')}</span>
        ) : (
          <span className="corr-count">{tr('改了 {a} 处', { a: n })}</span>
        )}
        {result.overall && <span className="corr-overall">{result.overall}</span>}
      </div>

      {!result.unchanged && (
        <div className="corr-diff" aria-label={tr('改动对比')}>
          {parts.map((p, i) => {
            // 前导空格放在高亮外面，删除线不会画到空格上
            const sp = p.v.startsWith(' ') ? ' ' : '';
            const v = p.v.slice(sp.length);
            if (p.op === 'eq') return <span key={i}>{p.v}</span>;
            const Tag = p.op === 'del' ? 'del' : 'ins';
            return (
              <React.Fragment key={i}>
                {sp}
                <Tag className={p.op === 'del' ? 'corr-del' : 'corr-ins'}>{v}</Tag>
              </React.Fragment>
            );
          })}
        </div>
      )}

      <div className="corr-section">
        <div className="corr-label">{tr('改好的句子')}</div>
        <div className="corr-fixed">
          <span>{result.corrected}</span>
          {onCopy && (
            <button className="btn sm" onClick={() => onCopy(result.corrected)}>
              {tr('复制')}
            </button>
          )}
        </div>
      </div>

      {result.edits.length > 0 && (
        <div className="corr-section">
          <div className="corr-label">{tr('逐条说明')}</div>
          <ol className="corr-edits">
            {result.edits.map((e, i) => (
              <li key={i}>
                <span className={`corr-type t-${e.type}`}>{TYPE_ZH[e.type] || e.type}</span>
                <span className="corr-from">{e.from || tr('（无）')}</span>
                <span className="corr-arrow">→</span>
                <span className="corr-to">{e.to || tr('（删去）')}</span>
                {e.reason && <div className="corr-reason">{e.reason}</div>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {result.alternatives.length > 0 && (
        <div className="corr-section">
          <div className="corr-label">{tr('更地道的说法')}</div>
          <ul className="corr-alts">
            {result.alternatives.map((a, i) => (
              <li key={i}>
                <div className="corr-alt-text">{a.text}</div>
                {a.note && <div className="corr-alt-note">{a.note}</div>}
                {onAdd && (
                  <button className="btn sm corr-add" onClick={() => onAdd(a.text, result.corrected)}>
                    {tr('加入生词本')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
