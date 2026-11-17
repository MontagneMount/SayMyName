import React from 'react';
import AccentTag from './AccentTag.jsx';
import { scoreColor } from '../lib/utils.js';
import PitchChart from './PitchChart.jsx';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';

export default function ScoreCard({ result, index = null }) {
  if (!result) return null;
  const {
    score,
    grade,
    stars,
    breakdown,
    stats,
    suggestions,
    issues,
    heard,
    words,
    phoneTips,
    phonemes,
    phonemeError,
    pace,
  } = result;
  const color = scoreColor(score);

  return (
    <div className="score-card">
      <div className="score-top">
        <div className="score-ring" style={{ '--ring': score, '--ring-color': color }}>
          <span className="score-num">{score}</span>
        </div>
        <div className="score-info">
          <div className="score-grade" style={{ color }}>
            {grade}
          </div>
          <div className="score-stars">
            {'★'.repeat(stars)}
            {'☆'.repeat(5 - stars)}
          </div>
          <div className="score-note">
            {stats.cpm != null
              ? tr('用时 {a}s · 参考 {b}s · 语速 {c} 字/分', { a: stats.duration, b: stats.expected, c: stats.cpm })
              : tr('用时 {a}s · 参考 {b}s · 语速 {c} wpm', { a: stats.duration, b: stats.expected, c: stats.wpm })}
          </div>
        </div>
      </div>

      <div className="bar-row">
        <span className="bar-label">{tr('准确度')}</span>
        <div className="bar-track">
          <div
            className="bar-fill"
            style={{ width: `${breakdown.accuracy}%`, background: scoreColor(breakdown.accuracy) }}
          />
        </div>
        <span className="bar-val">{breakdown.accuracy}</span>
      </div>
      <div className="bar-row">
        <span className="bar-label">{tr('流利度')}</span>
        <div className="bar-track">
          <div
            className="bar-fill"
            style={{ width: `${breakdown.fluency}%`, background: scoreColor(breakdown.fluency) }}
          />
        </div>
        <span className="bar-val">{breakdown.fluency}</span>
      </div>
      <div className="bar-row">
        <span className="bar-label">{tr('音量')}</span>
        <div className="bar-track">
          <div
            className="bar-fill"
            style={{ width: `${breakdown.volume}%`, background: scoreColor(breakdown.volume) }}
          />
        </div>
        <span className="bar-val">{breakdown.volume}</span>
      </div>

      {words && words.length > 0 && (
        <div className="words-diff">
          {words.map((w, i) => {
            const ipa = w.ipa ? <span className="word-ipa">/{w.ipa}/</span> : null;
            if (w.type === 'match' || w.type === 'ok')
              return (
                <span key={i} className="word-chip ok">
                  {w.ref}
                  {ipa}
                </span>
              );
            if (w.type === 'sub') {
              const tip = tr('应读 {a}，识别为 {b}', { a: w.ref + (w.ipa ? ` /${w.ipa}/` : ''), b: w.hyp + (w.hypIpa ? ` /${w.hypIpa}/` : '') });
              return (
                <span key={i} className="word-chip wrong" title={tip}>
                  <span className="word-text">{w.ref}</span>
                  {ipa}
                </span>
              );
            }
            if (w.type === 'del')
              return (
                <span key={i} className="word-chip miss">
                  {w.ref}
                  {ipa}
                </span>
              );
            return (
              <span key={i} className="word-chip extra">
                {w.hyp}
              </span>
            );
          })}
        </div>
      )}

      {issues?.substitutions?.length > 0 && (
        <div className="heard-line">
          <b>{tr('读偏的词：')}</b>
          {issues.substitutions.map((s, i) => (
            <span key={i}>
              {tr('{a}（听成 {b}', { a: s.expected, b: s.heard })}
              {s.phones ? <span className="phone-issue">，{s.phones}</span> : null}）
              {i < issues.substitutions.length - 1 ? '，' : ''}
            </span>
          ))}
        </div>
      )}

      {phoneTips && phoneTips.length > 0 && (
        <ul className="phone-tips">
          {phoneTips.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      )}

      {pace && pace.words && pace.words.length > 1 && (
        <div className="pace-block">
          <div className="pace-head">
            <span className="pace-title">{tr('语速与停顿')}</span>
            {pace.estimated ? (
              <span className="pace-est" title={tr('跟读录音没有词级时间戳，停顿位置按有声时长和词长比例估算')}>
                {tr('位置为估算')}
              </span>
            ) : null}
            <span className="pace-wpm">
              {tr('你')} <b>{pace.wpm}</b> {pace.unit === 'cpm' ? tr('字/分') : tr('词/分')}
              {pace.refWpm ? (
                <>
                  {' '}
                  · {tr('参考')} <b>{pace.refWpm}</b> {pace.unit === 'cpm' ? tr('字/分') : tr('词/分')}
                </>
              ) : null}
              {pace.refWpm ? (
                <span className="pace-hint">
                  {pace.wpm > pace.refWpm * 1.2
                    ? tr('（偏快）')
                    : pace.wpm < pace.refWpm * 0.8
                      ? tr('（偏慢）')
                      : tr('（接近参考）')}
                </span>
              ) : null}
            </span>
          </div>
          <div className="pace-line">
            {pace.words.map((w, i) => {
              const p = pace.pauses.find((x) => x.after === i);
              return (
                <React.Fragment key={i}>
                  <span className="pace-word">{w}</span>
                  {p ? (
                    <span
                      className={`pace-mark ${p.kind}${pace.estimated ? ' est' : ''}`}
                      title={
                        pace.unit === 'cpm'
                          ? p.kind === 'ok'
                            ? tr('在标点或助词后停顿，合理')
                            : tr('停在了修饰语和后面的词之间，读的时候尽量连起来')
                          : p.kind === 'ok'
                            ? tr('在标点或意群边界停顿，合理')
                            : tr('停在了意群中间，读的时候尽量连起来')
                      }
                    >
                      {pace.estimated ? '≈' : '|'} {p.duration}s
                    </span>
                  ) : null}{' '}
                </React.Fragment>
              );
            })}
          </div>
          <div className="pace-note">
            {pace.pauses.length
              ? pace.unit === 'cpm'
                ? tr('停顿 {a} 处：合理 {b} 处，不太自然 {c} 处', { a: pace.pauses.length, b: pace.okCount, c: pace.badCount })
                : tr('停顿 {a} 处：合理 {b} 处，意群内部 {c} 处', { a: pace.pauses.length, b: pace.okCount, c: pace.badCount })
              : tr('中间没有明显停顿')}
            {pace.estimated && pace.pauses.length
              ? pace.unit === 'cpm'
                ? tr('（停顿位置按时长比例估算，可能差一个文节）')
                : tr('（停顿位置按时长比例估算，可能差一两个词）')
              : ''}
          </div>
        </div>
      )}

      {index != null && result.recording && result.recording.wavPath ? (
        <PitchChart index={index} mineUrl={getPlatform().mediaUrl(result.recording.wavPath)} />
      ) : null}

      {phonemes && phonemes.ok && (
        <div className="phoneme-block">
          <div className="phoneme-head">
            <b>{tr('音素评分（实验）')}</b>
            <AccentTag kind="ipa" />
            {phonemes.score != null && <span className="phoneme-total">{phonemes.score}</span>}
          </div>
          <div className="phoneme-words">
            {phonemes.words.map((w, i) => (
              <span
                key={i}
                className={`phoneme-word ${w.known ? '' : 'unknown'}`}
                title={w.known ? `${w.word}：${w.score ?? '—'} 分` : tr('词典里没有这个词，不评分')}
              >
                <span className="phoneme-word-text">{w.word}</span>
                <span className="phoneme-phones">
                  {w.phones.map((p, j) => (
                    <span
                      key={j}
                      className={`ph ph-${p.level}`}
                      title={
                        p.level === 'skip'
                          ? tr('/{a}/ 被吞掉了（不扣分）', { a: p.ipa })
                          : `/${p.ipa}/ ${p.score} 分${p.heard ? tr('，听起来像 /{a}/', { a: p.heard }) : ''}`
                      }
                    >
                      {p.ipa}
                    </span>
                  ))}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}
      {phonemeError && <div className="heard-line phoneme-error">{tr('音素评分没做成：{a}', { a: phonemeError })}</div>}

      <div className="heard-line">
        <b>{tr('系统听到：')}</b>
        {heard || tr('（没有识别到语音）')}
      </div>

      {suggestions && suggestions.length > 0 && (
        <ul className="sugg-list" style={{ marginTop: 12 }}>
          {suggestions.map((s, i) => (
            <li className="sugg-item" key={i}>
              <span className="sugg-dot">·</span>
              <span>{s}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
