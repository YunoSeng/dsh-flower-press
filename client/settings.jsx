import * as React from 'react'
import { endpointParts, limits, modes } from '../src/preferences.js'
import { addressOf, changes } from './form.js'
import style from './settings.css'

export const inject = ['slots', 'configForms', 'remote', 'remote.credentials']
const id = 'flower-press'
const choices = {
  local: ['保守', '折叠重复进度，适合构建日志。'],
  balanced: ['平衡', '收起长表中间的行，追问可回读。'],
  shadow: ['预演', '只记录估算结果，不改上下文。'],
  off: ['暂停', '停止整理和回读，保留原有折叠。']
}

function Flower({size = 24}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32" fill="none">
    {[0, 72, 144, 216, 288].map(angle => <ellipse key={angle} cx="16" cy="8.5" rx="6" ry="7"
      fill="#668df1" transform={'rotate(' + angle + ' 16 16)'} />)}
    <circle cx="16" cy="16" r="4.3" fill="#ffe39b" stroke="white" strokeWidth="1.6" />
  </svg>
}

function NumberRow({field, label, hint, values, edit}) {
  const [min,max] = limits[field]
  return <label className="fp-row">
    <span>{label}<small>{hint} 范围 {min}–{max}。</small></span>
    <input type="number" min={min} max={max} step="1" required aria-label={label}
      value={values[field]} onChange={e => edit(field, e.target.value)} />
  </label>
}

// The credential service performs its own writes, separately from the draft.
// Never request the old value. A change of destination remounts this editor.
function Credential({api, address, onStatus, locked}) {
  const [info, setInfo] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [confirm, setConfirm] = React.useState(false)
  const [error, setError] = React.useState('')
  const [reload, setReload] = React.useState(0)
  const password = React.useRef(null)
  const ref = address.ref
  React.useEffect(() => {
    let active = true
    const timer = setTimeout(async () => {
      try {
        const result = await api.describe([ref])
        if (!result.ok || !result.value[ref]) throw Error()
        if (!active) return
        const {configured,source,writable} = result.value[ref]
        const saved = configured && source === 'file'
        setInfo({saved, writable})
        onStatus(saved ? ref : null)
      } catch {
        if (active) {
          setError('无法查询 DSH 凭据。请检查连接。')
          onStatus(null)
        }
      }
    }, 250)
    const unsubscribe = api.subscribe(() => { if (active) setReload(n=>n+1) })
    return () => { active = false; clearTimeout(timer); unsubscribe() }
  }, [api,ref,onStatus,reload])

  async function write(remove) {
    if (remove && !confirm) return setConfirm(true)
    const value = password.current.value.trim()
    if (!remove && (!value || /\s/.test(value))) return setError('请填写不含空格或换行的密钥。')
    password.current.value = ''
    setBusy(true)
    setError('')
    try {
      const result = remove ? await api.unset(ref) : await api.set(ref,value)
      if (!result.ok) throw Error()
      if (!password.current) return
      setInfo({...info, saved:!remove})
      onStatus(remove ? null : ref)
    } catch {
      setError('DSH 未确认这次凭据操作，请重新检查。')
    } finally {
      setConfirm(false)
      setBusy(false)
    }
  }
  return <div className="fp-key">
    Jev API 密钥
    <small role="status">{busy ? '正在更新密钥…' : !info ? error ? '' : '正在检查密钥…' : info.saved ? '此地址已保存密钥' : '此地址尚未保存密钥'}</small>
    <div className="fp-controls">
      <input ref={password} type="password" aria-label="Jev API 密钥" autoComplete="new-password"
        disabled={locked || busy || !info?.writable} placeholder={info?.saved ? '输入新密钥可替换' : '输入 Jev 服务商提供的 API Key'} />
      <button type="button" disabled={locked || busy || !info?.writable} onClick={() => write(false)}>保存密钥</button>
      {info?.saved && <button type="button" disabled={locked || busy || !info.writable} onClick={() => write(true)}>
        {confirm ? '确认移除' : '移除密钥'}</button>}
    </div>
    <small>密钥单独保存在运行 DSH 的电脑上。保存或移除立即生效，放弃草稿和恢复默认不会撤销这项操作。</small>
    {error && <div role="alert">{error} <button type="button" onClick={() => {setError(''); setReload(n=>n+1)}}>重新检查</button></div>}
  </div>
}

