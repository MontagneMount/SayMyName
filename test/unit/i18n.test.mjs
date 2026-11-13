import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../../src/i18n/translate.js';
import { TOUR_STEPS } from '../../src/lib/tour.js';

const en = JSON.parse(fs.readFileSync(new URL('../../src/i18n/locales/en.json', import.meta.url), 'utf8'));
// 已经接入多语言的组件：里面所有 t('…') / tr('…') 都必须有英文
const DONE = [
  'src/App.jsx',
  'src/components/Sidebar.jsx',
  'src/components/AboutModal.jsx',
  'src/components/SourcesModal.jsx',
  'src/components/Tour.jsx',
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
    for (const m of src.matchAll(/\btr?\('([^']+)'/g)) if (!en[m[1]]) missing.push(`${f}: ${m[1]}`);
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
