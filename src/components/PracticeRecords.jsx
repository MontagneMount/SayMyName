import React, { useCallback, useEffect, useState } from 'react';
import ConfirmDialog from './ConfirmDialog.jsx';
import { t as tr } from '../i18n/index.js';
import { getPlatform } from '../platform/index.js';
import { useStore } from '../store.js';
import { safeName, stamp } from '../lib/practiceSummary.js';

const TYPE_LABEL = { retell: '复述练习', chat: '对话练习' };

/** Q90 练习记录：保存过的复述 / 对话摘要列表；点一条看摘要，可以删除、导出 Markdown */
export default function PracticeRecords({ onClose }) {
  const notify = useStore((s) => s.notify);
  const [items, setItems] = useState(null);
  const [cur, setCur] = useState(null); // { id, at, type, topic, summary }
  const [confirmDel, setConfirmDel] = useState(null);

  const reload = useCallback(async () => {
    try {
      setItems(await getPlatform().practiceList());
    } catch (_) {
      setItems([]);
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);

  async function open(id) {
    try {
      setCur(await getPlatform().practiceGet(id));
    } catch (e) {
      notify(tr('读取失败：') + ((e && e.message) || e), 'error');
    }
  }
  async function exportMd() {
    try {
      const f = await getPlatform().saveText(
        `${safeName(tr(TYPE_LABEL[cur.type]))}-${safeName(cur.topic)}-${stamp(new Date(cur.at)).slice(0, 10)}.md`,
        cur.summary,
      );
      if (f) notify(tr('已导出 Markdown'), 'success');
    } catch (e) {
      notify(tr('保存失败：') + ((e && e.message) || e), 'error');
    }
  }
  async function del(id) {
    try {
      await getPlatform().practiceRemove(id);
      if (cur && cur.id === id) setCur(null);
      await reload();
      notify(tr('已删除这条练习记录'), 'success');
    } catch (e) {
      notify((e && e.message) || tr('删除失败'), 'error');
    }
  }

  return (
    <div className="modal-mask pr-mask" onClick={onClose}>
      <div className="modal pr-modal" role="dialog" aria-label={tr('练习记录')} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{tr('练习记录')}</div>
        <div className="pr-grid">
          <div className="pr-list" role="list">
            {items && !items.length ? (
              <div className="pr-empty">{tr('还没有练习记录。复述或对话结束后点「保存练习摘要」就会出现在这里。')}</div>
            ) : null}
            {(items || []).map((r) => (
              <button
                key={r.id}
                role="listitem"
                className={`pr-item ${cur && cur.id === r.id ? 'on' : ''}`}
                data-id={r.id}
                onClick={() => open(r.id)}
              >
                <span className="pr-item-top">
                  <span className={`pr-type ${r.type}`}>{tr(TYPE_LABEL[r.type])}</span>
                  <span className="pr-date">{stamp(new Date(r.at))}</span>
                </span>
                <span className="pr-topic">{r.topic || tr('（无主题）')}</span>
              </button>
            ))}
          </div>
          <div className="pr-detail">
            {cur ? (
              <>
                <div className="pr-detail-head">
                  <span className="pr-detail-title">
                    {tr(TYPE_LABEL[cur.type])} · {cur.topic}
                  </span>
                  <span className="pr-detail-actions">
                    <button className="btn sm pr-export" onClick={exportMd}>
                      {tr('导出 Markdown')}
                    </button>
                    <button className="btn sm pr-danger pr-del" onClick={() => setConfirmDel(cur)}>
                      {tr('删除')}
                    </button>
                  </span>
                </div>
                <pre className="pr-body">{cur.summary}</pre>
              </>
            ) : (
              <div className="pr-empty">{tr('点左边的一条查看摘要')}</div>
            )}
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn pr-close" onClick={onClose}>
            {tr('关闭')}
          </button>
        </div>
      </div>
      {confirmDel ? (
        <ConfirmDialog
          title={tr('删除练习记录')}
          message={tr('确定删除这条练习记录吗？删除后不能恢复（已导出的 Markdown 文件不受影响）。')}
          confirmText={tr('删除')}
          danger
          onCancel={() => setConfirmDel(null)}
          onConfirm={() => {
            const id = confirmDel.id;
            setConfirmDel(null);
            del(id);
          }}
        />
      ) : null}
    </div>
  );
}
