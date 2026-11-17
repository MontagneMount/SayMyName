import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../../src/i18n/translate.js';
import { TOUR_STEPS } from '../../src/lib/tour.js';

const en = JSON.parse(fs.readFileSync(new URL('../../src/i18n/locales/en.json', import.meta.url), 'utf8'));
// 已经接入多语言的组件：里面所有 t('…') / tr('…') 都必须有英文
const DONE = [
  'src/components/ProtocolImport.jsx',
  'src/components/PitchChart.jsx',
  'src/components/MiniView.jsx',
  'src/components/quiz/ChoiceCard.jsx',
  'src/components/quiz/ClozeCard.jsx',
  'src/components/GoalRing.jsx',
  'src/components/ProsodyText.jsx',
  'src/components/charts/LineChart.jsx',
  'src/components/charts/BarChart.jsx',
  'src/App.jsx',
  'src/components/Sidebar.jsx',
  'src/components/AboutModal.jsx',
  'src/components/SourcesModal.jsx',
  'src/components/Tour.jsx',
  'src/components/SettingsView.jsx',
  'src/components/settings/AiModelsCard.jsx',
  'src/components/StudyView.jsx',
  'src/components/SentenceRow.jsx',
  'src/components/PlayerPanel.jsx',
  'src/components/ScoreCard.jsx',
  'src/components/HistoryPanel.jsx',
  'src/components/RetellPanel.jsx',
  'src/components/SpellingView.jsx',
  'src/components/VocabView.jsx',
  'src/components/MyWordsView.jsx',
  'src/components/MistakesView.jsx',
  'src/components/StatsView.jsx',
  'src/components/stats/BadgeWall.jsx',
  'src/components/stats/Heatmap.jsx',
  'src/components/stats/ReportCard.jsx',
  'src/components/stats/ReportModal.jsx',
  'src/components/AiView.jsx',
  'src/components/ai/ChatPanel.jsx',
  'src/components/ai/CorrectionView.jsx',
  'src/components/ai/MockExamView.jsx',
  'src/components/PronunciationView.jsx',
  'src/components/pron/ConnectedSpeech.jsx',
  'src/components/pron/MinimalPairs.jsx',
  'src/components/QueuePanel.jsx',
  'src/components/VideoPanel.jsx',
  'src/components/LibraryView.jsx',
  'src/components/GenerateModal.jsx',
  'src/components/ExplainDrawer.jsx',
  'src/components/ConfirmDialog.jsx',
];

test('2.6.4 translate：命中返回译文，缺译返回原文，参数替换', () => {
  assert.equal(translate(en, '导入文件'), 'Import file');
  assert.equal(translate(en, '没有这个词条'), '没有这个词条');
  assert.equal(translate(en, '{n} 句', { n: 12 }), '12 sentences');
  assert.equal(translate(null, '{n} 句', { n: 3 }), '3 句');
  assert.equal(translate(en, '{n} 句', {}), '{n} sentences');
});

test('2.6.4 已接入的组件里每个 t() 都有英文；顶栏标签和引导文案也有', () => {
  const missing = [];
  for (const f of DONE) {
    const src = fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
    for (const m of src.matchAll(/\btr?\('((?:[^'\\]|\\.)+)'/g)) {
      const k = m[1].replace(/\\(.)/g, '$1');
      if (!en[k]) missing.push(`${f}: ${k}`);
    }
  }
  const app = fs.readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8');
  for (const m of app.matchAll(/label: '([^']+)'/g)) if (!en[m[1]]) missing.push(`TABS: ${m[1]}`);
  for (const s of TOUR_STEPS) for (const k of [s.title, s.body]) if (!en[k]) missing.push(`tour: ${k}`);
  assert.deepEqual(missing, []);
});

test('2.6.4 英文词条不含中文、不为空，占位符和中文一致', () => {
  for (const [k, v] of Object.entries(en)) {
    assert.ok(v && !/[\u4e00-\u9fa5]/.test(v), k);
    assert.deepEqual((v.match(/\{\w+\}/g) || []).sort(), (k.match(/\{\w+\}/g) || []).sort(), k);
  }
});

test('2.6.4 主进程抛出的中文错误、notify 里的中文提示都有英文', () => {
  const missing = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.(js|jsx)$/.test(e.name)) {
        const src = fs.readFileSync(p, 'utf8');
        for (const m of src.matchAll(/(?:throw new Error|notify)\(\s*'([^']*[\u4e00-\u9fa5][^']*)'(?=\s*[,)])/g)) {
          if (!/^(ERROR|EMPTY)\|/.test(m[1]) && !en[m[1]]) missing.push(`${p}: ${m[1]}`);
        }
      }
    }
  };
  const root = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  walk(root + 'electron');
  walk(root + 'src');
  assert.deepEqual(missing, []);
});

test('2.6.4 「前半句：原因」拼接的提示，前半句都有英文', () => {
  const missing = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.jsx?$/.test(e.name)) {
        for (const m of fs.readFileSync(p, 'utf8').matchAll(/'([^'\n]*[\u4e00-\u9fa5][^'\n]*：)' \+/g))
          if (!en[m[1]]) missing.push(`${p}: ${m[1]}`);
      }
    }
  };
  walk(new URL('../../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  assert.deepEqual(missing, []);
});

// 故意保留中文的字面量：拿来和数据比较/排序的值，不是界面文字
const KEEP_ZH = new Set(['英音', '爱尔兰音', '美音', '澳音', '加音', '新西兰音', '南非音', '印度音']);
test('2.6.4 已接入组件里剩下的中文字符串字面量（模块级标签等，在用的地方翻译）也都有英文', () => {
  const unesc = (s) => s.replace(/\\(.)/g, '$1');
  const miss = [];
  for (const f of DONE) {
    for (const line of fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8').split('\n')) {
      const st = line.trim();
      if (/^(\/\/|\*|\/\*|import )/.test(st)) continue;
      const code = line.split(' // ')[0];
      for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) {
        const v = unesc(m[1]);
        if (/[\u4e00-\u9fa5]/.test(v) && !KEEP_ZH.has(v) && !en[v]) miss.push(f + ': ' + v);
      }
    }
  }
  assert.deepEqual(miss, []);
});
