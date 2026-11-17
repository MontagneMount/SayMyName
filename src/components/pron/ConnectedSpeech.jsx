/** 1.3.3 连读、弱读、失爆、闪音、语调专项：每种现象 10 句示范，带发音标注；可以试听，也可以一键导入成素材跟读 */
import React, { useEffect, useState } from 'react';
import AccentTag from '../AccentTag.jsx';
import { useStore } from '../../store.js';
import * as player from '../../lib/player.js';
import ProsodyText from '../ProsodyText.jsx';
import { IconPlay } from '../Icons.jsx';
import data from '../../../content/phonics/connected-speech.json';
import { t as tr } from '../../i18n/index.js';
import { getPlatform } from '../../platform/index.js';

export default function ConnectedSpeech() {
  const [key, setKey] = useState(data.groups[0].key);
  const [pros, setPros] = useState([]);
  const group = data.groups.find((g) => g.key === key) || data.groups[0];
  const settings = useStore((s) => s.settings);

  useEffect(() => {
    let alive = true;
    getPlatform()
      .prosodyAnnotate(group.sentences)
      .then((r) => alive && setPros(r || []))
      .catch(() => setPros([]));
    return () => {
      alive = false;
    };
  }, [key]);

  async function play(text) {
    try {
      const v =
        settings && settings.voice && settings.voice !== 'original'
          ? settings.voice
          : (settings && settings.lastVoice) || 'en-GB-SoniaNeural';
      const r = await getPlatform().ttsOne({ text, voice: v, rate: (settings && settings.rate) || 1 });
      player.play({ src: getPlatform().mediaUrl(r.file), start: 0, rate: 1 });
    } catch (e) {
      useStore.getState().notify(e.message || tr('配音生成失败（检查网络）'), 'error');
    }
  }

  function importAll() {
    useStore.getState().importText(group.sentences.join('\n'), tr('{a}专项练习', { a: group.title }));
  }

  return (
    <div className="cs-wrap">
      <div className="cs-groups">
        {data.groups.map((g) => (
          <button
            key={g.key}
            className={`mode-btn cs-group ${g.key === key ? 'on' : ''}`}
            data-key={g.key}
            onClick={() => setKey(g.key)}
          >
            {g.title}
          </button>
        ))}
        <button
          className="btn sm primary cs-import"
          onClick={importAll}
          title={tr('把这 10 句导入成素材，在学习跟读页逐句跟读评分')}
        >
          {tr('导入这组跟读')}
        </button>
      </div>
      <div className="cs-tip">{group.tip}</div>
      <div className="cs-list">
        {group.sentences.map((s, i) => (
          <div className="cs-row" key={s}>
            <button className="iconb cs-play" title={tr('试听')} onClick={() => play(s)}>
              <IconPlay size={13} />
            </button>
            <div className="cs-text">{pros[i] ? <ProsodyText pros={pros[i]} /> : s}</div>
          </div>
        ))}
      </div>
      <div className="cs-legend">
        <span className="pros">
          <span className="pw-stress">{tr('重读')}</span>
        </span>
        <span className="pros">
          <span className="pw-weak">{tr('弱读')}</span>
        </span>
        <span className="pros">
          连<span className="pw-link"> </span>读
        </span>
        <span className="pros">
          失<s className="pw-elide">{tr('爆')}</s>
        </span>
        <span className="pros">
          <span className="pw-flap">{tr('闪音')}</span>
        </span>
        <span className="pros">
          {tr('升降调')}
          <span className="pw-tone">↗↘</span>
        </span>
        <AccentTag kind="rules" />
        <span className="cs-note">{tr('规则生成的提示性标注，按美式音标；实际语流会更灵活。')}</span>
      </div>
    </div>
  );
}
