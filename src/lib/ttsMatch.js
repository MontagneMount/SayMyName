// 一句已有的配音能不能直接用：音色一致才行。
// 素材包里的预录配音（比如新手示范用开源 Piper 合成的）会写 ttsStandIn = 它顶替的音色：
// 用户还在用这个音色（默认音色）时直接播预录的，不联网也能播；换了别的音色就重新合成。
export function segVoiceMatches(seg, voice) {
  if (!seg || !voice) return false;
  if (seg.ttsVoice && seg.ttsVoice === voice) return true;
  return !!seg.ttsStandIn && seg.ttsStandIn === voice;
}
