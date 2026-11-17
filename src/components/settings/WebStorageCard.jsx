import React, { useEffect, useState } from 'react';
import { t as tr } from '../../i18n/index.js';
import { getPlatform } from '../../platform/index.js';

const mb = (n) =>
  n == null
    ? '—'
    : n === 0
      ? '0 MB'
      : n >= 1024 * 1024 * 1024
        ? `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`
        : `${Math.max(0.1, n / 1024 / 1024).toFixed(1)} MB`;

/** 3.2 网页版设置：素材和录音存在浏览器里，显示占用并能清理没有素材的旧录音（Q83） */
export default function WebStorageCard({ notify }) {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    getPlatform()
      .webStorageInfo()
      .then(setInfo)
      .catch(() => setInfo(null));
  useEffect(() => {
    load();
  }, []);
  const cleanup = async () => {
    setBusy(true);
    try {
      const r = await getPlatform().webCleanup();
      notify &&
        notify(
          r.removed ? tr('清理了 {a} 条录音，释放 {b}', { a: r.removed, b: mb(r.bytes) }) : tr('没有需要清理的录音'),
        );
      await load();
    } finally {
      setBusy(false);
    }
  };
  // 3.2 备份 / 搬家（Q84）：全部素材导出成一个 .mspack（只含文字和时间轴），换浏览器或桌面版都能导入
  const exportAll = async () => {
    setBusy(true);
    try {
      const r = await getPlatform().packExport({});
      notify && notify(tr('已下载素材包 {a}（{b} 篇，只含文字和时间轴）', { a: r.file, b: r.docs }));
    } catch (e) {
      notify && notify(e.message || tr('导出失败'), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="setting-card web-storage-card">
      <h3>{tr('浏览器存储')}</h3>
      <p className="setting-desc">
        {tr(
          '网页版的素材、设置和跟读录音都存在这个浏览器里；清除浏览器数据或换浏览器就没了，请定期「导出全部素材」备份（录音不在包里）。',
        )}
      </p>
      {info ? (
        <div className="web-storage-line">
          {tr('素材 {a} 篇 · 录音 {b} 条（{c}）', { a: info.docs, b: info.recs, c: mb(info.recBytes) })}
          {info.used != null && info.quota ? (
            <span className="web-storage-quota">
              {tr(' · 本站已用 {a} / 可用约 {b}', { a: mb(info.used), b: mb(info.quota) })}
            </span>
          ) : null}
          {info.backend !== 'indexeddb' ? (
            <span className="web-storage-warn">{tr(' · 当前浏览器不能长期保存（隐私模式？），关掉页面就没了')}</span>
          ) : null}
        </div>
      ) : (
        <div className="web-storage-line">{tr('读取中…')}</div>
      )}
      <button
        className="btn sm web-export-all"
        disabled={busy || !info || !info.docs}
        onClick={exportAll}
        title={tr('换浏览器或换电脑前备份；桌面版也能导入')}
      >
        {tr('导出全部素材')}
      </button>{' '}
      <button className="btn sm web-cleanup" disabled={busy} onClick={cleanup} title={tr('删掉素材已经不在的录音')}>
        {tr('清理无主录音')}
      </button>
    </div>
  );
}
