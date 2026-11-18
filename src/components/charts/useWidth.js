import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 量容器的实际宽度，让 SVG 图表按真实像素画，文字不会被拉伸。
 * 返回回调 ref：容器元素换了（空状态 ↔ 图表）也会重新观察。
 */
export default function useWidth(fallback = 320) {
  const [w, setW] = useState(fallback);
  const ro = useRef(null);
  const ref = useCallback((el) => {
    if (ro.current) ro.current.disconnect();
    ro.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    ro.current = new ResizeObserver((entries) => {
      const cw = Math.round(entries[0].contentRect.width);
      if (cw > 40) setW(cw);
    });
    ro.current.observe(el);
  }, []);
  useEffect(() => () => ro.current && ro.current.disconnect(), []);
  return [ref, w];
}
