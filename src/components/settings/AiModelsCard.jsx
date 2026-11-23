import React, { useCallback, useEffect, useState } from 'react';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { t as tr } from '../../i18n/index.js';
import { getPlatform } from '../../platform/index.js';
import { useStore } from '../../store.js';

/**
 * 设置页「AI 模型」卡片（规划 2.2.5）：添加多个 OpenAI 兼容服务、按用途指定、测试连通、看用量。
 * API Key 只进不出：已保存的 Key 不回显，输入框留空表示不改。
 */
const api = getPlatform();

function Field({ label, help, children }) {
  return (
    <div className="field">
      <div>
        <div className="field-label">{label}</div>
        {help ? <div className="field-help">{help}</div> : null}
      </div>
      <div>{children}</div>
    </div>
  );
}

function fmt(n) {
  if (n >= 10000) return (n / 10000).toFixed(1) + ' 万';
  return String(n);
}

export default function AiModelsCard({ notify }) {
  const [presets, setPresets] = useState([]);
  const [data, setData] = useState(null);
  const [usage, setUsage] = useState(null);
  const [adding, setAdding] = useState('deepseek');
  const [edit, setEdit] = useState(null); // { provider, apiKey, isNew }
  const [tests, setTests] = useState({});
  const [confirmDel, setConfirmDel] = useState(null);
  const alertLimit = useStore((s) => (s.settings && Number(s.settings.llmUsageAlert)) || 0);
  const [alertDraft, setAlertDraft] = useState(null);

  const refresh = useCallback(async () => {
    if (!api || !api.llmList) return;
    const [l, u] = await Promise.all([api.llmList(), api.llmUsage()]);
    setData(l);
    setUsage(u);
  }, []);

  useEffect(() => {
    if (!api || !api.llmPresets) return;
    api
      .llmPresets()
      .then(setPresets)
      .catch(() => {});
    refresh().catch(() => {});
  }, [refresh]);

  if (!data) return null;
  const err = (e) => notify && notify((e && e.message) || String(e), 'error');
  const presetOf = (id) => presets.find((p) => p.preset === id) || {};

  function startAdd() {
    const pre = presetOf(adding);
    setEdit({
      isNew: true,
      apiKey: '',
      provider: { preset: pre.preset, name: pre.name, baseUrl: pre.baseUrl, model: pre.model, needsKey: pre.needsKey },
    });
  }

  async function saveEdit() {
    try {
      const key = edit.apiKey ? edit.apiKey : edit.isNew ? '' : undefined;
      const r = await api.llmSave(edit.provider, key);
      setData(r);
      setEdit(null);
      notify && notify(tr('已保存'));
    } catch (e) {
      err(e);
    }
  }

  async function test(id) {
    setTests((t) => ({ ...t, [id]: { running: true } }));
    try {
      const r = await api.llmTest(id);
      setTests((t) => ({ ...t, [id]: { ok: true, msg: tr('可用：{a}（{b} ms）', { a: r.text || 'OK', b: r.ms }) } }));
    } catch (e) {
      setTests((t) => ({
        ...t,
        [id]: {
          ok: false,
          msg: String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''),
        },
      }));
    }
    refresh();
  }

  async function setRoute(route, value) {
    try {
      setData(await api.llmRoutes({ ...data.routes, [route]: value || undefined }));
    } catch (e) {
      err(e);
    }
  }

  const providers = data.providers;
  const routeEntries = Object.entries(data.routeNames || {});

  return (
    <div className="setting-card ai-models">
      <h3>{tr('AI 模型')}</h3>
      <p className="setting-desc">
        {tr(
          'AI 讲解、纠错、对话陪练、生成素材和「大模型翻译」都走这里。你自己选服务商（DeepSeek、通义千问、豆包、Kimi、智谱、OpenAI、Claude、Gemini、Grok 等，或本机运行的 Ollama 和任何 OpenAI 兼容接口）。',
        )}
        {tr('用的是你自己的个人 API Key，调用费用由服务商向你收取；本软件不提供也不代付。不配置也能正常使用其它功能。')}{' '}
        {data.secrets && data.secrets.encrypted ? (
          tr('API Key 加密保存在本机（Windows 凭据保护），不会写进设置文件；换电脑后需要重新填写。')
        ) : (
          <span className="ai-warn">
            {tr(
              'API Key 不会写进设置文件；这台电脑上系统加密不可用，所以只在本次运行期间保存在内存里，关掉程序后要重新填写。',
            )}
          </span>
        )}
      </p>

      {providers.length ? (
        <div className="ai-list">
          {providers.map((p) => {
            const t = tests[p.id];
            return (
              <div className="ai-row" key={p.id} data-id={p.id}>
                <div className="ai-row-main">
                  <div className="ai-row-name">
                    {p.name}
                    <span className={'ai-key ' + (p.hasKey || !p.needsKey ? 'ok' : 'missing')}>
                      {p.needsKey
                        ? p.hasKey
                          ? tr('Key 已保存')
                          : p.keyStale
                            ? tr('地址改了，请重新填 Key')
                            : tr('缺 Key')
                        : tr('无需 Key')}
                    </span>
                  </div>
                  <div className="ai-row-sub">
                    {p.model || tr('（未填模型名）')} · {p.baseUrl || tr('（未填接口地址）')}
                  </div>
                  {t ? (
                    <div className={'ai-test ' + (t.running ? '' : t.ok ? 'ok' : 'bad')}>
                      {t.running ? tr('测试中…') : t.msg}
                    </div>
                  ) : null}
                </div>
                <div className="ai-row-actions">
                  <button className="btn sm" onClick={() => test(p.id)} disabled={t && t.running}>
                    {tr('测试')}
                  </button>
                  <button className="btn sm" onClick={() => setEdit({ isNew: false, apiKey: '', provider: { ...p } })}>
                    {tr('编辑')}
                  </button>
                  <button className="btn sm ai-del" onClick={() => setConfirmDel(p)}>
                    {tr('删除')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="setting-desc ai-empty">{tr('还没有添加模型服务。')}</p>
      )}

      {edit ? (
        <div className="ai-edit">
          <Field label={tr('名称')}>
            <input
              type="text"
              value={edit.provider.name}
              onChange={(e) => setEdit({ ...edit, provider: { ...edit.provider, name: e.target.value } })}
            />
          </Field>
          <Field label={tr('接口地址')} help={tr('OpenAI 兼容地址，一般以 /v1 结尾')}>
            <input
              type="text"
              value={edit.provider.baseUrl}
              placeholder="https://api.example.com/v1"
              onChange={(e) => setEdit({ ...edit, provider: { ...edit.provider, baseUrl: e.target.value } })}
            />
          </Field>
          <Field
            label={tr('模型名')}
            help={presetOf(edit.provider.preset).hint ? tr(presetOf(edit.provider.preset).hint) : ''}
          >
            <input
              type="text"
              value={edit.provider.model}
              onChange={(e) => setEdit({ ...edit, provider: { ...edit.provider, model: e.target.value } })}
            />
          </Field>
          <Field label="API Key" help={edit.provider.needsKey ? '' : tr('本机 Ollama 不需要 Key，可以留空')}>
            <input
              type="password"
              value={edit.apiKey}
              placeholder={
                !edit.isNew && providers.find((p) => p.id === edit.provider.id && p.hasKey)
                  ? tr('已保存（留空表示不改）')
                  : 'sk-…'
              }
              onChange={(e) => setEdit({ ...edit, apiKey: e.target.value })}
            />
          </Field>
          <div className="ai-edit-foot">
            <button className="btn" onClick={() => setEdit(null)}>
              {tr('取消')}
            </button>
            <button className="btn primary" onClick={saveEdit}>
              {tr('保存')}
            </button>
          </div>
        </div>
      ) : (
        <Field label={tr('添加服务')}>
          <div className="inline">
            <select value={adding} onChange={(e) => setAdding(e.target.value)}>
              {presets.map((p) => (
                <option key={p.preset} value={p.preset}>
                  {p.name}
                  {p.primary
                    ? p.verified
                      ? tr('（推荐 · 已验证）')
                      : tr('（推荐 · 主测）')
                    : p.tested || p.verified
                      ? ''
                      : tr('（未验证）')}
                </option>
              ))}
            </select>
            <button className="btn sm primary" onClick={startAdd}>
              {tr('添加')}
            </button>
          </div>
          <p className="setting-desc ai-unverified">
            {tr(
              '推荐用 DeepSeek：它是主用服务，已用真实 Key 验证过（连通、流式、JSON 模式、错 Key 提示），自动测试也按 DeepSeek 的接口做。其它服务按 OpenAI 兼容协议实现，可以用但不做测试（标「未验证」），加好后可以点「测试」自己试一下。',
            )}
          </p>
        </Field>
      )}

      {providers.length ? (
        <>
          <div className="ai-sub-title">{tr('按用途指定')}</div>
          {routeEntries.map(([route, name]) => (
            <Field key={route} label={name}>
              <select value={data.routes[route] || ''} onChange={(e) => setRoute(route, e.target.value)}>
                <option value="">
                  {tr('默认（{a}）', { a: (providers.find((p) => p.id === data.defaultId) || providers[0]).name })}
                </option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value="off">{tr('不使用 AI')}</option>
              </select>
            </Field>
          ))}
        </>
      ) : null}

      {usage ? (
        <p className="setting-desc ai-usage">
          {tr('用量：今天 {a} 次请求、约 {b} tokens；近 30 天 {c} 次、约 {d}', {
            a: usage.today.requests,
            b: fmt(usage.today.prompt + usage.today.completion),
            c: usage.range.requests,
            d: fmt(usage.range.prompt + usage.range.completion),
          })}{' '}
          {tr('tokens。费用以服务商账单为准。')}
        </p>
      ) : null}
      {usage ? (
        <div className="ai-usage-alert">
          <label>
            {tr('每天用量超过')}{' '}
            <input
              type="number"
              min="0"
              step="10000"
              className="ai-usage-limit"
              style={{ width: 110 }}
              value={alertDraft ?? (alertLimit || '')}
              placeholder={tr('不提醒')}
              onChange={(e) => setAlertDraft(e.target.value)}
              onBlur={() => {
                if (alertDraft == null) return;
                const n = Math.max(0, Math.floor(Number(alertDraft) || 0));
                setAlertDraft(null);
                if (n !== alertLimit) useStore.getState().patchSettings({ llmUsageAlert: n }).catch(err);
              }}
            />{' '}
            {tr('tokens 时提醒我（留空或 0 = 不提醒；只提醒，不会停用 AI）')}
          </label>
          {alertLimit && usage.today.prompt + usage.today.completion >= alertLimit ? (
            <span className="ai-usage-over">{tr('今天已超过')}</span>
          ) : null}
        </div>
      ) : null}

      {confirmDel ? (
        <ConfirmDialog
          title={tr('删除模型服务')}
          message={tr('确定删除「{a}」吗？保存的 API Key 也会一起删除。', { a: confirmDel.name })}
          confirmText={tr('删除')}
          danger
          onCancel={() => setConfirmDel(null)}
          onConfirm={async () => {
            const id = confirmDel.id;
            setConfirmDel(null);
            try {
              setData(await api.llmRemove(id));
            } catch (e) {
              err(e);
            }
          }}
        />
      ) : null}
    </div>
  );
}
