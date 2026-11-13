/** 2.4.5 自动弹出的周报 / 月报：周期里没有学习记录时直接关闭（并记为已弹过） */
import React, { useState } from 'react';
import ReportCard from './ReportCard.jsx';
import { useStore } from '../../store.js';
import { t as tr } from '../../i18n/index.js';

export default function ReportModal({ kind = 'week', onClose }) {
  const [shown, setShown] = useState(false);
  const setView = useStore((s) => s.setView);
  return (
    <div className="modal-mask report-mask" style={shown ? null : { visibility: 'hidden' }} onClick={onClose}>
      <div className="modal report-modal" onClick={(e) => e.stopPropagation()}>
        <ReportCard
          initialKind={kind}
          onLoaded={(r) => {
            if (r.empty) onClose();
            else setShown(true);
          }}
        />
        <div className="modal-foot">
          <span className="modal-tip">{tr('每周一弹出上周周报、每月 1 号弹出上月月报；可以在设置里关掉。')}</span>
          <button
            className="btn report-stats"
            onClick={() => {
              onClose();
              setView('stats');
            }}
          >
            {tr('看完整统计')}
          </button>
          <button className="btn primary report-close" onClick={onClose}>
            {tr('知道了')}
          </button>
        </div>
      </div>
    </div>
  );
}
