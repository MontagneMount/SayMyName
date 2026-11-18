/**
 * Q90：练习记录。用户在复述 / 对话里点「保存练习摘要」时，存一条 { 日期、练习类型、主题、摘要（Markdown） }，
 * 软件里能重新打开、删除，也能导出成 Markdown 文件（导出走 text:save）。只存文字，不存录音。
 * 数据文件：userdata/practice-records.json，最多 500 条（超出时丢最旧的），摘要最长 200 KB。
 */
const crypto = require('crypto');
const { readJson, writeJsonAtomic } = require('./jsonfile');

const TYPES = ['retell', 'chat'];
const MAX_RECORDS = 500;
const MAX_SUMMARY = 200 * 1024;

function createRecords(file, { now = () => new Date(), makeId = () => crypto.randomBytes(6).toString('hex') } = {}) {
  let list = null;
  const load = () => {
    if (!list) {
      const raw = readJson(file, { records: [] });
      list = (Array.isArray(raw.records) ? raw.records : []).filter(
        (r) => r && typeof r.id === 'string' && TYPES.includes(r.type) && typeof r.summary === 'string',
      );
    }
    return list;
  };
  const save = () => writeJsonAtomic(file, { version: 1, records: load() });

  /** @returns {{ id, at, type, topic }} */
  function add({ type, topic, summary } = {}) {
    if (!TYPES.includes(type)) throw new Error('练习类型不对');
    const text = String(summary || '').slice(0, MAX_SUMMARY);
    if (!text.trim()) throw new Error('摘要是空的');
    const rec = {
      id: makeId(),
      at: now().toISOString(),
      type,
      topic: String(topic || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120),
      summary: text,
    };
    const l = load();
    l.push(rec);
    if (l.length > MAX_RECORDS) l.splice(0, l.length - MAX_RECORDS);
    save();
    return meta(rec);
  }
  const meta = (r) => ({ id: r.id, at: r.at, type: r.type, topic: r.topic, chars: r.summary.length });
  /** 新的在前；不带摘要正文 */
  const listAll = () => [...load()].reverse().map(meta);
  const get = (id) => load().find((r) => r.id === id) || null;
  function remove(id) {
    const l = load();
    const i = l.findIndex((r) => r.id === id);
    if (i < 0) return false;
    l.splice(i, 1);
    save();
    return true;
  }
  return { add, list: listAll, get, remove };
}

module.exports = { createRecords, TYPES, MAX_RECORDS, MAX_SUMMARY };
