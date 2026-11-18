import React, { useEffect, useRef, useState } from 'react';
import AccentTag from '../AccentTag.jsx';
import { useStore } from '../../store.js';
import { parseAiError } from '../../lib/ai.js';
import { Recorder } from '../../lib/recorder.js';
import * as player from '../../lib/player.js';
import { IconMic, IconPlay, IconStop } from '../Icons.jsx';
import { pickQuestion, judgeHeard, summarize } from '../../lib/minimalPairs.js';
import data from '../../../content/phonics/minimal-pairs.json';
import { t as tr } from '../../i18n/index.js';
import { getPlatform } from '../../platform/index.js';

const VOICE = 'en-US-JennyNeural'; // 音标按美式（CMUdict），示范也用美音

/** 最小对立词对练习（规划 1.3.2）：辨音题（听音选词）和发音题（载体句识别判定，参考） */
export default function MinimalPairs() {
  const notify = useStore((s) => s.notify);
  const [gid, setGid] = useState(data.groups[0].id);
  const [mode, setMode] = useState('listen'); // listen | speak
  const [q, setQ] = useState(null);
  const [answer, setAnswer] = useState(null); // 辨音：选了哪个；发音：{ verdict, heard }
  const [rec, setRec] = useState('idle');
  const [log, setLog] = useState([]);
  const recRef = useRef(null);
  const group = data.groups.find((g) => g.id === gid);

  async function say(text) {
    try {
      const a = await getPlatform().ttsOne({ text, voice: VOICE });
      player.play({ src: getPlatform().mediaUrl(a.file) });
    } catch (e) {
      notify(tr('配音失败：') + ((e && e.message) || e), 'error');
    }
  }

  function next(autoPlay = true) {
    const nq = pickQuestion(group, Math.random, q && q.pair);
    setQ(nq);
    setAnswer(null);
    if (autoPlay && mode === 'listen') say(nq.word);
  }

  useEffect(() => {
    setQ(null);
    setAnswer(null);
    const nq = pickQuestion(group);
    setQ(nq);
  }, [gid, mode]);

  function choose(word) {
    if (answer) return;
    const right = word === q.word;
    setAnswer({ chosen: word, right });
    record(right);
  }

  // 本页统计 + 写进学习统计（activity 日志 pron.drill）
  function record(right) {
    setLog((l) => [...l, { group: gid, mode, right }]);
    getPlatform()
      .activityLog({ type: 'pron.drill', group: gid, mode, right })
      .catch(() => {});
  }

  async function toggleRec() {
    if (rec === 'recognizing') return;
    if (rec === 'recording') {
      const r = recRef.current;
      recRef.current = null;
      const out = r ? await r.stop() : null;
      if (!out || out.duration < 0.4) {
        setRec('idle');
        notify(tr('录音太短了'), 'error');
        return;
      }
      setRec('recognizing');
      try {
        const res = await getPlatform().pronPair({
          reqId: `mp-${Date.now()}`,
          bytes: new Uint8Array(out.buffer),
          mime: out.mime,
          word: q.word,
          other: q.other,
        });
        const asrVerdict = judgeHeard(res.heard, q.word, q.other);
        // 打开了音素级评分时以音素模型为准（不受识别「脑补」影响），否则看识别结果
        const verdict = res.gop ? res.gop.verdict : asrVerdict;
        setAnswer({ verdict, heard: res.heard, asrVerdict, gop: res.gop, gopError: res.gopError });
        record(verdict === 'ok');
      } catch (e) {
        notify(tr('识别失败：') + parseAiError(e).message, 'error');
      }
      setRec('idle');
      return;
    }
    const r = new Recorder();
    recRef.current = r;
    try {
      await r.start();
      setRec('recording');
      setAnswer(null);
    } catch (e) {
      recRef.current = null;
      notify(tr('无法使用麦克风：') + ((e && e.message) || e), 'error');
    }
  }

  const stats = summarize(log.filter((x) => x.group === gid));
  const mine = stats[0];
  const weakest = summarize(log).filter((s) => s.total >= 3 && s.rate < 80)[0];

  return (
    <div className="mp-wrap">
      <div className="mp-groups" role="listbox" aria-label={tr('对比组')}>
        {data.groups.map((g) => (
          <button
            key={g.id}
            role="option"
            aria-selected={g.id === gid}
            className={`mp-group ${g.id === gid ? 'on' : ''}`}
            data-id={g.id}
            onClick={() => setGid(g.id)}
          >
            <span className="mp-group-ipa">
              {g.ipaA} {g.b ? `– ${g.ipaB}` : ''}
            </span>
            <span className="mp-group-title">{g.title}</span>
          </button>
        ))}
      </div>
      <div className="ai-card mp-main">
        <div className="mp-head">
          <div>
            <div className="corr-title mp-title">
              {group.title} <AccentTag kind="demo" />
            </div>
            <div className="mp-tip">{group.tip}</div>
          </div>
          <div className="mode-switch mp-modes" role="tablist" aria-label={tr('练习方式')}>
            {[
              ['listen', tr('辨音')],
              ['speak', tr('发音')],
            ].map(([k, label]) => (
              <button
                key={k}
                role="tab"
                aria-selected={mode === k}
                className={`mode-btn ${mode === k ? 'on' : ''}`}
                onClick={() => setMode(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {q && mode === 'listen' && (
          <div className="mp-q" data-mode="listen">
            <div className="mp-prompt">{tr('听一听，是哪个词？')}</div>
            <button className="btn mp-play" onClick={() => say(q.word)}>
              <IconPlay size={13} /> {tr('播放')}
            </button>
            <div className="mp-choices">
              {[q.pair.a, q.pair.b].map((w) => {
                const zh = w === q.pair.a ? q.pair.zhA : q.pair.zhB;
                const cls = answer ? (w === q.word ? 'right' : w === answer.chosen ? 'wrong' : '') : '';
                return (
                  <button
                    key={w}
                    className={`mp-choice ${cls}`}
                    data-word={w}
                    onClick={() => choose(w)}
                    disabled={!!answer}
                  >
                    <span className="mp-word">{w}</span>
                    <span className="mp-zh">{zh}</span>
                  </button>
                );
              })}
            </div>
            {answer && (
              <div className={`mp-result ${answer.right ? 'ok' : 'bad'}`}>
                {answer.right ? tr('答对了！') : tr('不对，读的是 {a}', { a: q.word })}
                <button className="btn sm" onClick={() => say(q.other)}>
                  {tr('听 {a}', { a: q.other })}
                </button>
                <button className="btn primary sm mp-next" onClick={() => next()}>
                  {tr('下一题')}
                </button>
              </div>
            )}
          </div>
        )}

        {q && mode === 'speak' && (
          <div className="mp-q" data-mode="speak">
            <div className="mp-prompt">{tr('用英文读出这句（目标词放在句子里识别更准）：')}</div>
            <div className="mp-carrier">
              Say <b className="mp-target">{q.word}</b> again.
            </div>
            <div className="mp-zh-line">
              {q.word}：{q.word === q.pair.a ? q.pair.zhA : q.pair.zhB} ｜ {tr('对比词')} {q.other}
            </div>
            <div className="exam-actions">
              <button className="btn" onClick={() => say(`Say ${q.word} again.`)}>
                <IconPlay size={13} /> {tr('听示范')}
              </button>
              <button
                className={`btn primary mp-rec ${rec === 'recording' ? 'on' : ''}`}
                onClick={toggleRec}
                disabled={rec === 'recognizing'}
              >
                {rec === 'recording' ? <IconStop size={13} /> : <IconMic size={13} />}
                {rec === 'recording' ? tr('停止') : rec === 'recognizing' ? tr('识别中…') : tr('录音')}
              </button>
              <button className="btn mp-next" onClick={() => next(false)} disabled={rec !== 'idle'}>
                {tr('换一个')}
              </button>
            </div>
            {answer && (
              <div className={`mp-result ${answer.verdict === 'ok' ? 'ok' : 'bad'}`}>
                {answer.gop
                  ? answer.verdict === 'ok'
                    ? tr('听起来是 {a}，读得不错', { a: q.word })
                    : answer.verdict === 'other'
                      ? tr('听起来更像对立词 {a}，注意：{b}', { a: q.other, b: group.tip })
                      : tr('{a} 和 {b} 分不太出来，再读一次试试', { a: q.word, b: q.other })
                  : answer.verdict === 'ok'
                    ? tr('识别成了 {a}，读得不错', { a: q.word })
                    : answer.verdict === 'other'
                      ? tr('被识别成了对立词 {a}，注意：{b}', { a: q.other, b: group.tip })
                      : tr('没识别出目标词，再读一次试试')}
                <span className="mp-heard">（识别结果：{answer.heard || tr('空')}）</span>
              </div>
            )}
            {answer && answer.gop && (
              <div className="mp-gop">
                <span className="mp-gop-title">{tr('音素评分（实验）：')}</span>
                {tr('{a} {b} 分 ｜ {c} {d} 分', {
                  a: q.word,
                  b: answer.gop.target ?? '—',
                  c: q.other,
                  d: answer.gop.other ?? '—',
                })}
                <span className="phoneme-phones mp-gop-phones">
                  {answer.gop.phones.map((p, j) => (
                    <span
                      key={j}
                      className={`ph ph-${p.level}`}
                      title={p.heard ? tr('听起来像 /{a}/', { a: p.heard }) : ''}
                    >
                      {p.ipa}
                    </span>
                  ))}
                </span>
              </div>
            )}
            {answer && answer.gopError && (
              <div className="phoneme-error">{tr('音素评分没做成：{a}', { a: answer.gopError })}</div>
            )}
            <div className="mp-note">
              {tr(
                tr(
                  '判定基于语音识别，只作参考；打开「设置 → 音素级评分（实验）」后改用音素模型直接比较目标词和对立词。',
                ),
              )}
            </div>
          </div>
        )}

        <div className="mp-stats">
          {mine ? tr('本组 {a}/{b}（{c}%）', { a: mine.right, b: mine.total, c: mine.rate }) : tr('本组还没练')}
          {weakest && weakest.group !== gid
            ? tr(' ｜ 最需要练：{a}（{b}%）', {
                a: data.groups.find((g) => g.id === weakest.group).title,
                b: weakest.rate,
              })
            : ''}
        </div>
      </div>
    </div>
  );
}
