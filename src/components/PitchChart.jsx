import React, { useEffect, useRef, useState } from 'react';
import { refSource } from '../lib/playActions.js';
import { comparePitch } from '../lib/pitchCompare.js';
import { t as tr } from '../i18n/index.js';
import { useStore } from '../store.js';
import { estimateWordBounds } from '../lib/wordBounds.js';

const SR = 16000; // 解码时直接重采样到 16 kHz，YIN 计算量小
const MAX_REF_SECONDS = 20 * 60; // 原声文件太长就不整段解码

let ctx = null;
const audioCtx = () => (ctx = ctx || new AudioContext({ sampleRate: SR }));

async function decode(url, { start = 0, end = null } = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('读不到音频文件');
  const buf = await audioCtx().decodeAudioData(await res.arrayBuffer());
  if (buf.duration > MAX_REF_SECONDS) throw new Error('原声文件太长，暂不支持');
  const data = buf.getChannelData(0);
  const from = Math.max(0, Math.floor(start * buf.sampleRate));
  const to = end != null ? Math.min(data.length, Math.ceil(end * buf.sampleRate)) : data.length;
  return { samples: data.slice(from, to), sampleRate: buf.sampleRate };
}

function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function draw(canvas, r, bounds = []) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 300;
  const h = canvas.clientHeight || 120;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  g.clearRect(0, 0, w, h);
  const n = r.ref.length;
  const X = (i) => (i / Math.max(1, n - 1)) * (w - 8) + 4;
  const RANGE = 8; // ±8 个半音
  const Y = (v) => h / 2 - (Math.max(-RANGE, Math.min(RANGE, v)) / RANGE) * (h / 2 - 8);
  // 差异最大的区间
  if (r.worst) {
    g.fillStyle = cssVar('--red-soft', '#fdeaea');
    g.fillRect(X(r.worst.from), 0, X(r.worst.to) - X(r.worst.from), h);
  }
  // 0 线（说话人中位音高）
  g.strokeStyle = cssVar('--line', '#e5eaeb');
  g.lineWidth = 1;
  g.setLineDash([3, 3]);
  g.beginPath();
  g.moveTo(0, Y(0));
  g.lineTo(w, Y(0));
  g.stroke();
  g.setLineDash([]);
  const line = (ys, color, width) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineJoin = 'round';
    g.beginPath();
    let pen = false;
    ys.forEach((v, i) => {
      if (v == null) {
        pen = false;
        return;
      }
      if (!pen) g.moveTo(X(i), Y(v));
      else g.lineTo(X(i), Y(v));
      pen = true;
    });
    g.stroke();
  };
  // Q39 / Q42：估算的词边界（虚线 + 底部词），没有词级时间戳
  if (bounds.length > 1) {
    g.strokeStyle = cssVar('--ink-3', '#8a9a9e');
    g.fillStyle = cssVar('--ink-3', '#8a9a9e');
    g.lineWidth = 1;
    g.setLineDash([2, 4]);
    g.font = '10px sans-serif';
    g.textBaseline = 'bottom';
    bounds.forEach((b, i) => {
      if (i > 0) {
        g.beginPath();
        g.moveTo(X(b.from), 0);
        g.lineTo(X(b.from), h);
        g.stroke();
      }
      const room = X(b.to) - X(b.from) - 4;
      if (room >= g.measureText(b.word).width) g.fillText(b.word, X(b.from) + 2, h - 1);
    });
    g.setLineDash([]);
  }
  line(r.ref, cssVar('--accent', '#0f766e'), 2.5);
  line(r.mine, cssVar('--amber', '#b45309'), 2);
}

/** 2.1.2 音高对比图：点开才解码和计算（每句大约几十毫秒到一两百毫秒） */
export default function PitchChart({ index, mineUrl }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ loading: false, result: null, error: '' });
  const canvasRef = useRef(null);
  const text = useStore((s) => (s.doc && s.doc.segments[index] ? s.doc.segments[index].text : ''));

  useEffect(() => {
    setOpen(false);
    setState({ loading: false, result: null, error: '' });
  }, [index, mineUrl]);

  async function run() {
    setState({ loading: true, result: null, error: '' });
    try {
      const ref = await refSource(index);
      const a = await decode(ref.src, { start: ref.start || 0, end: ref.end });
      // 界面自检用：没有真人录音时用同一段配音当「我的」，走完整条解码 → 估音高 → 对齐 → 画图流程
      const b = await decode(window.__pitchMineOverride || mineUrl);
      const result = comparePitch(a.samples, b.samples, a.sampleRate);
      if (!result.ok) setState({ loading: false, result: null, error: result.reason });
      else setState({ loading: false, result, error: '' });
    } catch (e) {
      setState({ loading: false, result: null, error: (e && e.message) || String(e) });
    }
  }

  useEffect(() => {
    if (state.result && canvasRef.current)
      draw(canvasRef.current, state.result, estimateWordBounds(text, state.result.ref.length));
  }, [state.result, text]);

  if (!mineUrl) return null;
  return (
    <div className="pitch-block">
      <button
        className="pitch-toggle"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next && !state.result && !state.loading) run();
        }}
      >
        {open ? '▾' : '▸'} {tr('音高对比（语调）')}
      </button>
      {open && (
        <div className="pitch-body">
          {state.loading && <div className="pitch-note">{tr('正在分析音高…')}</div>}
          {state.error && <div className="pitch-error">{tr('没画出来：{a}', { a: tr(state.error) })}</div>}
          {state.result && (
            <>
              <div className="pitch-legend">
                <span className="pitch-key ref">{tr('原声')}</span>
                <span className="pitch-key mine">{tr('我的')}</span>
                {state.result.worst ? <span className="pitch-key worst">{tr('差异最大')}</span> : null}
                {estimateWordBounds(text, state.result.ref.length).length ? (
                  <span
                    className="pitch-key est"
                    title={tr('跟读录音没有词级时间戳，词边界按字母数比例估算，可能差一两个词')}
                  >
                    {tr('词边界（估算）')}
                  </span>
                ) : null}
              </div>
              <canvas ref={canvasRef} className="pitch-canvas" />
              <div className="pitch-msg">{state.result.message}</div>
              <div className="pitch-note">
                {tr('按半音画、各自减去自己的平均音高（男女声可以直接比）；时间轴按能量对齐。')}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
