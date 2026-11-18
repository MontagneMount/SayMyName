import React, { useEffect, useState } from 'react';
import { useStore } from '../store.js';
import { t as tr } from '../i18n/index.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { getPlatform } from '../platform/index.js';

const fmt = (sec) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

/** 3.3 浏览器插件发来的导入请求：网页也能伪造这种链接，所以一定先确认，不静默导入 */
export default function ProtocolImport() {
  const [queue, setQueue] = useState([]);
  const importUrl = useStore((s) => s.importUrl);
  useEffect(() => {
    const api = getPlatform();
    if (!api || !api.onProtocolImport) return undefined;
    const add = (r) => r && setQueue((q) => (q.length >= 5 ? q : q.concat(r)));
    api
      .protocolPending()
      .then((list) => (list || []).forEach(add))
      .catch(() => {});
    return api.onProtocolImport(add);
  }, []);
  const req = queue[0];
  if (!req) return null;
  const next = () => setQueue((q) => q.slice(1));
  let host = req.url;
  try {
    host = new URL(req.url).hostname;
  } catch (_) {}
  const part = req.range ? tr('只导入 {a} – {b} 这一段', { a: fmt(req.start), b: fmt(req.end) }) : tr('导入整个视频');
  return (
    <ConfirmDialog
      title={tr('从浏览器导入视频')}
      message={
        <div className="proto-import">
          <div className="proto-host">{host}</div>
          <div className="proto-url">{req.url}</div>
          <div className="proto-part">{part}</div>
          <div className="proto-tip">
            {tr('这个请求来自浏览器插件（网页也能发出这种请求）。确认是你自己点的再导入。')}
          </div>
        </div>
      }
      confirmText={tr('导入')}
      onConfirm={() => {
        useStore.setState({ importRange: req.range || '' });
        importUrl(req.url);
        next();
      }}
      onCancel={next}
    />
  );
}
