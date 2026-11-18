/** 2.6.5 新手引导：高亮 data-tour 元素 + 说明卡片；可以上一步 / 下一步 / 跳过，Esc 也是跳过 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../i18n/index.js';
import { TOUR_STEPS, placeCard, nextAvailable } from '../lib/tour.js';

const find = (t) => document.querySelector(`[data-tour="${t}"]`);

export default function Tour({ onDone }) {
  const t = useT();
  const [i, setI] = useState(() => Math.max(0, nextAvailable(TOUR_STEPS, 0, 1, find)));
  const [rect, setRect] = useState(null);
  const [pos, setPos] = useState({ top: 80, left: 80 });
  const cardRef = useRef(null);
  const step = TOUR_STEPS[i];

  useLayoutEffect(() => {
    const el = find(step.target);
    if (!el) return undefined;
    const update = () => {
      const r = el.getBoundingClientRect();
      const card = cardRef.current ? cardRef.current.getBoundingClientRect() : { width: 320, height: 160 };
      setRect({ top: r.top - 4, left: r.left - 4, width: r.width + 8, height: r.height + 8 });
      setPos(placeCard({ top: r.top, bottom: r.bottom, left: r.left }, { width: card.width, height: card.height }, { width: window.innerWidth, height: window.innerHeight }));
    };
    el.scrollIntoView({ block: 'nearest' });
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [i, step.target]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);

  const go = (dir) => {
    const k = nextAvailable(TOUR_STEPS, i + dir, dir, find);
    if (k < 0) {
      if (dir > 0) onDone();
      return;
    }
    setI(k);
  };
  const last = nextAvailable(TOUR_STEPS, i + 1, 1, find) < 0;

  return (
    <div className="tour-layer" role="dialog" aria-modal="true" aria-label={t('新手引导')}>
      {rect && <div className="tour-hole" style={rect} />}
      <div className="tour-card" ref={cardRef} style={{ top: pos.top, left: pos.left }} data-step={i}>
        <div className="tour-title">{t(step.title)}</div>
        <div className="tour-body">{t(step.body)}</div>
        <div className="tour-foot">
          <button className="btn sm tour-skip" onClick={onDone}>{t('跳过')}</button>
          <span className="tour-gap" />
          {i > 0 && <button className="btn sm tour-prev" onClick={() => go(-1)}>{t('上一步')}</button>}
          <button className="btn sm primary tour-next" autoFocus onClick={() => go(1)}>{last ? t('完成') : t('下一步')}</button>
        </div>
      </div>
    </div>
  );
}
