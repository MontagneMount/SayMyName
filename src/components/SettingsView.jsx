import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.js';
import { t as tr, useT, LANGS } from '../i18n/index.js';
import BRAND from '../brand.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { THEMES, ACCENTS } from '../lib/theme.js';
import AiModelsCard from './settings/AiModelsCard.jsx';
import { getPlatform, platformName } from '../platform/index.js';
import WebStorageCard from './settings/WebStorageCard.jsx';
import { LEARN_LANGS } from '../lib/learnLang.js';

const api = getPlatform();
let lastScroll = { top: 0, at: 0 };

function HotkeyInput({ label, value, onSet }) {
  return (
    <div className="hotkey-item">
      <span>{label}</span>
      <input
        className="hotkey-input"
        readOnly
        value={value}
        placeholder={tr('按一个键')}
        onKeyDown={(e) => {
          e.preventDefault();
          if (e.key === 'Escape') return;
          onSet(e.key);
        }}
      />
    </div>
  );
}

function Field({ label, help, children, top = false }) {
  return (
    <div className={top ? 'field field-top' : 'field'}>
      <div>
        <div className="field-label">{label}</div>
        {help ? <div className="field-help">{help}</div> : null}
      </div>
      <div>{children}</div>
    </div>
  );
}

export default function SettingsView() {
  const tr = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const notify = useStore((s) => s.notify);
  const isWeb = platformName() === 'web'; // 3.2 网页版：桌面版专属的设置（全局快捷键、提醒、翻译、识别、链接导入、数据目录、备份）不显示

  const [info, setInfo] = useState(null);
  const [asrModels, setAsrModels] = useState([]);
  const wrapRef = useRef(null);

  const [testResult, setTestResult] = useState('');
  const [publicAsk, setPublicAsk] = useState(false); // Q87：首次开启公共翻译备用服务前的说明
  const [diag, setDiag] = useState(null);
  const [diagRunning, setDiagRunning] = useState(false);

  async function runDiagnose() {
    setDiagRunning(true);
    try {
      const r = await api.diagnose();
      setDiag(r);
    } catch (e) {
      setDiag([{ name: tr('自检'), ok: false, detail: e.message || tr('检测失败') }]);
    } finally {
      setDiagRunning(false);
    }
  }

  useEffect(() => {
    api.info().then(setInfo).catch(() => {});
  }, []);

  // 离开设置页 1 分钟内再回来，回到原来的滚动位置
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    if (Date.now() - lastScroll.at < 60000) {
      requestAnimationFrame(() => { el.scrollTop = lastScroll.top; });
    }
    const onScroll = () => { lastScroll = { top: el.scrollTop, at: Date.now() }; };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    api.asrModels().then((r) => setAsrModels((r && r.models) || [])).catch(() => setAsrModels([]));
  }, []);

  // 注意：所有 Hook 必须写在这句之前（之前 asrModels 的 useEffect 写在了 return 之后，违反 Hook 规则）
  if (!settings) return null;

  const save = (patch) => patchSettings(patch).catch((e) => notify(e.message, 'error'));

  const asrOptions = (asrModels.length ? asrModels : [
    { id: 'Xenova/whisper-small.en', name: 'small.en', size: 250 * 1024 * 1024, builtin: false, status: 'download' },
    { id: 'Xenova/whisper-tiny.en', name: 'tiny.en', size: 42 * 1024 * 1024, builtin: false, status: 'download' },
  ]).slice();
  if (settings && settings.asrModel && !asrOptions.some((m) => m.id === settings.asrModel)) {
    asrOptions.push({ id: settings.asrModel, name: String(settings.asrModel).split('/').pop(), size: 0, builtin: false, status: 'custom' });
  }

  async function testTranslate() {
    setTestResult(tr('正在测试翻译…'));
    try {
      const t = await api.translateOne('Practice makes perfect.');
      setTestResult(t ? tr('翻译可用：') + t : tr('翻译通道无返回，可能额度用尽'));
    } catch (e) {
      setTestResult(tr('翻译测试失败：') + (e.message || ''));
    }
  }

  return (
    <div className="settings-wrap" ref={wrapRef}>
      <div className="settings-inner">

        <div className="settings-section-title">{tr('一、学习与跟读')}</div>
        <div className="settings-section-hint">{tr('跟读播放、循环次数，改了立刻生效。')}</div>

        <div className="setting-card">
          <h3>{tr('跟读循环')}</h3>
          <p className="setting-desc">{tr('控制跟读页面「单句循环 / 全篇循环」每一轮重复多少次。')}</p>

          <Field label={tr('单句循环次数')} help={tr('循环方式选「单句循环」时，每句重复多少遍')}>
            <input
              type="number" min={1} max={50} style={{ width: 100 }}
              value={settings.singleLoopCount}
              onChange={(e) => save({ singleLoopCount: Math.max(1, Math.min(50, parseInt(e.target.value, 10) || 5)) })}
            />
          </Field>

          <Field label={tr('全篇循环次数')} help={tr('循环方式选「全篇循环」时，从当前句读到最后重复多少遍')}>
            <input
              type="number" min={1} max={50} style={{ width: 100 }}
              value={settings.allLoopCount}
              onChange={(e) => save({ allLoopCount: Math.max(1, Math.min(50, parseInt(e.target.value, 10) || 5)) })}
            />
          </Field>

          <Field label={tr('A/B 对比默认方式')} help={tr('句子右侧「A/B」按钮：交替＝原声 → 我的 → 原声；循环交替＝原声 → 我的重复几遍；叠加＝同时播放（我的录音会先去掉开头静音）')}>
            <select className="ab-mode-select" value={settings.abMode || 'alternate'} onChange={(e) => save({ abMode: e.target.value })}>
              <option value="alternate">{tr('交替')}</option>
              <option value="loop">{tr('循环交替')}</option>
              <option value="overlay">{tr('叠加')}</option>
            </select>
          </Field>

          <Field label={tr('循环交替次数')} help={tr('「循环交替」时原声和我的各播几遍')}>
            <input
              type="number" min={1} max={10} style={{ width: 100 }}
              value={settings.abLoops || 3}
              onChange={(e) => save({ abLoops: Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 3)) })}
            />
          </Field>

          <Field label={tr('叠加时我的录音音量')} help={tr('往左原声更响，往右我的录音更响')}>
            <input
              type="range" min={0} max={1} step={0.1} style={{ width: 160 }}
              value={settings.abBalance ?? 0.5}
              onChange={(e) => save({ abBalance: Number(e.target.value) })}
            />
          </Field>

        </div>

        <div className="setting-card">
          <h3>{tr('听写与背词')}</h3>
          <p className="setting-desc">{tr('题量、挖空、取词难度、音标体系和生词库分页都在这里。')}</p>

          <Field label={tr('听写题量上限')} help={tr('最小值 100，可调到 9999；听写页的下拉选项会跟着变长')}>
            <input
              type="number" min={100} max={9999} style={{ width: 120 }}
              value={settings.spellMax}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                save({ spellMax: Math.max(100, Math.min(9999, v || 100)) });
              }}
            />
          </Field>

          <Field label={tr('背单词拼错几次后显示答案')} help={tr('默认 1 次；改成 5 就是第 5 次拼错才亮出中文和例句')}>
            <input
              type="number" min={1} max={9} style={{ width: 100 }}
              value={settings.spellWrongLimit}
              onChange={(e) => save({ spellWrongLimit: Math.max(1, Math.min(9, parseInt(e.target.value, 10) || 1)) })}
            />
          </Field>

          <Field top label={tr('外观')} help={tr('护眼是暖色低对比，适合长时间看；高对比是纯黑白、边框更清楚。主题色只在白天 / 夜晚模式下生效。跟随系统时按 Windows 的深浅色自动切换白天 / 夜晚。')}>
            <div className="goal-inputs">
              <select className="mini-select theme-select" value={settings.theme || 'light'} onChange={(e) => useStore.getState().setTheme(e.target.value)}>
                {THEMES.map((t) => (
                  <option key={t.key} value={t.key}>{tr(t.label)}</option>
                ))}
              </select>
              <select className="mini-select accent-select" value={settings.accent || 'teal'} onChange={(e) => useStore.getState().setAppearance({ accent: e.target.value })}>
                {ACCENTS.map((t) => (
                  <option key={t.key} value={t.key}>{tr(t.label)}</option>
                ))}
              </select>
              <label className="goal-input">
                <input type="checkbox" className="theme-system" checked={!!settings.themeFollowSystem} onChange={(e) => useStore.getState().setAppearance({ themeFollowSystem: e.target.checked })} /> {tr('跟随系统')}
              </label>
            </div>
          </Field>

          <Field top label={tr('界面语言')} help={tr('切换后立即生效；个别还没翻译的地方显示中文。')}>
            <div className="goal-inputs">
              <select className="mini-select ui-lang" aria-label="Language" value={settings.uiLang || 'zh-CN'} onChange={(e) => save({ uiLang: e.target.value })}>
                {LANGS.map((l) => (
                  <option key={l.key} value={l.key}>{tr(l.label)}</option>
                ))}
              </select>
            </div>
          </Field>

          <Field top label={tr('字号与缩放')} help={tr('句子区的英文字号（5 档）、行距和字体；阅读障碍友好字体需要系统装有 OpenDyslexic 或 Lexend，没装时用 Verdana。界面缩放影响整个窗口（80%–150%，也可以用 Ctrl + / Ctrl -）。')}>
            <div className="goal-inputs">
              <select className="mini-select reading-size" aria-label={tr('句子字号')} value={settings.readingSize || 3} onChange={(e) => save({ readingSize: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>{tr('{s}字号', { s: tr([tr('特小'), tr('小'), tr('标准'), tr('大'), tr('特大')][n - 1]) })}</option>
                ))}
              </select>
              <select className="mini-select reading-leading" aria-label={tr('行距')} value={settings.readingLeading || 'normal'} onChange={(e) => save({ readingLeading: e.target.value })}>
                <option value="normal">{tr('标准行距')}</option>
                <option value="relaxed">{tr('宽松行距')}</option>
                <option value="loose">{tr('很宽行距')}</option>
              </select>
              <select className="mini-select reading-font" aria-label={tr('英文字体')} value={settings.readingFont || 'sans'} onChange={(e) => save({ readingFont: e.target.value })}>
                <option value="sans">{tr('无衬线体')}</option>
                <option value="serif">{tr('衬线体')}</option>
                <option value="dyslexic">{tr('阅读障碍友好')}</option>
              </select>
              <select className="mini-select ui-zoom" aria-label={tr('界面缩放')} value={settings.uiZoom || 100} onChange={(e) => save({ uiZoom: Number(e.target.value) })}>
                {[80, 90, 100, 110, 125, 150].map((n) => (
                  <option key={n} value={n}>{tr('界面 {a}%', { a: n })}</option>
                ))}
              </select>
            </div>
            <div className="reading-preview">The quick brown fox jumps over the lazy dog. I&apos;d like a large coffee, please.</div>
          </Field>

          {!isWeb && (
          <GlobalHotkeys settings={settings} save={save} notify={notify} />
          )}

          {!isWeb && (
          <Field top label={tr('视频画面')} help={tr('本地视频导入后在学习页显示原画面（不能直接播的格式会转成 mp4）；链接导入默认只下载音频，勾选后下载 ≤720p 的画面，文件会大很多。')}>
            <div className="goal-inputs">
              <label className="goal-input">
                <input type="checkbox" className="video-local" checked={settings.videoPanel !== false} onChange={(e) => save({ videoPanel: e.target.checked })} /> {tr('本地视频保留画面')}
              </label>
              <label className="goal-input">
                <input type="checkbox" className="video-url" checked={!!settings.urlVideo} onChange={(e) => save({ urlVideo: e.target.checked })} /> {tr('链接导入带画面（≤720p）')}
              </label>
            </div>
          </Field>
          )}

          <Field label={tr('周报月报')} help={tr('每周一打开时弹出上周的周报，每月 1 号弹出上个月的月报（同一周期只弹一次，没有学习记录就不弹）。随时可以在「学习统计」里看。')}>
            <label className="goal-input">
              <input type="checkbox" className="report-auto" checked={settings.reportAuto !== false} onChange={(e) => save({ reportAuto: e.target.checked })} /> {tr('自动弹出')}
            </label>
          </Field>

          <Field label={tr('每日目标')} help={tr('顶栏的进度环按这几项的平均完成度画；当天全部达成时提示一次。填 0 表示不设这一项')}>
            <div className="goal-inputs">
              {[
                ['attempts', tr('跟读'), tr('句')],
                ['reviews', tr('背词'), tr('个')],
                ['minutes', tr('学习'), tr('分钟')],
                ['dictation', tr('听写'), tr('题')],
              ].map(([k, label, unit]) => (
                <label key={k} className="goal-input">
                  {tr(label)}
                  <input
                    type="number" min={0} max={1000} style={{ width: 70 }}
                    data-goal={k}
                    value={(settings.dailyGoals && settings.dailyGoals[k]) ?? 0}
                    onChange={(e) => save({ dailyGoals: { ...(settings.dailyGoals || {}), [k]: Math.max(0, Math.min(1000, parseInt(e.target.value, 10) || 0)) } })}
                  />
                  {tr(unit)}
                </label>
              ))}
            </div>
          </Field>

          <Field label={tr('考试倒计时')} help={tr('填了日期后顶栏显示“距××还有几天”；清空日期就不显示')}>
            <div className="goal-inputs">
              <input
                className="exam-name" placeholder={tr('考试名称，如 雅思')} style={{ width: 140 }}
                value={settings.examName || ''}
                onChange={(e) => save({ examName: e.target.value.slice(0, 20) })}
              />
              <input
                className="exam-date" type="date" style={{ width: 150 }}
                value={settings.examDate || ''}
                onChange={(e) => save({ examDate: e.target.value })}
              />
            </div>
          </Field>

          {!isWeb && (
          <Field label={tr('桌面提醒')} help={tr('默认关。到点后弹 Windows 通知，今天目标已经达成就不提醒；多个时间用逗号隔开，如 12:30, 20:30（20:30 只是示例）。关闭主窗口就是退出软件，退出后不会提醒')}>
            <div className="goal-inputs">
              <label className="goal-input">
                <input type="checkbox" className="reminder-on" checked={!!settings.reminderEnabled} onChange={(e) => save({ reminderEnabled: e.target.checked })} />
                {tr('开启')}
              </label>
              <ReminderTimes value={settings.reminderTimes} onSave={(v) => save({ reminderTimes: v })} />
              <button className="btn sm reminder-test" onClick={() => getPlatform().reminderTest().then((ok) => !ok && notify(tr('这台电脑不支持系统通知'), 'error'))}>
                {tr('试一下')}
              </button>
            </div>
          </Field>
          )}

          <Field label={tr('打卡：每天学习几分钟')} help={tr('学习统计里的打卡标准，三项任意一项达标就算当天打卡；填 0 表示不看这一项。默认 10 分钟')}>
            <input
              type="number" min={0} max={600} style={{ width: 100 }}
              value={settings.checkinMinutes ?? 10}
              onChange={(e) => save({ checkinMinutes: Math.max(0, Math.min(600, parseInt(e.target.value, 10) || 0)) })}
            />
          </Field>

          <Field label={tr('打卡：或者跟读几句')} help={tr('默认 20 句；填 0 表示不看这一项')}>
            <input
              type="number" min={0} max={1000} style={{ width: 100 }}
              value={settings.checkinAttempts ?? 20}
              onChange={(e) => save({ checkinAttempts: Math.max(0, Math.min(1000, parseInt(e.target.value, 10) || 0)) })}
            />
          </Field>

          <Field label={tr('打卡：或者复习几个单词')} help={tr('默认 30 个；填 0 表示不看这一项')}>
            <input
              type="number" min={0} max={1000} style={{ width: 100 }}
              value={settings.checkinReviews ?? 30}
              onChange={(e) => save({ checkinReviews: Math.max(0, Math.min(1000, parseInt(e.target.value, 10) || 0)) })}
            />
          </Field>

          <Field label={tr('每月几张补签卡')} help={tr('漏打卡一天时自动用掉一张，连续天数不清零；每个自然月重新发。默认 1，填 0 关闭')}>
            <input
              type="number" min={0} max={10} style={{ width: 100 }}
              value={settings.streakFreezePerMonth ?? 1}
              onChange={(e) => save({ streakFreezePerMonth: Math.max(0, Math.min(10, parseInt(e.target.value, 10) || 0)) })}
            />
          </Field>

          {!isWeb && (
          <Field label={tr('每句保留几条跟读录音')} help={tr('跟读历史里每句只留最近这么多条录音，更旧的自动删除，省磁盘空间。默认 10')}>
            <input
              type="number" min={1} max={100} style={{ width: 100 }}
              value={settings.historyKeep || 10}
              onChange={(e) => save({ historyKeep: Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 10)) })}
            />
          </Field>
          )}

          <Field label={tr('每天最多学几个新词')} help={tr('背单词的「今日到期 + 新词」模式里，每天新加入复习的词数上限（FSRS 间隔重复）')}>
            <input
              type="number" min={1} max={500} style={{ width: 100 }}
              value={settings.srsNewPerDay || 20}
              onChange={(e) => save({ srsNewPerDay: Math.max(1, Math.min(500, parseInt(e.target.value, 10) || 20)) })}
            />
          </Field>

          <Field label={tr('目标记忆保持率')} help={tr('FSRS 按这个概率安排复习：越高越不容易忘，但每天要复习的词更多。默认 90%')}>
            <div className="range-row" style={{ minWidth: 300 }}>
              <input
                type="range" min={70} max={97} step={1}
                value={Math.round((Number(settings.srsRetention) || 0.9) * 100)}
                onChange={(e) => save({ srsRetention: (parseInt(e.target.value, 10) || 90) / 100 })}
              />
              <span className="range-val">{Math.round((Number(settings.srsRetention) || 0.9) * 100)}%</span>
            </div>
          </Field>

          <Field label={tr('单词拼写取词策略')} help={tr('0 = 0 基础（约 1000–2000 词量）；9 = 英语专业（约 20000–26000 词量）。只作用于单词听写从文章里取词。')}>
            <div className="range-row" style={{ minWidth: 300 }}>
              <input
                type="range" min={0} max={9} step={1}
                value={Number(settings.wordLevel) || 0}
                onChange={(e) => save({ wordLevel: parseInt(e.target.value, 10) || 0 })}
              />
              <span className="range-val">{Number(settings.wordLevel) || 0}</span>
            </div>
          </Field>

          <Field label={tr('音标体系')} help={tr('全局生效：DJ 为英式音标（默认），KK 为美式音标；改了之后生词库和背单词页一起换')}>
            <select
              className="mini-select"
              value={settings.phoneticStyle || 'dj'}
              onChange={(e) => save({ phoneticStyle: e.target.value })}
            >
              <option value="dj">{tr('DJ 音标（英式）')}</option>
              <option value="kk">{tr('KK 音标（美式）')}</option>
            </select>
          </Field>

          <Field label={tr('整句拼写提示百分比')} help={tr('越高挖空的词越少；默认 60，即挖掉约 40% 的词')}>
            <div className="range-row" style={{ minWidth: 300 }}>
              <input
                type="range" min={10} max={95} step={5}
                value={Number(settings.sentenceHintPercent) || 60}
                onChange={(e) => save({ sentenceHintPercent: parseInt(e.target.value, 10) || 60 })}
              />
              <span className="range-val">{Number(settings.sentenceHintPercent) || 60}%</span>
            </div>
          </Field>

          <Field label={tr('生词库每页词数')} help={tr('生词库列表一页展示多少个词；选「全部」后不分页，一张表滚轮看到底')}>
            <div className="inline">
              {[10, 20, 50, 100].map((n) => (
                <button
                  key={n}
                  className={`seg-tab ${Number(settings.vocabPageSize) === n ? 'active' : ''}`}
                  onClick={() => save({ vocabPageSize: n })}
                >
                  {n}
                </button>
              ))}
              <button
                className={`seg-tab ${Number(settings.vocabPageSize) === 0 ? 'active' : ''}`}
                onClick={() => save({ vocabPageSize: 0 })}
              >
                {tr('全部')}
              </button>
            </div>
          </Field>
        </div>

        <div className="settings-section-title">{tr('二、听写与背诵')}</div>
        <div className="settings-section-hint">{tr('这两个页面各自的快捷键，互不影响。')}</div>

        <div className="setting-card">
          <h3>{tr('快捷键')}</h3>
          <p className="setting-desc">
            {tr('听写拼写和生词背诵各有自己的快捷键。点一下输入框，再按下你想用的键（数字键、单字母、方向键、F1–F12 都可以）。')}
          </p>

          <div className="hotkey-block">
            <div className="hotkey-block-title">{tr('听写拼写')}</div>
            <div className="hotkey-block-hint">{tr('在听写页面按这些键：再听一遍、显示中文意思、提示、下一题。')}</div>
            <div className="hotkey-grid">
              {[
                ['replay', tr('再听一遍')],
                ['meaning', tr('中文意思')],
                ['hint', tr('提示')],
                ['next', tr('下一题')],
              ].map(([k, label]) => (
                <HotkeyInput
                  key={`spell-${k}`}
                  label={tr(label)}
                  value={(settings.hotkeys && settings.hotkeys.spelling && settings.hotkeys.spelling[k]) || ''}
                  onSet={(key) => save({ hotkeys: { ...settings.hotkeys, spelling: { ...settings.hotkeys.spelling, [k]: key } } })}
                />
              ))}
            </div>
          </div>

          <div className="hotkey-block">
            <div className="hotkey-block-title">{tr('生词背诵')}</div>
            <div className="hotkey-block-hint">{tr('在生词背诵页面按这些键：认识 / 不认识 / 太简单 / 重写，以及常规的再听、释义和切换。')}</div>
            <div className="hotkey-grid">
              {[
                ['replay', tr('再听一遍')],
                ['meaning', tr('中文意思')],
                ['hint', tr('提示')],
                ['next', tr('下一个')],
                ['known', tr('认识')],
                ['unknown', tr('不认识')],
                ['tooEasy', tr('太简单了！')],
                ['rewrite', tr('重写一遍')],
              ].map(([k, label]) => (
                <HotkeyInput
                  key={`vocab-${k}`}
                  label={tr(label)}
                  value={(settings.hotkeys && settings.hotkeys.vocab && settings.hotkeys.vocab[k]) || ''}
                  onSet={(key) => save({ hotkeys: { ...settings.hotkeys, vocab: { ...settings.hotkeys.vocab, [k]: key } } })}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="settings-section-title">{tr('三、声音与导出')}</div>
        <div className="settings-section-hint">{tr('换音色后的试听行为，以及导出 MP3 的节奏。')}</div>

        <div className="setting-card">
          <h3>{tr('试听')}</h3>
          <p className="setting-desc">{tr('双击句子里的单词直接查词；想翻译短语或长句时，用鼠标左键拖选，再单击右键即可。')}</p>

          <Field label={tr('切换音色后自动试听')} help={tr('关闭后，换音色只保存设置，不再自动朗读当前句')}>
            <button
              className={`toggle ${settings.autoPreviewVoice !== false ? 'on' : ''}`}
              onClick={() => save({ autoPreviewVoice: settings.autoPreviewVoice === false })}
            >
              {settings.autoPreviewVoice !== false ? tr('开') : tr('关')}
            </button>
          </Field>
        </div>

        <div className="setting-card">
          <h3>{tr('朗读与导出')}</h3>
          <p className="setting-desc">{tr('句间停顿只影响导出的 MP3。')}</p>

          <Field label={tr('缺省语速（纯文本）')} help={tr('给没有真实音频的文本估算每句时间轴时使用')}>
            <div className="inline">
              <input
                type="number" min={80} max={240} style={{ width: 100 }}
                value={settings.wpm}
                onChange={(e) => save({ wpm: parseInt(e.target.value, 10) || 150 })}
              />
              <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{tr('词 / 分钟')}</span>
            </div>
          </Field>
          <Field label={tr('句间停顿')} help={tr('导出 MP3 时句与句之间的基本停顿（会按标点自动微调）')}>
            <div className="range-row">
              <input
                type="range" min={0} max={1.2} step={0.05}
                value={settings.gap}
                onChange={(e) => save({ gap: parseFloat(e.target.value) })}
              />
              <span className="range-val">{Number(settings.gap).toFixed(2)}s</span>
            </div>
          </Field>
        </div>

        <div className="settings-section-title">{isWeb ? tr('四、学习语言') : tr('四、翻译、识别与导入')}</div>
        <div className="settings-section-hint">{isWeb ? tr('网页版只有学习语言可调；翻译、识别和链接导入请用桌面版。') : tr('这些需要联网或依赖外部程序，平时不用改；出问题时再动。')}</div>

        {!isWeb && (
        <div className="setting-card">
          <h3>{tr('翻译通道')}</h3>
          <p className="setting-desc">
            {tr('默认使用免费通道（MyMemory，国内可直连，无需配置）。如果你有大模型 Key，可切到大模型，整篇翻译质量更高、语气更自然。')}
          </p>

          <Field label={tr('通道')}>
            <select
              value={settings.translateProvider}
              onChange={(e) => save({ translateProvider: e.target.value })}
            >
              <option value="auto">{tr('自动（配好了 AI 模型就用大模型）')}</option>
              <option value="mymemory">{tr('MyMemory（免费，国内直连）')}</option>
              <option value="google">{tr('Google 免费端点（质量好，需能访问）')}</option>
              <option value="llm">{tr('大模型（OpenAI 兼容接口）')}</option>
            </select>
          </Field>

          {settings.translateProvider === 'llm' || settings.translateProvider === 'auto' ? (
            <p className="setting-desc">{tr('大模型翻译使用下面「AI 模型」里为「翻译」指定的服务；还没配置时自动用免费通道。')}</p>
          ) : null}

          <Field
            label={tr('允许使用公共翻译备用服务')}
            help={tr('关闭时，大模型翻译失败就停下并提示，不会把文字发到别处。开启后，失败的句子会依次交给 MyMemory、Google 再试。')}
          >
            <label className="check-inline">
              <input
                type="checkbox"
                className="public-tr-toggle"
                checked={!!settings.allowPublicTranslateFallback}
                onChange={(e) => {
                  if (!e.target.checked) save({ allowPublicTranslateFallback: false });
                  else if (settings.publicTranslateAck) save({ allowPublicTranslateFallback: true });
                  else setPublicAsk(true);
                }}
              />
              {tr('大模型失败时用 MyMemory / Google 备用')}
            </label>
          </Field>
          {publicAsk ? (
            <div className="public-tr-ack" role="alertdialog" aria-label={tr('公共翻译备用服务说明')}>
              <p>{tr('开启后，大模型翻译失败的句子原文会发送到：')}</p>
              <ul>
                <li>{tr('MyMemory（mymemory.translated.net，免费公共服务）')}</li>
                <li>{tr('Google 翻译免费端点（translate.googleapis.com）')}</li>
              </ul>
              <p>{tr('这些是第三方公共服务，不是你自己的 AI 服务商，也不是本机。用本地 Ollama 是为了文字不出本机的话，建议保持关闭。')}</p>
              <div className="inline">
                <button
                  className="btn sm primary public-tr-ok"
                  onClick={() => {
                    setPublicAsk(false);
                    save({ allowPublicTranslateFallback: true, publicTranslateAck: true });
                  }}
                >
                  {tr('我了解，开启')}
                </button>
                <button className="btn sm public-tr-cancel" onClick={() => setPublicAsk(false)}>
                  {tr('取消')}
                </button>
              </div>
            </div>
          ) : null}

          <Field label={tr('连通性测试')}>
            <div className="inline">
              <button className="btn sm" onClick={testTranslate}>{tr('测试翻译')}</button>
              {testResult ? <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{testResult}</span> : null}
            </div>
          </Field>
        </div>
        )}

        {!isWeb && <AiModelsCard notify={notify} />}

        <div className="setting-card">
          <h3>{tr('学习语言')}</h3>
          <p className="setting-desc">{tr('新导入的素材按这种语言断句、识别、评分和配音；已经导入的素材不受影响。日语还在试验。这里只管素材本身的语言；软件界面语言在「界面语言」里选，AI 讲解和翻译目前一律用简体中文解释。')}</p>
          <Field label={tr('默认学习语言')} help={tr('粘贴文字时也可以单独选')}>
            <select className="learn-lang" value={settings.learnLang || 'en'} onChange={(e) => save({ learnLang: e.target.value })}>
              {LEARN_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {tr(l.label)}
                </option>
              ))}
            </select>
          </Field>
          {settings.learnLang === 'ja' && !isWeb ? (
            <p className="setting-desc learn-lang-asr">{tr('日语素材会自动改用多语种识别模型 whisper-small（约 240 MB，第一次识别时从模型下载源下载），英语素材仍用上面选的模型。')}</p>
          ) : null}
        </div>

        {!isWeb && (
        <div className="setting-card">
          <h3>{tr('语音识别（跟读评分 / 音频素材转文字）')}</h3>
          <p className="setting-desc">
            {tr('small.en（推荐，最准）和 tiny.en（最快）都在本机识别，不需要 Python。安装包里带了模型时标「内置」，可以直接离线用；没带的话第一次跟读评分要联网下载一次（约 250 MB / 42 MB），之后就能离线。')}
            {tr('也可以自己下载别的 Whisper 模型包，放进程序目录的「userdata\\models\\Xenova\\模型文件夹」，')}
            {tr('回到这里点开下拉就能选中。')}
          </p>

          <Field label={tr('识别模型')} help={tr('「内置」「已下载」的可以离线用；「未下载」的第一次评分时联网下载；「自定义」是你自己放进模型目录的')}>
            <select className="asr-model-select" value={settings.asrModel} onChange={(e) => save({ asrModel: e.target.value })}>
              {asrOptions.map((m) => (
                <option key={m.id} value={m.id}>
                  {String(m.name).replace(/^whisper-/, '')}
                  {m.status === 'builtin' || (!m.status && m.builtin)
                    ? tr('（内置')
                    : m.status === 'downloaded'
                      ? tr('（已下载')
                      : m.status === 'download'
                        ? tr('（未下载，首次使用需联网')
                        : tr('（自定义')}
                  {m.size ? tr('，约 {a}MB', { a: Math.max(1, Math.round(m.size / 1024 / 1024)) }) : ''}）
                  {m.id === 'Xenova/whisper-small.en' ? tr(' · 推荐') : ''}
                </option>
              ))}
            </select>
            {(asrOptions.find((m) => m.id === settings.asrModel) || {}).status === 'download' ? (
              <div className="field-warn asr-missing">
                {tr('这个模型还不在本机：第一次跟读评分要联网下载，没网时评分用不了。')}
              </div>
            ) : null}
          </Field>

          <Field
            label={tr('音素级评分（实验）')}
            help={tr('打开后跟读评分会多给每个音的得分，指出具体哪个音没读准。第一次用要下载约 320 MB 的音素识别模型，每句评分多花几秒')}
          >
            <button
              className={`toggle phoneme-toggle ${settings.phonemeScoring ? 'on' : ''}`}
              onClick={() => save({ phonemeScoring: !settings.phonemeScoring })}
            >
              {settings.phonemeScoring ? tr('开') : tr('关')}
            </button>
          </Field>

          <Field label={tr('模型下载源')} help={tr('只有选中的模型本地没有、需要联网下载时才会用到')}>
            <select value={settings.modelHost} onChange={(e) => save({ modelHost: e.target.value })}>
              <option value="https://hf-mirror.com">{tr('hf-mirror.com（国内镜像）')}</option>
              <option value="https://huggingface.co">{tr('huggingface.co（官方）')}</option>
            </select>
          </Field>

          <Field label={tr('环境自检')} help={tr('跟读评分报错时，先跑一次这个，能直接看出是哪一环的问题')}>
            <div>
              <button className="btn sm" onClick={runDiagnose} disabled={diagRunning}>
                {diagRunning ? tr('检测中…') : tr('运行自检')}
              </button>
              {diag && diag.length > 0 && (
                <div className="diag-list">
                  {diag.map((d) => (
                    <div key={d.name} className={`diag-row ${d.ok ? 'ok' : 'bad'}`}>
                      <span className="diag-mark">{d.ok ? '✓' : '✕'}</span>
                      <span className="diag-name">{d.name}</span>
                      <span className="diag-detail">{d.detail}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Field>
        </div>
        )}

        {!isWeb && (
        <div className="setting-card">
          <h3>{tr('视频链接导入')}</h3>
          <p className="setting-desc">
            {tr('链接导入依赖 yt-dlp（开源下载器），软件已经内置一份，路径留空就自动用内置的；')}
            {tr('只有你手动删掉了 resources\\\\bin\\\\yt-dlp.exe 时，才需要在这里指定一个新的。')}
            {tr('本地 MP3 / MP4 导入不需要它。YouTube 等站点在国内需要代理。')}
          </p>

          <Field label={tr('yt-dlp 路径')} help={tr('Windows 一般填 yt-dlp.exe 的完整路径')}>
            <div className="inline">
              <input
                type="text"
                value={settings.ytdlpPath}
                placeholder={tr('留空自动用内置 yt-dlp；需要时填 C:\\\\tools\\\\yt-dlp.exe')}
                onChange={(e) => save({ ytdlpPath: e.target.value })}
              />
              <button className="btn sm" onClick={() => api.openExternal('https://github.com/yt-dlp/yt-dlp/releases')}>
                {tr('下载页')}
              </button>
            </div>
          </Field>

          <QueueLimits />

          <Field label={tr('代理（可选）')} help={tr('例如 http://127.0.0.1:7890')}>
            <input
              type="text"
              value={settings.proxy}
              placeholder="http://127.0.0.1:7890"
              onChange={(e) => save({ proxy: e.target.value })}
            />
          </Field>
        </div>
        )}

        <div className="settings-section-title">{tr('五、数据与版本')}</div>
        <div className="settings-section-hint">{isWeb ? tr('网页版的数据存在这个浏览器里。') : tr('数据存在哪里、当前版本和运行环境。')}</div>

        {isWeb && <WebStorageCard notify={notify} />}

        <div className="setting-card">
          <h3>{tr('数据与版本')}</h3>
          {!isWeb && (
          <Field label={tr('数据目录')} help={tr('程序目录可写时放在程序目录的 userdata 里（绿色版，可整体拷走）；否则放在系统的应用数据目录里，和原版 M-shadow Studio 分开')}>
            <div>
              <button className="btn sm" onClick={() => api.reveal(null)}>{tr('打开数据目录')}</button>
              <div className="path-line">{info ? info.dataDir : ''}</div>
              {info && info.dataMigratedFrom && (
                <div className="path-line data-migrated">
                  {tr('第一次启动时从旧目录复制过数据（旧目录原样保留，API Key 需要重新填）：')}
                  {info.dataMigratedFrom.from}
                </div>
              )}
            </div>
          </Field>
          )}

          {!isWeb && (
          <BackupPanel notify={notify} />
          )}

          {!isWeb && (
          <StoragePanel notify={notify} />
          )}

          <Field label={tr('版本')}>
            <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
              {BRAND.name} {isWeb ? tr('网页版预览') : `${info ? info.version : ''} · ${info ? info.platform : ''}`}
            </div>
          </Field>
        </div>

      </div>
    </div>
  );
}

/** 提醒时间输入：失焦时解析（补零、去重、排序），非法时间丢掉 */
function ReminderTimes({ value, onSave }) {
  const [text, setText] = React.useState((value || []).join(', '));
  React.useEffect(() => setText((value || []).join(', ')), [JSON.stringify(value || [])]);
  return (
    <input
      className="reminder-times" style={{ width: 170 }} placeholder="20:30"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const out = [];
        for (const t of text.split(/[,，\s]+/)) {
          const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
          if (!m || +m[1] > 23 || +m[2] > 59) continue;
          const v = `${String(+m[1]).padStart(2, '0')}:${m[2]}`;
          if (!out.includes(v)) out.push(v);
        }
        out.sort();
        onSave(out);
        setText(out.join(', '));
      }}
    />
  );
}

/** 2.7.1 备份与恢复：手动备份（可选带录音 / 媒体）、从备份恢复（先自动备份当前数据，恢复后重启）、最近的备份列表 */
function BackupPanel({ notify }) {
  const [rec, setRec] = React.useState(true);
  const [media, setMedia] = React.useState(false);
  const [list, setList] = React.useState([]);
  const [busy, setBusy] = React.useState(false);
  const [confirm, setConfirm] = React.useState(null); // { file?, name }
  const [mode, setMode] = React.useState('merge'); // merge 合并 | overwrite 覆盖
  const reload = () => getPlatform().backupList().then(setList).catch(() => {});
  React.useEffect(() => {
    reload();
  }, []);
  const mb = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  async function doBackup() {
    setBusy(true);
    try {
      const r = await getPlatform().backupCreate({ recordings: rec, media });
      if (r) notify(tr('已备份 {a} 个文件（{b}）', { a: r.files, b: mb(r.bytes) }), 'success');
      reload();
    } catch (e) {
      notify(e.message || tr('备份失败'), 'error');
    }
    setBusy(false);
  }
  async function doRestore(file) {
    setConfirm(null);
    setBusy(true);
    try {
      const r = await getPlatform().backupRestore({ file, mode });
      if (r) notify(tr('{a}，程序马上重启；恢复前的数据已备份到 backups 目录。API Key 不在备份里，换了电脑需要重新填写。', { a: mode === 'merge' ? tr('已合并 {a} 个数据文件、补上 {b} 个文件', { a: r.merged.length, b: r.added }) : tr('已恢复 {a} 个文件', { a: r.restored }) }), 'success');
    } catch (e) {
      notify(e.message || tr('恢复失败'), 'error');
    }
    setBusy(false);
  }
  return (
    <Field label={tr('备份与恢复')} help={tr('备份包含素材列表、设置、生词本、错题本、我的难词、学习记录；API Key 不备份。每天第一次启动会自动做一份轻量备份，保留最近 7 份。')}>
      <div className="backup-panel">
        <div className="goal-inputs">
          <label className="goal-input">
            <input type="checkbox" className="backup-rec" checked={rec} onChange={(e) => setRec(e.target.checked)} /> {tr('带跟读录音')}
          </label>
          <label className="goal-input">
            <input type="checkbox" className="backup-media" checked={media} onChange={(e) => setMedia(e.target.checked)} /> {tr('带原声媒体和配音缓存（文件会很大）')}
          </label>
        </div>
        <div className="goal-inputs">
          <button className="btn sm primary backup-create" disabled={busy} onClick={doBackup}>
            {tr('备份全部数据…')}
          </button>
          <button className="btn sm backup-restore" disabled={busy} onClick={() => setConfirm({ name: tr('选择的备份文件') })}>
            {tr('从备份恢复…')}
          </button>
        </div>
        <div className="goal-inputs restore-mode">
          {tr('恢复方式：')}
          <label className="goal-input">
            <input type="radio" name="restore-mode" className="restore-merge" checked={mode === 'merge'} onChange={() => setMode('merge')} /> {tr('合并（保留当前数据，补上备份里多的）')}
          </label>
          <label className="goal-input">
            <input type="radio" name="restore-mode" className="restore-overwrite" checked={mode === 'overwrite'} onChange={() => setMode('overwrite')} /> {tr('覆盖')}
          </label>
        </div>
        {list.length > 0 && (
          <div className="backup-list">
            <div className="backup-list-title">{tr('最近的备份')}</div>
            {list.slice(0, 8).map((b) => (
              <div key={b.name} className="backup-item">
                <span className="backup-name">{b.auto ? tr('自动 ') : ''}{b.name}</span>
                <span className="backup-size">{mb(b.bytes)}</span>
                <button className="btn sm backup-item-restore" disabled={busy} onClick={() => setConfirm({ file: b.file, name: b.name })}>
                  {tr('恢复')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      {confirm && (
        <ConfirmDialog
          title={tr('从备份恢复')}
          message={
            mode === 'merge'
              ? tr('把「{a}」合并进当前数据吗？生词本按词合并（较新的释义、复习次数多的记忆状态），素材按 id 合并，设置保持当前。合并前会先自动备份当前数据，完成后程序会重启。', { a: confirm.name })
              : tr('用「{a}」覆盖当前的学习数据吗？恢复前会先把当前数据自动备份一份，恢复后程序会重启。', { a: confirm.name })
          }
          confirmText={tr('恢复')}
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => doRestore(confirm.file || '')}
        />
      )}
    </Field>
  );
}

/** 2.7.1 磁盘占用和清理 */
function StoragePanel({ notify }) {
  const [u, setU] = React.useState(null);
  const [pick, setPick] = React.useState({ media: true, recordings: true, tmp: true, tts: false });
  const [busy, setBusy] = React.useState(false);
  const load = () => getPlatform().storageUsage().then(setU).catch(() => {});
  React.useEffect(() => {
    load();
  }, []);
  const mb = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} GB` : b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);
  if (!u) return null;
  const groups = u.cleanup.groups || [];
  const chosen = groups.filter((g) => pick[g.kind]);
  return (
    <Field label={tr('磁盘占用')} help={tr('各目录占用的空间；可以清理已删除素材留下的媒体和录音、没有素材在用的配音缓存和临时文件，素材和学习记录不会动。')}>
      <div className="storage-panel">
        <div className="storage-total">
          {tr('共')} <b>{mb(u.total)}</b>
        </div>
        <div className="storage-areas">
          {u.areas
            .filter((a) => a.bytes > 0)
            .sort((a, b) => b.bytes - a.bytes)
            .map((a) => (
              <div key={a.key} className="storage-area">
                <span className="storage-label">{tr(a.label)}</span>
                <span className="storage-bar">
                  <i style={{ width: `${Math.max(2, Math.round((a.bytes / Math.max(1, u.total)) * 100))}%` }} />
                </span>
                <span className="storage-size">{mb(a.bytes)}</span>
              </div>
            ))}
        </div>
        {groups.length ? (
          <div className="storage-clean">
            {groups.map((g) => (
              <label key={g.kind} className="goal-input storage-group">
                <input type="checkbox" data-kind={g.kind} checked={!!pick[g.kind]} onChange={(e) => setPick({ ...pick, [g.kind]: e.target.checked })} />
                {tr(g.label)}：{g.count} 项，{mb(g.bytes)}
              </label>
            ))}
            <button
              className="btn sm storage-run"
              disabled={busy || !chosen.length}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await getPlatform().storageCleanup({ kinds: chosen.map((g) => g.kind) });
                  notify(tr('已清理 {a} 项，释放 {b}', { a: r.count, b: mb(r.bytes) }), 'success');
                  load();
                } catch (e) {
                  notify(e.message || tr('清理失败'), 'error');
                }
                setBusy(false);
              }}
            >
              {tr('清理选中的（{a}）', { a: mb(chosen.reduce((s, g) => s + g.bytes, 0)) })}
            </button>
          </div>
        ) : (
          <div className="storage-none">{tr('没有可以清理的孤立文件。')}</div>
        )}
      </div>
    </Field>
  );
}

const GLOBAL_DEFAULTS = { play: 'Ctrl+Alt+Space', next: 'Ctrl+Alt+Right', prev: 'Ctrl+Alt+Left', record: 'Ctrl+Alt+R', mini: 'Ctrl+Alt+M' };
const GLOBAL_LABELS = { play: '播放当前句', next: '下一句', prev: '上一句', record: '开始 / 停止跟读', mini: '打开 / 关闭迷你窗' };

/** 2.6.1 全局快捷键：开关 + 每个动作的组合键（失焦保存并重新注册），显示注册失败的 */
function GlobalHotkeys({ settings, save, notify }) {
  const cur = { ...GLOBAL_DEFAULTS, ...((settings.hotkeys && settings.hotkeys.global) || {}) };
  const [draft, setDraft] = React.useState(cur);
  const [status, setStatus] = React.useState(null);
  React.useEffect(() => setDraft(cur), [JSON.stringify(cur)]);
  async function apply(patch) {
    await save(patch);
    try {
      const r = await getPlatform().hotkeysApply();
      setStatus(r);
      if (r.failed && r.failed.length) notify(tr('有 {a} 个全局快捷键被别的程序占用：{b}，请换一个组合', { a: r.failed.length, b: r.failed.map((x) => x.accel).join('、') }), 'error');
    } catch (_) {}
  }
  return (
    <Field top label={tr('全局快捷键')} help={tr('开启后，程序在后台（比如你在看视频、读网页）也能用这些组合键控制跟读；单键不能当全局快捷键。默认关闭。')}>
      <div className="ghk">
        <label className="goal-input">
          <input type="checkbox" className="ghk-on" checked={!!settings.globalHotkeysEnabled} onChange={(e) => apply({ globalHotkeysEnabled: e.target.checked })} /> {tr('开启全局快捷键')}
        </label>
        <div className="ghk-list">
          {Object.keys(GLOBAL_DEFAULTS).map((k) => {
            const bad = status && status.failed && status.failed.some((x) => x.action === k);
            return (
              <label key={k} className={`ghk-row ${bad ? 'bad' : ''}`}>
                <span className="ghk-label">{tr(GLOBAL_LABELS[k])}</span>
                <input
                  className="ghk-input"
                  data-action={k}
                  value={draft[k]}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                  onBlur={() => draft[k] !== cur[k] && apply({ hotkeys: { ...(settings.hotkeys || {}), global: { ...cur, [k]: draft[k] } } })}
                />
                {bad && <span className="ghk-bad">{tr('被占用')}</span>}
              </label>
            );
          })}
        </div>
      </div>
    </Field>
  );
}

/** 2.5.4 处理队列并发数 */
function QueueLimits() {
  const [l, setL] = React.useState(null);
  React.useEffect(() => {
    getPlatform().queueList().then((r) => setL(r.limits)).catch(() => {});
  }, []);
  if (!l) return null;
  const set = (kind, v) => getPlatform().queueLimit(kind, v).then(setL).catch(() => {});
  return (
    <Field label={tr('后台任务并发数')} help={tr('导入时识别语音很吃 CPU，默认一次只做 1 个；下载链接等联网任务默认同时 3 个；翻译和配音默认各 2 个。')}>
      <div className="goal-inputs">
        <label className="goal-input">
          {tr('识别')}
          <input type="number" className="queue-limit-asr" min={1} max={8} style={{ width: 60 }} value={l.asr} onChange={(e) => set('asr', e.target.value)} />{tr('个')}
        </label>
        <label className="goal-input">
          {tr('联网')}
          <input type="number" className="queue-limit-net" min={1} max={8} style={{ width: 60 }} value={l.net} onChange={(e) => set('net', e.target.value)} />{tr('个')}
        </label>
        <label className="goal-input">
          {tr('翻译')}
          <input type="number" className="queue-limit-translate" min={1} max={8} style={{ width: 60 }} value={l.translate || 2} onChange={(e) => set('translate', e.target.value)} />{tr('个')}
        </label>
        <label className="goal-input">
          {tr('配音')}
          <input type="number" className="queue-limit-tts" min={1} max={8} style={{ width: 60 }} value={l.tts || 2} onChange={(e) => set('tts', e.target.value)} />{tr('个')}
        </label>
      </div>
    </Field>
  );
}
