/** 2.6.5 新手引导：步骤定义 + 定位计算（纯函数，单元测试覆盖）。步骤绑定在稳定的 data-tour 属性上，不依赖样式类名。 */

export const TOUR_STEPS = [
  {
    target: 'import',
    title: '1 / 6 导入素材',
    body: '从这里导入音频、视频、PDF、字幕或者直接粘贴英文；「更多来源」还能导入网页文章、播客和 epub。也可以去「素材库」装内置的示范包。',
  },
  {
    target: 'play',
    title: '2 / 6 点句子播放',
    body: '每一句都能单独播放；第一次打开自动导入的示范「Welcome to Shadowing」已经配好音，不联网也能马上听。点句子本身选中它，空格键播放 / 暂停，左右方向键换句。',
  },
  {
    target: 'shadow',
    title: '3 / 6 跟读评分',
    body: '点麦克风跟着读一遍，读完自动识别并打分：准确度、流利度、完整度，还会标出读错的词。',
  },
  {
    target: 'score',
    title: '4 / 6 看评分卡',
    body: '分数出现在这里，点开能看逐词的评分卡和历史记录，用 A/B 对比自己和原声。',
  },
  { target: 'tab-spelling', title: '5 / 6 听写', body: '「听写拼写」逐句听写当前素材，自动对比、标出拼错的地方。' },
  {
    target: 'tab-vocab',
    title: '6 / 6 生词本',
    body: '学习时点任意单词可以查词、加入生词本；这里按间隔重复安排复习。帮助菜单里可以随时重新打开本引导。',
  },
];

/** 卡片放在高亮区域下方，放不下就放上方；水平方向不超出窗口 */
export function placeCard(rect, card, view, gap = 12) {
  const below = rect.bottom + gap + card.height <= view.height;
  const top = below ? rect.bottom + gap : Math.max(gap, rect.top - gap - card.height);
  const left = Math.min(Math.max(gap, rect.left), Math.max(gap, view.width - card.width - gap));
  return { top: Math.round(top), left: Math.round(left), side: below ? 'below' : 'above' };
}

/** 找第 i 步之后（含）第一个页面上存在的步骤；dir = 1 往后，-1 往前；都不存在返回 -1 */
export function nextAvailable(steps, i, dir, exists) {
  for (let k = i; k >= 0 && k < steps.length; k += dir) if (exists(steps[k].target)) return k;
  return -1;
}
