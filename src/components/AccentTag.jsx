/** Q23 / Q32 / Q56：音标、示范和发音规则都是美式（CMUdict + 美音），在用到的地方明确标出口音 */
import React from 'react';
import { useT } from '../i18n/index.js';

export const ACCENT_TEXT = {
  ipa: ['美式音标', '音标来自 CMUdict（美式），英式发音的元音、r 音会不一样'],
  demo: ['美式示范', '示范用美音 Jenny 朗读，音标按美式（CMUdict）'],
  rules: ['美式规则', '连读、弱读、闪音按美式规则标注；英式口音不含闪音，可以忽略'],
};

export default function AccentTag({ kind = 'ipa' }) {
  const tr = useT();
  const [label, tip] = ACCENT_TEXT[kind] || ACCENT_TEXT.ipa;
  return (
    <span className={`accent-tag accent-${kind}`} title={tr(tip)}>
      {tr(label)}
    </span>
  );
}
