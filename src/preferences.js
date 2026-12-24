// Shared by the DSH host and the settings page. No environment or secrets here.
export const modes = ['local', 'balanced', 'shadow', 'off']
export const limits = {
  recent: [1, 12, 2],
  minChars: [8192, 100000, 8192],
  interval: [2, 30, 6],
  jevTimeout: [500, 10000, 3500]
}
export const modelPattern = /^(?!sk-)[a-z0-9][a-z0-9._:/-]{0,127}$/i
export const basePattern = /^(?:(?:https:\/\/|http:\/\/(?=(?:127\.0\.0\.1|localhost|\[::1\])(?:[:/]|$)))(?!.*\bsk-)[^\s?#@\\]{1,240})?$/i

// The address and port inputs edit the same value. Keep explicit port text
// until save so typing a default port or an incomplete number is predictable.
export function endpointParts(input) {
  const match = /^(https?:\/\/(?:\[[\da-f:.]+\]|[^\s/\\:?#@]+))(?::([^/]*))?(\/.*)?$/i.exec(input.trim())
  if (!match) return
  const [,origin,port = '',path = ''] = match
  return {port, withPort: value => origin + (value ? ':' + value : '') + path}
}

export function validPort(value) {
  return value === '' || (/^[0-9]{1,5}$/.test(value) && Number(value) > 0 && Number(value) <= 65535)
}

// Bind the credential to the entire normalized API base, including its path.
// Never look up arbitrary credential names supplied by a profile or project.
export function destination(input) {
  const parts = endpointParts(input)
  if (!parts || !validPort(parts.port) || !basePattern.test(input)) throw Error('Invalid Jev API base')
  const url = new URL(input)
  const local = url.protocol === 'http:' && ['127.0.0.1','[::1]','localhost'].includes(url.hostname)
  if ((!local && url.protocol !== 'https:') || !url.hostname || url.username || url.password || url.search || url.hash ||
      /\/systemone\/*$/i.test(url.pathname)) throw Error('Invalid Jev API base')
  const base = url.href.replace(/\/+$/, '')
  if (!basePattern.test(base)) throw Error('Invalid Jev API base')
  const ref = 'FLOWER_PRESS_JEV_' + Array.from(new TextEncoder().encode(base), b => b.toString(16).padStart(2, '0')).join('')
  return { base, ref }
}
