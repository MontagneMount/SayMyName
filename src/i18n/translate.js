/** 2.6.4 查词典 + 填参数（纯函数）：缺译时原样返回中文 key */
export function translate(dict, s, params) {
  let out = (dict && dict[s]) || s;
  if (params) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
  return out;
}
