import React from 'react';
import { parseMarkdown } from '../lib/markdown.js';

/** 把 lib/markdown.js 的 AST 渲染成 React 元素（不使用 dangerouslySetInnerHTML） */
function Inline({ parts }) {
  return parts.map((p, i) => {
    if (p.t === 'b') return <strong key={i}>{p.v}</strong>;
    if (p.t === 'i') return <em key={i}>{p.v}</em>;
    if (p.t === 'code') return <code key={i}>{p.v}</code>;
    return <React.Fragment key={i}>{p.v}</React.Fragment>;
  });
}

export default function Markdown({ text, className = '' }) {
  const blocks = parseMarkdown(text);
  return (
    <div className={'md ' + className}>
      {blocks.map((b, i) => {
        if (b.type === 'h') {
          const Tag = `h${Math.min(6, b.level + 1)}`;
          return (
            <Tag key={i}>
              <Inline parts={b.inline} />
            </Tag>
          );
        }
        if (b.type === 'ul' || b.type === 'ol') {
          const Tag = b.type;
          return (
            <Tag key={i} start={b.type === 'ol' ? b.start : undefined}>
              {b.items.map((it, k) => (
                <li key={k}>
                  <Inline parts={it} />
                </li>
              ))}
            </Tag>
          );
        }
        if (b.type === 'quote')
          return (
            <blockquote key={i}>
              <Inline parts={b.inline} />
            </blockquote>
          );
        if (b.type === 'code')
          return (
            <pre key={i}>
              <code>{b.text}</code>
            </pre>
          );
        if (b.type === 'hr') return <hr key={i} />;
        return (
          <p key={i}>
            <Inline parts={b.inline} />
          </p>
        );
      })}
    </div>
  );
}
