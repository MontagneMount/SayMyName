import { useStore } from '../store.js';
import { useT } from '../i18n/index.js';
import React, { useEffect, useState } from 'react';
import { IconClose } from './Icons.jsx';
import BRAND from '../brand.js';
import { getPlatform } from '../platform/index.js';

export const APP_AUTHOR = BRAND.author;
export const APP_MAIL = BRAND.mail;

export default function AboutModal({ onClose }) {
  const t = useT();
  const [info, setInfo] = useState(null);

  useEffect(() => {
    getPlatform().info().then(setInfo).catch(() => {});
  }, []);

  const up = BRAND.upstream || {};

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal about-modal" onClick={(e) => e.stopPropagation()}>
        <div className="about-head">
          <div className="about-mark">{BRAND.mark}</div>
          <div>
            <div className="about-name">{BRAND.name}</div>
            <div className="about-tag">{BRAND.taglineLong || BRAND.tagline}</div>
          </div>
          <button className="icon-btn about-close" title={t('关闭')} aria-label={t('关闭')} onClick={onClose}><IconClose size={15} /></button>
        </div>

        <div className="about-meta">
          <div className="about-row"><span>{t('版本')}</span><b>{info ? `V${info.version}` : '…'}</b></div>
          <div className="about-row"><span>Author</span><b>{APP_AUTHOR}</b></div>
          <div className="about-row"><span>{t('反馈Mail')}</span><b>{APP_MAIL}</b></div>
          {info && <div className="about-row"><span>{t('数据目录')}</span><b className="about-path">{info.dataDir}</b></div>}
        </div>

        <div className="about-meta about-credits">
          <div className="about-row"><span>{t('致谢')}</span><b>基于 {up.name}（作者 {up.author}）二次开发</b></div>
          <div className="about-row"><span>{t('原项目')}</span><b className="about-path">{up.repo}</b></div>
          <div className="about-row"><span>{t('许可')}</span><b>{up.license} · {up.copyright}</b></div>
        </div>

        <div className="modal-foot">
          <span className="modal-tip">{t('遇到问题可以直接发邮件，附上截图更容易定位')}</span>
          <button className="btn tour-again" onClick={() => { onClose(); useStore.getState().startTour(); }}>{t('重新查看新手引导')}</button>
          <button className="btn primary" onClick={onClose}>{t('知道了')}</button>
        </div>
      </div>
    </div>
  );
}
