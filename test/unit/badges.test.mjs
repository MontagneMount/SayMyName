import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { METRICS, ruleMet, evaluateBadges, newlyUnlocked, buildMetrics } from '../../src/lib/badges.js';

const defs = JSON.parse(fs.readFileSync(new URL('../../content/badges.json', import.meta.url), 'utf8')).badges;

test('badges.json：至少 20 个、id 唯一、指标和运算符都合法', () => {
  assert.ok(defs.length >= 20);
  assert.equal(new Set(defs.map((d) => d.id)).size, defs.length);
  for (const d of defs) {
    assert.ok(d.name && d.desc && d.icon, d.id);
    assert.ok(d.rule.metric in METRICS, `${d.id} 指标 ${d.rule.metric}`);
    assert.ok(['>=', '>', '<=', '=='].includes(d.rule.op), d.id);
  }
});

test('每个徽章：刚好达标解锁，差一点不解锁', () => {
  for (const d of defs) {
    const v = d.rule.value;
    const just = { [d.rule.metric]: d.rule.op === '>' ? v + 1 : v };
    const almost = { [d.rule.metric]: d.rule.op === '>' ? v : v - 1 };
    assert.equal(ruleMet(d.rule, just), true, `${d.id} 刚好达标`);
    assert.equal(ruleMet(d.rule, almost), false, `${d.id} 差一点`);
  }
});

test('未知指标 / 运算符不成立；已解锁的不再算新解锁；进度封顶 0.99', () => {
  assert.equal(ruleMet({ metric: 'nope', op: '>=', value: 0 }, { nope: 5 }), false);
  assert.equal(ruleMet({ metric: 'attempts', op: '!=', value: 0 }, { attempts: 5 }), false);
  const m = { attempts: 150 };
  const fresh = newlyUnlocked(defs, m, { 'first-shadow': '2026-11-01' }).map((d) => d.id);
  assert.deepEqual(fresh, ['shadow-100']);
  const ev = evaluateBadges(defs, m, {});
  assert.equal(ev.find((d) => d.id === 'shadow-1000').progress, 0.15);
  assert.equal(ev.find((d) => d.id === 'shadow-100').unlocked, true);
});

test('buildMetrics：平均分不到 50 句时为 0；连续天数来自打卡记录', () => {
  const days = {};
  for (const k of ['2026-11-10', '2026-11-11', '2026-11-12'])
    days[k] = { day: k, seconds: 3600, minutes: 60, attempts: 30 };
  const m = buildMetrics({
    summary: { totals: { attempts: 40, avgScore: 90 }, activeDays: 3, vocab: { total: 5, mastered: 1 } },
    days,
    settings: {},
    today: '2026-11-12',
  });
  assert.equal(m.avgScore50, 0);
  assert.equal(m.longestStreak, 3);
  assert.equal(m.vocabTotal, 5);
  const m2 = buildMetrics({ summary: { totals: { attempts: 60, avgScore: 88 } }, days: {}, today: '2026-11-12' });
  assert.equal(m2.avgScore50, 88);
});
