// 3.3 浏览器插件：点工具栏按钮导入整个视频；右键菜单可以只导入当前位置往后 1 / 3 分钟。
// 只读当前标签页的地址和视频播放位置，用 mshadow:// 协议交给桌面端，桌面端会弹确认框。
const PROTOCOL = 'mshadow';

function buildUrl(url, start, end) {
  const q = new URLSearchParams({ url });
  if (start != null && end != null) {
    q.set('start', String(Math.max(0, Math.floor(start))));
    q.set('end', String(Math.ceil(end)));
  }
  return `${PROTOCOL}://import?${q.toString()}`;
}

async function currentTime(tabId) {
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const v = [...document.querySelectorAll('video')].sort(
          (a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight,
        )[0];
        return v ? { t: v.currentTime, d: v.duration } : null;
      },
    });
    return r && r.result;
  } catch (_) {
    return null;
  }
}

async function send(tab, minutes) {
  if (!tab || !/^https?:/.test(tab.url || '')) return;
  let start = null;
  let end = null;
  if (minutes) {
    const v = await currentTime(tab.id);
    if (v) {
      start = v.t;
      end = Math.min(v.t + minutes * 60, Number.isFinite(v.d) && v.d > 0 ? v.d : Infinity);
      if (!Number.isFinite(end) || end - start < 1) end = start + minutes * 60;
    }
  }
  chrome.tabs.update(tab.id, { url: buildUrl(tab.url, start, end) });
}

if (typeof chrome !== 'undefined' && chrome.runtime) {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({ id: 'ms-all', title: '送到 M-shadow Studio：整个视频', contexts: ['page', 'video'] });
    chrome.contextMenus.create({
      id: 'ms-1',
      title: '送到 M-shadow Studio：从当前位置起 1 分钟',
      contexts: ['page', 'video'],
    });
    chrome.contextMenus.create({
      id: 'ms-3',
      title: '送到 M-shadow Studio：从当前位置起 3 分钟',
      contexts: ['page', 'video'],
    });
  });
  chrome.contextMenus.onClicked.addListener((info, tab) => send(tab, { 'ms-1': 1, 'ms-3': 3 }[info.menuItemId] || 0));
  chrome.action.onClicked.addListener((tab) => send(tab, 0));
}

if (typeof module !== 'undefined') module.exports = { buildUrl };
