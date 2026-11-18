import React, { useEffect, useState } from 'react';
import { IconPlay, IconMic, IconNext } from './Icons.jsx';
import { applyTheme } from '../lib/theme.js';
import { t as tr, setLang } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

const api = getPlatform();

/** 2.6.1 迷你窗：始终置顶的小悬浮窗，显示当前句和上一句 / 播放 / 跟读 / 下一句；控制都转发给主窗口执行 */
export default function MiniView() {
  const [st, setSt] = useState(null);
  const [opacity, setOpacity] = useState(0.95);
  const [, setUiLang] = useState(null); // 2.6.4 迷你窗也跟随界面语言
  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        applyTheme(s);
        setUiLang(setLang(s.uiLang));
        setOpacity(s.miniOpacity || 0.95);
      })
      .catch(() => {});
    api
      .miniGet()
      .then((x) => x && setSt(x))
      .catch(() => {});
    document.body.classList.add('mini-body');
    return api.onMiniState((x) => {
      setSt(x);
      if (x && x.theme) document.documentElement.setAttribute('data-theme', x.theme);
    });
  }, []);
  const cmd = (c) => api.miniCommand(c);
  return (
    <div className="mini">
      <div className="mini-drag">
        <span className="mini-pos">{st && st.total ? `${st.idx + 1} / ${st.total}` : ''}</span>
        <span className="mini-title">{st ? st.title : tr('打开一篇素材后这里显示当前句')}</span>
        <input
          className="mini-opacity"
          type="range"
          min={40}
          max={100}
          value={Math.round(opacity * 100)}
          title={tr('不透明度')}
          onChange={(e) => {
            const v = Number(e.target.value) / 100;
            setOpacity(v);
            api.miniOpacity(v);
          }}
        />
        <button className="mini-x" title={tr('回到主窗口')} onClick={() => cmd('main')}>
          ⤢
        </button>
        <button className="mini-x" title={tr('关闭迷你窗')} onClick={() => cmd('close')}>
          ×
        </button>
      </div>
      <div className="mini-body-row">
        <div className="mini-text">
          <div className="mini-en">{st ? st.en : ''}</div>
          <div className="mini-zh">{st ? st.zh : ''}</div>
        </div>
        <div className="mini-btns">
          <button className="mini-btn mini-prev" title={tr('上一句')} onClick={() => cmd('prev')}>
            <span style={{ display: 'inline-flex', transform: 'scaleX(-1)' }}>
              <IconNext size={14} />
            </span>
          </button>
          <button className="mini-btn mini-play primary" title={tr('播放当前句')} onClick={() => cmd('play')}>
            <IconPlay size={14} />
          </button>
          <button
            className={`mini-btn mini-rec ${st && st.recording ? 'on' : ''}`}
            title={tr('开始 / 停止跟读')}
            onClick={() => cmd('record')}
          >
            <IconMic size={14} />
          </button>
          <button className="mini-btn mini-next" title={tr('下一句')} onClick={() => cmd('next')}>
            <IconNext size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
