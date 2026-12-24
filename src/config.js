import z from '@deepseek-ai/schemastery'
import { basePattern, destination, limits, modelPattern, modes } from './preferences.js'
import { jevClient } from './jev.js'

const env = process.env
export const Config = z.object({
  mode: z.union(modes).default(modes.includes(env.FP_MODE) ? env.FP_MODE : 'local').volatile(),
  stats: z.boolean().default(env.FP_STATS === '1').volatile(),
  jev: z.union(['off', 'dsh', 'env']).default(env.FP_ENABLE_JEV === '1' ? 'env' : 'off').volatile(),
  jevUrl: z.string().pattern(basePattern).default('').volatile(),
  jevModel: z.string().pattern(modelPattern).default('jev-latest').volatile(),
  ...Object.fromEntries(Object.entries(limits).map(([key,[min,max,value]]) =>
    [key, z.number().step(1).min(min).max(max).default(value).volatile()]))
})

export function snapshot(config) {
  return Object.fromEntries(Object.entries(Config.dict).map(([key]) => [key, config[key].get()]))
}

// Keep startup credentials separate. A UI change can never redirect the
// environment key to a custom base. DSH keys are resolved on each request.
export function ranker(settings, credentials, startup = env, transport = fetch) {
  const { mode, jev, jevUrl, jevModel, jevTimeout } = settings
  if (mode !== 'local' && mode !== 'balanced') return
  if (jev === 'env' && startup.FP_ENABLE_JEV === '1') {
    const judge = jevClient(startup, transport)
    if (judge) return (query, rows, signal) => judge(query, rows, signal, jevTimeout)
  }
  if (jev !== 'dsh') return
  return async (query, rows, signal) => {
    const {base, ref} = destination(jevUrl)
    const credential = await credentials()?.resolve(ref)
    signal?.throwIfAborted()
    if (credential?.source !== 'file' || !credential.value) throw Error('Missing DSH credential')
    const judge = jevClient({FP_JEV_URL:base, FP_JEV_KEY:credential.value, FP_JEV_MODEL:jevModel}, transport)
    return judge(query, rows, signal, jevTimeout)
  }
}
