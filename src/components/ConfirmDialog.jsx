import React, { useEffect, useRef } from 'react';

/**
 * 应用内确认弹窗，用来替代 window.confirm()。
 * 原生 confirm/alert 在 Electron（Windows）上关闭后，页面里的输入框会拿不到焦点，
 * 直到窗口重新获得焦点才恢复——这就是“删除素材后粘贴/导入短暂锁死”的原因。
 */
export default function ConfirmDialog({
  title = '确认',
  message,
  confirmText = '确定',
  cancelText = '取消',
  danger = false,
  onConfirm,
  onCancel,
}) {
  const okRef = useRef(null);

  useEffect(() => {
    try {
      okRef.current && okRef.current.focus();
    } catch (_) {}
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel && onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="modal-mask" onClick={() => onCancel && onCancel()}>
      <div className="modal confirm-modal" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{title}</div>
        {message ? <div className="modal-hint">{message}</div> : null}
        <div className="modal-foot">
          <button className="btn" onClick={() => onCancel && onCancel()}>
            {cancelText}
          </button>
          <button
            ref={okRef}
            className={`btn primary ${danger ? 'danger' : ''}`}
            onClick={() => onConfirm && onConfirm()}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
