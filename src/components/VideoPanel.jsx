/** 2.5.2 原视频画面：可折叠、可画中画；点句子跳到对应画面，播原声时画面和声音一起走（单句循环也跟着循环） */
import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.js';
import * as player from '../lib/player.js';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

export default function VideoPanel({ doc }) {
  const ref = useRef(null);
  const settings = useStore((s) => s.settings);
  const currentIdx = useStore((s) => s.currentIdx);
  const collapsed = !!(settings && settings.videoCollapsed);
  const [err, setErr] = useState('');
  const src = doc && doc.videoPath ? getPlatform().mediaUrl(doc.videoPath) : '';

  useEffect(() => {
    const v = ref.current;
    if (!v || !src || collapsed) { player.setVideo(null); return undefined; }
    player.setVideo(v, src);
    return () => player.setVideo(null);
  }, [src, collapsed]);

  // 不在播放时，选中句子就把画面停到这一句开头
  useEffect(() => {
    const v = ref.current;
    const seg = doc && doc.segments && doc.segments[currentIdx];
    if (!v || !seg || collapsed || !v.paused) return;
    try { v.currentTime = seg.start || 0; } catch (_) {}
  }, [currentIdx, doc && doc.id, collapsed]);

  if (!src) return null;
  const toggle = () => useStore.getState().patchSettings({ videoCollapsed: !collapsed });
  async function pip() {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (ref.current) await ref.current.requestPictureInPicture();
    } catch (e) {
      setErr(tr('画中画打不开：') + (e.message || e));
    }
  }
  return (
    <div className={`video-panel ${collapsed ? 'collapsed' : ''}`}>
      <div className="video-bar">
        <span className="video-title">{tr('原视频画面')}</span>
        {!collapsed && <button className="btn sm video-pip" onClick={pip} title={tr('小窗悬浮播放（画中画）')}>{tr('画中画')}</button>}
        <button className="btn sm video-toggle" onClick={toggle}>{collapsed ? tr('展开') : tr('收起')}</button>
      </div>
      {!collapsed && (
        <video
          ref={ref}
          className="video-el"
          src={src}
          preload="auto"
          playsInline
          onError={() => setErr(tr('视频播放失败（格式不支持或文件丢失），声音仍然可以用'))}
          onLoadedData={() => setErr('')}
        />
      )}
      {err && <div className="video-err">{err}</div>}
    </div>
  );
}
