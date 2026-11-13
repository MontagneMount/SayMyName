/** 2.1.4 A/B 对比播放：真正出声的部分（原声走全局播放器，我的录音走 Web Audio） */
import * as player from './player.js';
import { playSeg, refSource } from './playActions.js';
import { leadingSilence } from './abPlayer.js';

let ac = null;
const audioCtx = () => (ac = ac || new AudioContext());
const decoded = new Map(); // url → { buffer, lead }
let active = []; // 正在播的 AudioBufferSourceNode

async function decodeMine(url) {
  if (decoded.has(url)) return decoded.get(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error('读不到录音文件');
  const buffer = await audioCtx().decodeAudioData(await res.arrayBuffer());
  const item = { buffer, lead: leadingSilence(buffer.getChannelData(0), buffer.sampleRate) };
  if (decoded.size > 20) decoded.clear();
  decoded.set(url, item);
  return item;
}

function playBuffer({ buffer, lead }, { pan = 0, gain = 1, onEnd }) {
  const ctx = audioCtx();
  if (ctx.state === 'suspended') ctx.resume();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const g = ctx.createGain();
  g.gain.value = gain;
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  src.connect(g).connect(p).connect(ctx.destination);
  src.onended = () => {
    active = active.filter((x) => x !== src);
    if (onEnd) onEnd();
  };
  active.push(src);
  src.start(0, Math.min(lead, Math.max(0, buffer.duration - 0.1)));
}

function stopBuffers() {
  const list = active;
  active = [];
  for (const s of list) {
    s.onended = null;
    try {
      s.stop();
    } catch (_) {}
  }
}

/**
 * @param {{index:number, mineUrl:string, balance:number}} p balance 0–1：叠加时我的录音所占音量（0.5 一样大）
 */
export function createAbPlayers({ index, mineUrl, balance = 0.5 }) {
  const b = Math.max(0, Math.min(1, Number(balance)));
  return {
    ref: (onEnd) => playSeg(index, { onEnd }),
    mine: async (onEnd) => playBuffer(await decodeMine(mineUrl), { onEnd }),
    both: async (onEnd) => {
      const mine = await decodeMine(mineUrl);
      const ref = await refSource(index);
      let left = 2;
      const one = () => --left === 0 && onEnd();
      await player.play({ ...ref, volume: Math.min(1, 2 * (1 - b)), onEnd: one, onError: one });
      playBuffer(mine, { pan: 0.6, gain: Math.min(1, 2 * b), onEnd: one });
    },
    stop: () => {
      player.stop();
      stopBuffers();
    },
  };
}
