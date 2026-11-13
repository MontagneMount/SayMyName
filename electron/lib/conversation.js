/**
 * AI 对话陪练（规划 2.2.1，第一版：文字对话）
 * - 角色定义：content/roles/*.json（安装包里在 resources/roles），字段见 loadRoles。
 * - buildMessages：角色设定 + 通用规则（每轮 ≤ 3 句、保持角色、按 CEFR 等级控制难度、以问题结尾推动对话）+ 最近的对话历史。
 * - createSentenceSplitter：把流式输出按句切开（Mr. / e.g. / 3.5 / ... 不切），给下一步「分句 TTS 边说边播」用。
 * - toTranscript：对话结束后转成可以导入为素材的英文文本。
 */
const fs = require('fs');
const path = require('path');

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const MAX_HISTORY = 24; // 最多带最近 24 条消息（约 12 轮）
const MAX_USER_CHARS = 1000;

const LEVEL_HINT = {
  A1: 'Use very simple words and very short sentences (CEFR A1).',
  A2: 'Use simple everyday words and short sentences (CEFR A2). Avoid idioms.',
  B1: 'Use clear, common English (CEFR B1). Explain any less common word in simple English.',
  B2: 'Speak naturally (CEFR B2), with some common idioms and varied sentence structures.',
  C1: 'Speak naturally and fluently (CEFR C1), as you would with an advanced speaker.',
  C2: 'Speak exactly as you would with a native speaker (CEFR C2).',
};

function cleanRole(j, file = '') {
  if (!j || typeof j !== 'object') return null;
  const id = String(j.id || path.basename(file, '.json') || '').trim();
  if (!id || !/^[a-z0-9_-]{1,40}$/i.test(id)) return null;
  const persona = String(j.persona || '').trim();
  if (!persona) return null;
  return {
    id,
    name: String(j.name || id).slice(0, 60),
    nameZh: String(j.nameZh || j.name || id).slice(0, 30),
    level: LEVELS.includes(j.level) ? j.level : 'B1',
    voice: String(j.voice || ''),
    scene_zh: String(j.scene_zh || '').slice(0, 200),
    persona: persona.slice(0, 1500),
    opening: String(j.opening || '').slice(0, 400),
    order: Number.isFinite(j.order) ? j.order : 99,
  };
}

/** 读取若干目录下的角色（前面的目录优先，同 id 不重复） */
function loadRoles(dirs = []) {
  const seen = new Map();
  for (const d of dirs) {
    let files = [];
    try {
      files = fs.readdirSync(d).filter((f) => f.endsWith('.json'));
    } catch (_) {
      continue;
    }
    for (const f of files.sort()) {
      try {
        const r = cleanRole(JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')), f);
        if (r && !seen.has(r.id)) seen.set(r.id, r);
      } catch (_) {}
    }
  }
  return [...seen.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** 自定义场景：用户用中文或英文描述，套一个通用角色 */
function customRole({ scene = '', level = 'B1' } = {}) {
  const s = String(scene || '')
    .trim()
    .slice(0, 600);
  return {
    id: 'custom',
    name: 'Custom',
    nameZh: '自定义场景',
    level: LEVELS.includes(level) ? level : 'B1',
    voice: '',
    scene_zh: s,
    persona: `Play the other person in this role-play scene described by the learner (it may be written in Chinese): "${s}". Choose a suitable name and personality for yourself.`,
    opening: '',
    order: 999,
  };
}

function systemPrompt(role, level) {
  const lv = LEVELS.includes(level) ? level : role.level;
  return [
    role.persona,
    'You are talking with an English learner whose first language is Chinese, to help them practise speaking.',
    'Rules:',
    '- Always reply in English and stay in character. Never say you are an AI unless asked directly.',
    '- Keep each reply short: 1 to 3 sentences, like real spoken conversation. No lists, no markdown, no emojis.',
    '- Usually end with a question or a prompt so the learner keeps talking.',
    `- ${LEVEL_HINT[lv]}`,
    "- Do not correct the learner's grammar during the conversation (there is a separate correction report). If you really cannot understand, ask them to say it again in a natural way.",
    '- If the learner writes in Chinese, gently answer in English and encourage them to try in English.',
  ].join('\n');
}

/**
 * @param {object} role
 * @param {{role:'user'|'assistant', content:string}[]} history 包括开场白（assistant）
 */
function buildMessages(role, history = [], { level } = {}) {
  const clean = (Array.isArray(history) ? history : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
    .map((m) => ({
      role: m.role,
      content: String(m.content)
        .trim()
        .slice(0, m.role === 'user' ? MAX_USER_CHARS : 2000),
    }));
  let recent = clean.slice(-MAX_HISTORY);
  // 有些服务要求 system 后第一条是 user：开场白（assistant）在最前面时，换成一句旁白
  const msgs = [{ role: 'system', content: systemPrompt(role, level) }];
  if (recent.length && recent[0].role === 'assistant') {
    msgs.push({ role: 'user', content: '(The conversation starts. Please begin.)' });
  }
  msgs.push(...recent);
  if (!recent.length || recent[recent.length - 1].role !== 'user') {
    msgs.push({ role: 'user', content: '(Please start the conversation with a short greeting and a question.)' });
  }
  return msgs;
}

const ABBR = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|a\.m|p\.m|U\.S|U\.K|No)\.$/i;

/** 流式分句：push(delta) 每凑够一句调一次 onSentence(sentence)；end() 把剩下的也发出去 */
function createSentenceSplitter(onSentence) {
  let buf = '';
  function flush(final) {
    for (;;) {
      const re = /([.!?。！？]+)(["'’”)]*)(\s+|$)/g;
      let m;
      let cut = -1;
      while ((m = re.exec(buf))) {
        const end = m.index + m[1].length + m[2].length;
        const head = buf.slice(0, end);
        // 句号后面还没来字（流式中途），等下一段再判断
        if (!m[3] && !final) break;
        if (m[1] === '.' && ABBR.test(head)) continue;
        if (m[1] === '.' && /\d\.$/.test(head) && /^\d/.test(buf.slice(end))) continue;
        cut = end + m[3].length;
        break;
      }
      if (cut < 0) break;
      const s = buf.slice(0, cut).trim();
      buf = buf.slice(cut);
      if (s) onSentence(s);
    }
    if (final) {
      const rest = buf.trim();
      buf = '';
      if (rest) onSentence(rest);
    }
  }
  return {
    push(delta) {
      buf += String(delta || '');
      flush(false);
    },
    end() {
      flush(true);
    },
  };
}

/** 对话 → 素材文本：每条消息一段；开场白也算。返回 { title, text, turns } */
function toTranscript(role, history = [], { date = new Date() } = {}) {
  const msgs = (history || []).filter((m) => m && String(m.content || '').trim());
  const text = msgs.map((m) => String(m.content).trim().replace(/\s+/g, ' ')).join('\n\n');
  const p = (n) => String(n).padStart(2, '0');
  const title = `对话 · ${role.nameZh || role.name} · ${date.getMonth() + 1}/${date.getDate()} ${p(date.getHours())}:${p(date.getMinutes())}`;
  return {
    title,
    text,
    turns: msgs.length,
    userText: msgs
      .filter((m) => m.role === 'user')
      .map((m) => m.content.trim())
      .join(' '),
  };
}

module.exports = {
  loadRoles,
  cleanRole,
  customRole,
  buildMessages,
  systemPrompt,
  createSentenceSplitter,
  toTranscript,
  LEVELS,
  MAX_HISTORY,
};
