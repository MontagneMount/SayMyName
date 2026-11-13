/** JSON 文件读写。写入统一走原子写：先写同目录的 .tmp 文件，再 rename 覆盖，断电或崩溃时不会留下半截文件。 */
const fs = require('fs');
const path = require('path');

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    // Windows 上目标文件偶尔被杀毒软件/索引服务占用，rename 会 EPERM/EBUSY：退回直接覆盖写
    try {
      fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    } finally {
      try {
        fs.unlinkSync(tmp);
      } catch (_) {}
    }
  }
}

module.exports = { readJson, writeJsonAtomic };
