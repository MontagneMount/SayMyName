/** AI 功能的渲染进程小工具（规划 2.2.4 起） */

/** 主进程抛回来的错误形如 "Error invoking remote method 'ai:explain': Error: NO_KEY|「DeepSeek」还没填 API Key" */
export function parseAiError(e) {
  const msg = String((e && e.message) || e || '');
  const m = /([A-Z_]+)\|([\s\S]*)$/.exec(msg);
  return m ? { code: m[1], message: m[2].trim() } : { code: 'ERROR', message: msg.replace(/^.*?Error:\s*/, '') };
}
