import * as React from 'react'
import {
  Button, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, Input,
  Menu, SegmentedControl, Switch
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { endpointParts, limits, modes } from '../src/preferences.js'
import { addressOf, changes } from './form.js'
import style from './settings.css'

export const inject = ['slots', 'configForms', 'remote', 'remote.credentials']
const id = 'flower-press'
const choices = {
  local: ['保守', '只收起重复进度，适合查看构建日志。'],
  balanced: ['平衡', '也收起长表中间的行，追问时可回读。'],
  shadow: ['预演', '只记录估算结果，不折叠或回读原文。'],
  off: ['暂停', '停止整理和回读，保留原有折叠。']
}
const modeOptions = modes.map(value => ({ value, label:choices[value][0], title:choices[value][1] }))
const services = [
  {id:'off', label:'关闭，仅本地'},
  {id:'dsh', label:'独立 Jev API'},
  {id:'env', label:'沿用启动环境'}
]

function Flower({size = 24}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32" fill="none">
    {[0, 72, 144, 216, 288].map(angle => <ellipse key={angle} cx="16" cy="8.5" rx="6" ry="7"
      fill="#668df1" transform={'rotate(' + angle + ' 16 16)'} />)}
    <circle cx="16" cy="16" r="4.3" fill="#ffe39b" stroke="white" strokeWidth="1.6" />
  </svg>
}

function Group({title, children}) {
  const heading = React.useId()
  return <section aria-labelledby={heading}>
    <h3 id={heading}>{title}</h3>
    <div className="fp-card">{children}</div>
  </section>
}

function Row({label, hint, children, className=''}) {
  return <div className={'fp-row '+className}>
    <div className="fp-text">{label}<div className="fp-hint">{hint}</div></div>
    {children}
  </div>
}

// Use the same anchored, portaled menu as the DSH language setting. The
// host owns selection marks, positioning, dismissal and focus restoration.
function ServiceMenu({value, disabled, onChange}) {
  const [open, setOpen] = React.useState(false)
  const close = React.useCallback(() => setOpen(false),[])
  const selected = services.find(item=>item.id === value)
  return <Menu open={open && !disabled} portal align="end" items={services} selectedId={value}
    onClose={close} onSelect={id => { close(); if (id !== value) onChange(id) }}
    anchor={<button type="button" className="fp-selector" aria-haspopup="menu" disabled={disabled}
      aria-expanded={open && !disabled} aria-label={'判断服务，'+selected.label} onClick={() => setOpen(v=>!v)}>
      {selected.label}<IconChevronDownOutlineRegular />
    </button>} />
}

function NumberRow({field, label, hint, values, edit, locked}) {
  const [min,max] = limits[field]
  const value = values[field]
  const change = delta => edit(field,Math.min(max,Math.max(min,Math.trunc(Number(value)) + delta)))
  return <Row label={label} hint={hint+' 范围 '+min+'–'+max+'。'}>
    <div className="fp-stepper">
      <input type="number" min={min} max={max} step="1" required disabled={locked} aria-label={label}
        value={value} onChange={e => edit(field, e.target.value)} />
      <span className="fp-arrows">
        <button type="button" aria-label={'增加'+label} disabled={locked || value >= max} onClick={()=>change(1)}>
          <IconChevronUpOutlineRegular size={9}/>
        </button>
        <button type="button" aria-label={'减少'+label} disabled={locked || value <= min} onClick={()=>change(-1)}>
          <IconChevronDownOutlineRegular size={9}/>
        </button>
      </span>
    </div>
  </Row>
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
      <Input className="fp-password" ref={password} type="password" aria-label="Jev API 密钥" autoComplete="new-password"
        disabled={locked || busy || !info?.writable} placeholder={info?.saved ? '输入新密钥可替换' : '输入 Jev 服务商提供的 API Key'} />
      <Button variant="outline" disabled={locked || busy || !info?.writable} onClick={() => write(false)}>保存密钥</Button>
      {info?.saved && <Button disabled={locked || busy || !info.writable} onClick={() => write(true)}>
        {confirm ? '确认移除' : '移除密钥'}</Button>}
    </div>
    <small>密钥由 DSH 单独保存。保存或移除立即生效，恢复默认不会撤销。</small>
    {error && <div role="alert">{error} <Button size="sm" onClick={() => {setError(''); setReload(n=>n+1)}}>重新检查</Button></div>}
  </div>
}

function Settings({store, api}) {
  const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [draft, setDraft] = React.useState(null)
  const [saving, setSaving] = React.useState(false)
  const [message, setMessage] = React.useState('')
  const [readyRef, setReadyRef] = React.useState(null)
  const tabs = React.useId()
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
  const number = (field,label,hint) => <NumberRow {...{field,label,hint,values,edit,locked}} />
  const serviceHint = inactive ? '预演和暂停期间不会发出请求。'
    : jev === 'off' ? '选择「独立 Jev API」可设置专用地址和密钥。'
    : '会发送问题末尾和候选行，可能含私有内容并产生费用。'
  return <div className="flower-press">
    <style>{style}</style>
    <div className="fp-heading">
      <h2>勿忘我 · Flower Press</h2>
      <small>当前 · {choices[state.value.mode][0]}</small>
    </div>
    <Group title="上下文整理">
      <Row className="fp-mode" label="整理方式" hint={modes.map(key =>
        <div key={key} role="tabpanel" hidden={mode !== key}
          id={tabs+'-'+key+'-panel'} aria-labelledby={tabs+'-'+key}>{choices[key][1]}</div>)}>
        <SegmentedControl id={tabs} label="整理方式" value={mode} options={modeOptions} disabled={locked}
          onChange={key=>edit('mode',key)} />
      </Row>
      {number('recent','保留最近几条工具结果','勿忘我会跳过这些结果。')}
    </Group>
    <Group title="Jev 辅助判断">
      <Row label="判断服务" hint={serviceHint} className="fp-service">
        <ServiceMenu value={jev} disabled={locked} onChange={id=>edit('jev',id)} />
      </Row>
      {remote && <div className="fp-connection">
        <div className="fp-endpoint">
          <label className="fp-field">Jev API 地址
            <Input type="url" disabled={locked} autoComplete="off" spellCheck="false" value={values.jevUrl}
              placeholder="https://api.example.com/v1" onChange={e => edit('jevUrl',e.target.value)} />
          </label>
          <label className="fp-field">端口（选填）
            <Input type="text" inputMode="numeric" aria-label="Jev 端口" disabled={locked || !parts}
              placeholder={/^http:\/\//i.test(values.jevUrl) ? '80' : '443'} value={parts?.port ?? ''}
              onChange={e => {
                const value = e.target.value
                if (/^\d*$/.test(value)) edit('jevUrl',parts.withPort(value))
              }}/>
          </label>
        </div>
        <small className="fp-route">{address
          ? <>请求将发往 <code>{address.base}/systemone</code></>
          : '填写 Jev 专用地址，保留版本路径。地址中已有的端口会自动填入。'}</small>
        {address
          ? <Credential key={address.ref} api={api} address={address} onStatus={setReadyRef} locked={locked}/>
          : <label className="fp-field">Jev API 密钥
              <Input type="password" disabled autoComplete="new-password" placeholder="请先填写有效的 Jev API 地址" />
            </label>}
        <label className="fp-field">模型名称
          <Input type="text" disabled={locked} spellCheck="false" value={values.jevModel}
            onChange={e => edit('jevModel',e.target.value)} />
        </label>
      </div>}
      {jev === 'env' && <div className="fp-env">启动时设置 FP_ENABLE_JEV=1、FP_JEV_URL 和 FP_JEV_KEY。地址中可以带端口。没有配置时只用本地匹配。</div>}
      {jev !== 'off' && number('jevTimeout','请求超时（毫秒）','超过时限改用本地匹配。')}
    </Group>
    <Group title="整理频率与日志">
      {number('minChars','最短输出长度（字符）','只折叠达到此长度的新结果。')}
      {number('interval','每积累几条结果检查一次','收到新消息时也会检查。')}
      <Row label="记录整理统计" hint="只记录数量与估算值。预演时始终记录。">
        <Switch label="记录整理统计" disabled={locked || mode === 'shadow'} checked={mode === 'shadow' || values.stats}
          onChange={next=>edit('stats',next)} />
      </Row>
    </Group>
    <div className="fp-footer">
      <div className="fp-controls">
        <Button variant="outline" disabled={locked || (!draft && !Object.keys(state.user ?? {}).length)} onClick={reset}>恢复默认</Button>
        <div role="status" className={error ? 'fp-warning' : undefined}>{status()}</div>
        {draft && <Button disabled={saving} onClick={discard}>放弃修改</Button>}
        <Button variant="primary" className="fp-save" disabled={locked || !ops.length || !!error || needsKey} onClick={save}>
          {saving ? '保存中…' : '保存设置'}</Button>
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
