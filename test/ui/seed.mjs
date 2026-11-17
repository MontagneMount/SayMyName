// 界面自检共用（跨平台版，和 _seed.ps1 内容一致）：在临时目录里造一份带两篇素材、旧格式跟读记录和一批生词的数据目录。
// 用法：node test/ui/seed.mjs → 打印目录路径；或 import { seedDataDir } from './seed.mjs'
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function seedDataDir(base = os.tmpdir()) {
  const data = fs.mkdtempSync(path.join(base, 'ms-e2e-'));
  const media = path.join(data, 'media', 'd_e2etest1');
  const rec = path.join(data, 'recordings', 'd_e2etest1');
  fs.mkdirSync(media, { recursive: true });
  fs.mkdirSync(rec, { recursive: true });
  fs.writeFileSync(path.join(media, 'audio.wav'), 'x\n');
  fs.writeFileSync(path.join(rec, 's1-1.wav'), 'x\n');
  // 老格式（2.1.5 之前）的跟读记录：启动时应被迁移到 recordings/d_e2etest1/index.json
  const scores = [62, 71, 88];
  const recs = scores.map((score, i) => {
    const wavPath = path.join(rec, `s1-old${i}.wav`);
    fs.writeFileSync(wavPath, 'x\n');
    return {
      id: `rold${i}`,
      at: `2026-11-${String(8 + i).padStart(2, '0')}T02:00:00Z`,
      wavPath,
      duration: 1.2,
      score,
      result: { score, breakdown: { accuracy: score, fluency: 70, volume: 80 }, stats: { wpm: 100 + 10 * i } },
    };
  });
  const store = {
    settings: { autoTranslate: false, autoTts: false },
    lastDocId: 'd_e2etest1',
    spellingStats: {},
    docs: [
      {
        id: 'd_e2etest1',
        title: 'E2E delete test',
        sourceType: 'text',
        createdAt: '2026-11-13T00:00:00Z',
        playbackPath: null,
        duration: 0,
        hasTiming: false,
        segments: [
          {
            id: 's1',
            text: 'Hello world.',
            zh: '你好，世界。',
            start: 0,
            end: 1.5,
            lastScore: 88,
            bestScore: 88,
            recordings: recs,
          },
          { id: 's2', text: 'This is a test.', zh: '这是一个测试。', start: 1.5, end: 3 },
        ],
      },
      {
        id: 'd_e2etest2',
        title: 'Second sample',
        sourceType: 'text',
        createdAt: '2026-11-12T00:00:00Z',
        playbackPath: null,
        duration: 0,
        hasTiming: false,
        segments: [{ id: 's1', text: 'Practice makes perfect.', start: 0, end: 1.5 }],
      },
    ],
  };
  fs.writeFileSync(path.join(data, 'store.json'), JSON.stringify(store, null, 2));
  const list = [
    ['abandon', 'v. 放弃；抛弃', 'They had to abandon the car.'],
    ['benefit', 'n. 好处 v. 有益于', 'Exercise will benefit your health.'],
    ['curious', 'adj. 好奇的', 'Children are curious about everything.'],
    ['decline', 'v. 下降；拒绝', 'Sales declined last year.'],
    ['efficient', 'adj. 高效的', 'This is an efficient method.'],
    // 多放几个词：明暗两轮都要有“新词”可背（第一轮复习过的词这时还没到期）
    ['gather', 'v. 聚集；收集', 'People gather in the square.'],
    ['honest', 'adj. 诚实的', 'Please give me an honest answer.'],
    ['improve', 'v. 改进；提高', 'Reading will improve your English.'],
    ['journey', 'n. 旅程', 'The journey took three hours.'],
    ['narrow', 'adj. 狭窄的', 'The street is very narrow.'],
    ['observe', 'v. 观察', 'Scientists observe the stars.'],
    ['prefer', 'v. 更喜欢', 'I prefer tea to coffee.'],
    ['rapid', 'adj. 快速的', 'The city saw rapid growth.'],
    ['silent', 'adj. 沉默的', 'The room was silent.'],
    ['tidy', 'adj. 整洁的', 'Keep your desk tidy.'],
    ['valuable', 'adj. 宝贵的', 'Time is valuable.'],
    ['wander', 'v. 漫步；闲逛', 'We wander around the old town.'],
  ];
  const words = {};
  list.forEach(([word, zh, sentence], i) => {
    const d = String(Math.min(i + 1, 12)).padStart(2, '0');
    words[word] = { word, zh, sentence, wrong: 1, peek: 0, seen: 1, correct: 0, createdAt: `2026-11-${d}T08:00:00Z` };
  });
  fs.writeFileSync(path.join(data, 'vocab.json'), JSON.stringify({ words }, null, 2));
  return data;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(seedDataDir());
