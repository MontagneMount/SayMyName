/**
 * Q90 练习记录 IPC
 * practice:add    ({ type, topic, summary }) → { id, at, type, topic, chars }
 * practice:list   () → [{ id, at, type, topic, chars }]（新的在前）
 * practice:get    ({ id }) → { id, at, type, topic, summary } | null
 * practice:remove ({ id }) → boolean
 */
const path = require('path');
const { createRecords } = require('../lib/practiceRecords');

function register(ipcMain, ctx) {
  let rec = null;
  const get = () => (rec = rec || createRecords(path.join(ctx.getDirs().base, 'practice-records.json')));
  ipcMain.handle('practice:add', (e, p = {}) => get().add(p));
  ipcMain.handle('practice:list', () => get().list());
  ipcMain.handle('practice:get', (e, { id } = {}) => get().get(String(id || '')));
  ipcMain.handle('practice:remove', (e, { id } = {}) => get().remove(String(id || '')));
  return { get };
}

module.exports = { register };
