/** 1.3.3 发音标注渲染：连读弧线、弱读灰色小字、失爆删除线、闪音、重读加粗、句末升降调箭头 */
import React from 'react';
import { t as tr } from '../i18n/index.js';

export default function ProsodyText({ pros }) {
  const words = (pros && pros.words) || [];
  return (
    <span className="pros">
      {words.map((w, i) => {
        const cls = ['pw', w.weak ? 'pw-weak' : '', w.stress ? 'pw-stress' : '', w.flap ? 'pw-flap' : ''].filter(Boolean).join(' ');
        let body = w.text;
        if (w.elide && w.core) {
          const k = w.text.indexOf(w.core) + w.core.length - 1;
          body = (
            <>
              {w.text.slice(0, k)}
              <s className="pw-elide" title={tr('失爆：只做口型不爆破')}>{w.text[k]}</s>
              {w.text.slice(k + 1)}
            </>
          );
        }
        return (
          <React.Fragment key={i}>
            <span className={cls} title={w.flap ? tr('美式闪音：t 读得像轻的 d') : undefined}>{body}</span>
            {i < words.length - 1 ? (w.link ? <span className="pw-link" title={tr('连读')}> </span> : ' ') : null}
          </React.Fragment>
        );
      })}
      {pros && pros.tone ? <span className={`pw-tone ${pros.tone}`} title={pros.tone === 'rise' ? tr('升调') : tr('降调')}>{pros.tone === 'rise' ? '↗' : '↘'}</span> : null}
    </span>
  );
}
