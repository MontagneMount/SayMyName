import React from 'react';
import MinimalPairs from './pron/MinimalPairs.jsx';

/** 发音练习页（规划 1.3.x）：目前有最小对立词对（1.3.2）；音标教学（1.3.1）等素材到位后加 */
export default function PronunciationView() {
  return (
    <div className="stats-wrap pron-wrap">
      <div className="stats-head">
        <h2>发音练习 · 最小对立词对</h2>
      </div>
      <MinimalPairs />
    </div>
  );
}
