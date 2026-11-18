import React, { useState } from 'react';
import MinimalPairs from './pron/MinimalPairs.jsx';
import ConnectedSpeech from './pron/ConnectedSpeech.jsx';
import { t as tr } from '../i18n/index.js';

/** 发音练习页（规划 1.3.x）：最小对立词对（1.3.2）、连读弱读专项（1.3.3）；音标教学（1.3.1）等素材到位后加 */
export default function PronunciationView() {
  const [tab, setTab] = useState('pairs');
  return (
    <div className="stats-wrap pron-wrap">
      <div className="stats-head">
        <h2>
          {tr('发音练习')} · {tab === 'pairs' ? tr('最小对立词对') : tr('连读弱读')}
        </h2>
        <div className="mode-switch pron-tabs">
          <button className={`mode-btn ${tab === 'pairs' ? 'on' : ''}`} onClick={() => setTab('pairs')}>
            {tr('最小对立词对')}
          </button>
          <button className={`mode-btn pron-tab-cs ${tab === 'cs' ? 'on' : ''}`} onClick={() => setTab('cs')}>
            {tr('连读弱读')}
          </button>
        </div>
      </div>
      {tab === 'pairs' ? <MinimalPairs /> : <ConnectedSpeech />}
    </div>
  );
}