function Settings({store, api}) {
  const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [draft, setDraft] = React.useState(null)
  const [saving, setSaving] = React.useState(false)
  const [message, setMessage] = React.useState('')
  const [readyRef, setReadyRef] = React.useState(null)
  const radio = React.useId()
  if (state.status !== 'ready' || !state.value) return <p role="status">{state.status === 'loading'
    ? '正在读取勿忘我设置…' : '设置暂不可用，请检查插件是否已启用。'}</p>
  const values = draft?.values ?? state.value
  const {mode,jev} = values
  const address = addressOf(values.jevUrl)
  const parts = endpointParts(values.jevUrl)
  const {ops,error} = changes(state,draft)
  const remote = jev === 'dsh'
  const inactive = mode === 'off' || mode === 'shadow'
  const needsKey = remote && !inactive && (!address || readyRef !== address.ref)
  const locked = saving || !state.writable
  function status() {
    if (!state.writable) return '当前设置为只读。'
    if (error) return error
    if (needsKey) return '先为这个地址保存密钥，或关闭 Jev。'
    if (message) return message
    if (draft?.reset && ops.length) return '保存后恢复默认或继承的设置，已存密钥不会删除。'
    if (ops.length) return '有未保存的修改。'
    return '保存后应用到当前 DSH 配置下的会话。'
  }
  const discard = () => { setDraft(null); setMessage('') }
  function edit(field,value) {
    setMessage('')
    if (field === 'jev' || (field === 'jevUrl' && addressOf(value)?.ref !== address?.ref)) setReadyRef(null)
    setDraft({revision:state.revision, ...draft, values:{...values,[field]:value}})
  }
  function reset() {
    setMessage('')
    if (state.base.jev !== jev || addressOf(state.base.jevUrl)?.ref !== address?.ref) setReadyRef(null)
    setDraft({revision:state.revision, values:{...state.base}, reset:true})
  }
  async function save() {
    if (locked || !ops.length || error || needsKey) return
    setSaving(true)
    try {
      if (!await store.mutate(ops,draft.revision)) throw Error()
      setDraft(null)
      setMessage('已保存，下次检查生效。')
    } catch {
      setMessage('未确认保存，草稿已保留。请检查连接或重新读取设置。')
    } finally { setSaving(false) }
  }
  const number = (field,label,hint) => <NumberRow {...{field,label,hint,values,edit}} />
  return <div className="flower-press">
    <style>{style}</style>
    <div className="fp-heading">
      <Flower /><h2>勿忘我 <small>Flower Press</small></h2>
      <span>当前 · {choices[state.value.mode][0]}</span>
    </div>
    <p>只整理当前会话里的旧工具输出。已折叠的内容不会因切换模式自动展开。</p>
    <fieldset disabled={locked}>
      <legend>整理方式</legend>
      <div className="fp-modes">
        {modes.map(key => <label key={key}>
          <input type="radio" name={radio} checked={mode === key} onChange={() => edit('mode',key)} />
          <span>{choices[key][0]}<small>{choices[key][1]}</small></span>
        </label>)}
      </div>
      <div className="fp-box">{number('recent','保留最近几条工具结果','勿忘我会跳过这些结果。')}</div>
      <details className="fp-box">
        <summary>整理频率与日志</summary>
        {number('minChars','最短输出长度（字符）','只折叠达到此长度的新候选。')}
        {number('interval','每积累几条结果检查一次','助手连续工作时使用。发新消息时也会检查。')}
        <label className="fp-row"><span>记录整理统计<small>只写入数量与估算值。预演模式始终记录。</small></span>
          <input type="checkbox" checked={values.stats} onChange={e => edit('stats',e.target.checked)} /></label>
      </details>
      <details className="fp-box">
        <summary>Jev 辅助判断 <small>{inactive ? '当前模式不发送' : jev === 'off' ? '关闭' : remote ? '独立 Jev API' : '启动环境'}</small></summary>
        <p>Jev 单独连接，不读取或更改主模型的地址和密钥。启用后会发送问题末尾和部分候选行，可能含私有内容并产生费用。</p>
        <label className="fp-row">判断服务
          <select value={jev} onChange={e => edit('jev',e.target.value)}>
            <option value="off">关闭，仅本地</option><option value="dsh">独立 Jev API</option>
            <option value="env">沿用启动环境</option>
          </select>
        </label>
        {jev !== 'env' && <>
          {!remote && <p>要接入外部服务，请先在上方选择「独立 Jev API」。</p>}
          <div className="fp-endpoint">
            <label className="fp-field">Jev API 地址
              <input type="url" disabled={!remote} autoComplete="off" spellCheck="false" value={values.jevUrl}
                placeholder="https://api.example.com/v1" onChange={e => edit('jevUrl',e.target.value)} />
            </label>
            <label className="fp-field">端口（选填）
              <input type="text" inputMode="numeric" aria-label="Jev 端口" disabled={!remote || !parts}
                placeholder={/^http:\/\//i.test(values.jevUrl) ? '80' : '443'} value={parts?.port ?? ''}
                onChange={e => {
                  const value = e.target.value
                  if (/^\d*$/.test(value)) edit('jevUrl',parts.withPort(value))
                }}/>
            </label>
          </div>
          {remote && <small className="fp-route">{address
            ? <>请求将发往 <code>{address.base}/systemone</code></>
            : '粘贴服务商提供的地址，保留版本路径。地址中已有的端口会自动填入。'}</small>}
          {remote && address
            ? <Credential key={address.ref} api={api} address={address} onStatus={setReadyRef} locked={locked}/>
            : <label className="fp-field">Jev API 密钥
                <input type="password" disabled autoComplete="new-password" placeholder="请先填写有效的 Jev API 地址" />
              </label>}
        </>}
        {remote &&
          <label className="fp-field">模型名称
            <input type="text" spellCheck="false" value={values.jevModel} onChange={e => edit('jevModel',e.target.value)} />
          </label>
        }
        {jev === 'env' && <p>启动时设置 FP_ENABLE_JEV=1、FP_JEV_URL 和 FP_JEV_KEY。地址中可以带端口。没有配置时只用本地匹配。</p>}
        {jev !== 'off' && number('jevTimeout','请求超时（毫秒）','超过时限改用本地匹配。')}
      </details>
    </fieldset>
    <div className="fp-footer">
      <div role="status">{status()}</div>
      <div className="fp-controls">
        <button type="button" disabled={locked || (!draft && !Object.keys(state.user ?? {}).length)} onClick={reset}>恢复默认</button>
        <span style={{flex:1}} />
        {draft && <button type="button" disabled={saving} onClick={discard}>放弃修改</button>}
        <button type="button" className="fp-save" disabled={locked || !ops.length || !!error || needsKey} onClick={save}>
          {saving ? '保存中…' : '保存设置'}</button>
      </div>
    </div>
  </div>
}

export function apply(ctx) {
  const form = ctx.configForms.get(id)
  const store = {
    subscribe: listener => form.subscribe(listener), getSnapshot: () => form.getSnapshot(),
    mutate: (ops,revision) => form.mutate(ops,revision)
  }
  const api = {
    describe: refs => ctx.remote.credentials.describe(refs),
    set: (ref,value) => ctx.remote.credentials.set(ref,value),
    unset: ref => ctx.remote.credentials.unset(ref),
    subscribe: fn => ctx.remote.$on('credentials/reference-updated',fn)
  }
  const Page = () => <Settings store={store} api={api}/>
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name:'settings.section', id, label:() => '勿忘我 · FP', order:60
  }, Page))
  ctx.slots.inject('settings.section.icon', () => ctx.slots.register({name:'settings.section.icon', id}, Flower))
}
