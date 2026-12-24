import { destination, endpointParts, limits, modelPattern, validPort } from '../src/preferences.js'

export function addressOf(input) {
  try { return destination(input.trim().replace(/\/systemone\/*$/, '')) } catch { return undefined }
}

// The draft contains only settings. A password never enters a settings patch.
export function changes(snapshot, draft) {
  const ops = []
  if (!draft) return {ops}
  if (draft.revision !== snapshot.revision) return {ops, error:'其他窗口已修改设置。请放弃本页草稿，查看新设置后再修改。'}
  const values = {...draft.values}
  if (values.jev !== 'dsh' && !draft.reset) {
    // Turning Jev off must still work after an invalid address or timeout edit.
    values.jevUrl = snapshot.value.jevUrl
    values.jevModel = snapshot.value.jevModel
    if (values.jev === 'off') values.jevTimeout = snapshot.value.jevTimeout
  }
  for (const [field, [min,max]] of Object.entries(limits)) {
    values[field] = Number(values[field])
    if (!Number.isInteger(values[field]) || values[field] < min || values[field] > max) {
      return {ops, error:'请在标明的范围内填写整数。'}
    }
  }
  if (values.jev === 'dsh') {
    const parts = endpointParts(values.jevUrl)
    if (parts && !validPort(parts.port)) return {ops, error:'端口请留空或填写 1 到 65535 的整数。'}
    const address = addressOf(values.jevUrl)
    if (!address) return {ops, error:'请填 Jev 专用的 HTTPS 地址，不要包含密钥或查询参数。仅本机支持 HTTP。'}
    values.jevUrl = address.base
    values.jevModel = values.jevModel.trim()
    if (!modelPattern.test(values.jevModel)) return {ops, error:'请检查 Jev 模型名，例如 jev-latest。'}
  }
  for (const [field, value] of Object.entries(values)) {
    if (draft.reset && value === snapshot.base[field]) {
      if (Object.hasOwn(snapshot.user ?? {}, field)) ops.push({op:'unset', path:[field]})
    } else if (value !== snapshot.value[field]) {
      ops.push({op:'set', path:[field], value})
    }
  }
  return {ops}
}
