import { useEffect, useState } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import type { McpServerRow, McpState } from '../types'
import { SignInDialog } from './Connectors'
import { useAct } from './toast'
import { Badge, Button, Dialog, Field, Icon, Switch } from './ui'

const BASE = '/api/manage/mcp'

/** Where a key goes and the key itself. The value is sent once, stored in the vault, and never comes back. */
function KeyFields({ header, setHeader, value, setValue }: { header: string; setHeader: (v: string) => void; value: string; setValue: (v: string) => void }) {
  const t = useT()
  return (
    <div className="two">
      <Field label={t('mk_header')} hint={t('mk_headerHint')}>
        <input value={header} onChange={(e) => setHeader(e.target.value)} dir="ltr" maxLength={64} spellCheck={false} />
      </Field>
      <Field label={t('mk_keyLabel')} hint={t('mk_keyHint')}>
        <input type="password" value={value} onChange={(e) => setValue(e.target.value)} dir="ltr" autoComplete="off" spellCheck={false} />
      </Field>
    </div>
  )
}

/** "Enter key": the answer to a server that refused us. */
function KeyDialog({ s, onClose, set }: { s: McpServerRow; onClose: () => void; set: (m: McpState) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [header, setHeader] = useState(s.keyHeader ?? 'Authorization')
  const [key, setKey] = useState('')
  return (
    <Dialog title={t('mk_keyTitle', { name: s.name })} onClose={onClose}>
      <KeyFields header={header} setHeader={setHeader} value={key} setValue={setKey} />
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button
          kind="primary"
          disabled={!key.trim() || !header.trim() || !!busy}
          onClick={() => void act('key', () => api<McpState>('PUT', `${BASE}/${encodeURIComponent(s.name)}/key`, { header: header.trim(), key }), t('mk_saved')).then((r) => r && (set(r), onClose()))}
        >
          {t('save')}
        </Button>
      </div>
    </Dialog>
  )
}

function AddDialog({ state, onClose, onAdded }: { state: McpState; onClose: () => void; onAdded: (s: McpState, signIn?: string) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [name, setName] = useState('')
  const [input, setInput] = useState('')
  const [auth, setAuth] = useState<'none' | 'key' | 'oauth'>('none')
  const [header, setHeader] = useState('Authorization')
  const [key, setKey] = useState('')
  const remote = /^https?:\/\//i.test(input.trim())
  const add = async (body: unknown, signIn?: string): Promise<void> => {
    const r = await act('add', () => api<McpState>('POST', BASE, body), t('m_added'))
    if (r) (onAdded(r, signIn), onClose())
  }
  return (
    <Dialog title={t('m_add')} onClose={onClose} wide>
      <h3 className="sec first">{t('m_quick')}</h3>
      <div className="preset-grid">
        {state.presets.map((p) => (
          <button key={p.name} className="preset" disabled={p.added || !!busy} onClick={() => void add({ preset: p.name })}>
            <strong>{p.label}</strong>
            <span className="muted">{p.added ? t('p_addedAlready') : p.note}</span>
          </button>
        ))}
      </div>
      <h3 className="sec">{t('m_custom')}</h3>
      <div className="two">
        <Field label={t('p_name')} hint="docs">
          <input value={name} onChange={(e) => setName(e.target.value)} dir="ltr" maxLength={31} />
        </Field>
        <Field label={t('m_commandOrUrl')} hint={t('m_commandHint')}>
          <input value={input} onChange={(e) => setInput(e.target.value)} dir="ltr" placeholder="npx -y @scope/server  ·  https://…" />
        </Field>
      </div>
      {remote ? (
        <>
          <div className="seg" role="radiogroup" aria-label={t('mk_auth')}>
            <span className="seg-label">{t('mk_auth')}</span>
            {(['none', 'key', 'oauth'] as const).map((a) => (
              <button key={a} role="radio" aria-checked={auth === a} className={auth === a ? 'on' : ''} onClick={() => setAuth(a)}>
                {a === 'none' ? t('mk_none') : a === 'key' ? t('mk_key') : t('mk_oauth')}
              </button>
            ))}
          </div>
          {auth === 'key' ? <KeyFields header={header} setHeader={setHeader} value={key} setValue={setKey} /> : null}
          {auth === 'oauth' ? <p className="muted small">{t('mk_oauthHint')}</p> : null}
        </>
      ) : null}
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button
          kind="primary"
          disabled={!name.trim() || !input.trim() || (remote && auth === 'key' && !key.trim()) || !!busy}
          onClick={() =>
            void add(
              { name: name.trim(), input: input.trim(), ...(remote && auth === 'key' ? { auth: { type: 'key', header: header.trim(), key } } : remote && auth === 'oauth' ? { auth: { type: 'oauth' } } : {}) },
              remote && auth === 'oauth' ? name.trim() : undefined,
            )
          }
        >
          {t('m_connect')}
        </Button>
      </div>
    </Dialog>
  )
}

/** Change what a server runs or where it is. Moving to another host drops its key and sign-in (enter them again). */
function EditDialog({ s, onClose, set }: { s: McpServerRow; onClose: () => void; set: (m: McpState) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [input, setInput] = useState(s.target)
  const host = (u: string): string => {
    try {
      return new URL(u).host.toLowerCase()
    } catch {
      return ''
    }
  }
  const moving = s.kind === 'remote' && s.auth !== undefined && s.auth !== 'none' && /^https?:\/\//i.test(input.trim()) && host(input.trim()) !== host(s.target)
  return (
    <Dialog title={t('m_editTitle', { name: s.name })} onClose={onClose}>
      <Field label={s.kind === 'remote' ? t('m_url') : t('m_command')} hint={s.kind === 'remote' ? t('m_editUrlHint') : t('m_editCommandHint')}>
        <input value={input} onChange={(e) => setInput(e.target.value)} dir="ltr" spellCheck={false} autoFocus />
      </Field>
      {moving ? (
        <p className="mcp-auth" role="note">
          <Icon name="shield" size={14} />
          <span>{t('m_editMoves')}</span>
        </p>
      ) : null}
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button
          kind="primary"
          disabled={!input.trim() || input.trim() === s.target || !!busy}
          onClick={() => void act('edit', () => api<McpState>('PATCH', `${BASE}/${encodeURIComponent(s.name)}`, { input: input.trim() }), t('m_edited')).then((r) => r && (set(r), onClose()))}
        >
          {t('save')}
        </Button>
      </div>
    </Dialog>
  )
}

/**
 * One server: a short row (state, name, what it is, its tools count, on/off). Tapping it opens the details: where it
 * runs, its tools, and what can be done with it. A server that asks for a key or a sign-in says so without a tap.
 */
function Server({ s, set, signIn }: { s: McpServerRow; set: (m: McpState) => void; signIn: (name: string) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [open, setOpen] = useState(false)
  const [keying, setKeying] = useState(false)
  const [editing, setEditing] = useState(false)
  const url = `${BASE}/${encodeURIComponent(s.name)}`
  const detailsId = `mcp-details-${s.name}`
  return (
    <li className={`rowitem server${s.enabled ? '' : ' is-off'}${open ? ' is-open' : ''}`}>
      <span className={`dot dot-mcp-${s.status}`} role="img" aria-label={t(`m_st_${s.status}` as 'm_st_ready')} title={t(`m_st_${s.status}` as 'm_st_ready')} />
      <div className="rowitem-main">
        <button className="row-open" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={detailsId}>
          <span className="rowitem-title">
            <strong className="mono" dir="ltr">
              {s.name}
            </strong>
            <Badge tone="muted">{s.kind === 'remote' ? t('m_remote') : t('m_local')}</Badge>
            {s.auth === 'key' ? <Badge tone="muted">{t('mk_withKey')}</Badge> : s.auth === 'oauth' && !s.needsAuth ? <Badge tone="muted">{t('mk_signedIn')}</Badge> : null}
            <span className="muted">{s.status === 'ready' ? t('m_tools', { n: s.tools }) : t(`m_st_${s.status}` as 'm_st_ready')}</span>
          </span>
          <Icon name="chevron" size={15} />
        </button>
        {s.status === 'error' && s.needsAuth ? (
          <div className="mcp-auth" role="alert">
            <Icon name="shield" size={14} />
            <span>{t('mk_needs')}</span>
            {s.kind === 'remote' ? (
              <>
                {s.auth !== 'oauth' ? (
                  <Button small kind="primary" onClick={() => setKeying(true)}>
                    {t('mk_enterKey')}
                  </Button>
                ) : null}
                <Button small kind={s.auth === 'oauth' ? 'primary' : undefined} onClick={() => signIn(s.name)}>
                  {t('mk_signIn')}
                </Button>
              </>
            ) : null}
          </div>
        ) : s.status === 'error' && s.error ? (
          <span className="model-err" dir="auto">
            {s.error}
          </span>
        ) : null}
        {open ? (
          <div className="mcp-details" id={detailsId}>
            <span className="muted mono wrap" dir="ltr">
              {s.target}
            </span>
            {s.status === 'ready' && s.toolList.length ? (
              <ul className="tool-list" dir="ltr">
                {s.toolList.map((x) => (
                  <li key={x.name}>
                    <span className="mono">{x.name}</span>
                    <span className="muted clip">{x.description}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mcp-actions">
              {s.connector ? null : (
                <Button small onClick={() => setEditing(true)}>
                  {t('m_edit')}
                </Button>
              )}
              {s.kind === 'remote' && s.auth === 'key' && !s.needsAuth && !s.connector ? (
                <Button small onClick={() => setKeying(true)}>
                  {t('mk_replaceKey')}
                </Button>
              ) : null}
              {s.auth === 'oauth' && !s.needsAuth ? (
                <Button small disabled={!!busy} onClick={() => void act('out', () => api('POST', `${url}/logout`, {}), t('mk_signedOut')).then(() => api<McpState>('GET', BASE).then(set))}>
                  {t('mk_signOut')}
                </Button>
              ) : null}
              <Button small kind="ghost" onClick={() => void act('re', () => api<McpState>('PATCH', url, { reconnect: true })).then((r) => r && set(r))} disabled={!!busy || !s.enabled}>
                {t('m_reconnect')}
              </Button>
              <Button small kind="ghost" icon="trash" disabled={!!busy} onClick={() => void act('rm', () => api<McpState>('DELETE', url)).then((r) => r && set(r))}>
                {t('remove')}
              </Button>
            </div>
          </div>
        ) : null}
        {keying ? <KeyDialog s={s} onClose={() => setKeying(false)} set={set} /> : null}
        {editing ? <EditDialog s={s} onClose={() => setEditing(false)} set={set} /> : null}
      </div>
      <Switch checked={s.enabled} onChange={(v) => void act('en', () => api<McpState>('PATCH', url, { enabled: v })).then((r) => r && set(r))} label={<span className="sr-only">{s.name}</span>} />
    </li>
  )
}

/** Settings → MCP servers: extra tools for the agent from local programs or remote services. */
export function McpPanel({ state, set, reload }: { state: McpState | null; set: (s: McpState) => void; reload: () => void }) {
  const t = useT()
  const [adding, setAdding] = useState(false)
  const [signingIn, setSigningIn] = useState<string | null>(null)
  // Servers connect in the background: keep looking until none is still connecting.
  const connecting = state?.servers.some((s) => s.status === 'connecting') ?? false
  useEffect(() => {
    if (!connecting) return
    const id = setInterval(reload, 1500)
    return () => clearInterval(id)
  }, [connecting, reload])
  if (!state) return <p className="muted pad">{t('loading')}</p>
  return (
    <div>
      <div className="lede-row">
        <p className="lede">{t('m_sub')}</p>
        <Button icon="plus" onClick={() => setAdding(true)}>
          {t('m_add')}
        </Button>
      </div>
      {state.servers.length ? (
        <ul className="rows">
          {state.servers.map((s) => (
            <Server key={s.name} s={s} set={set} signIn={setSigningIn} />
          ))}
        </ul>
      ) : (
        <div className="empty-block">
          <Icon name="link" size={22} />
          <p>{t('m_empty')}</p>
        </div>
      )}
      <p className="muted small">{t('m_secretsNote')}</p>
      {adding ? <AddDialog state={state} onClose={() => setAdding(false)} onAdded={(r, name) => (set(r), name && setSigningIn(name))} /> : null}
      {signingIn ? (
        <SignInDialog
          title={t('mk_signInTitle', { name: signingIn })}
          lede={t('mk_oauthHint')}
          base={`${BASE}/${encodeURIComponent(signingIn)}/login`}
          onClose={() => setSigningIn(null)}
          onFinish={() => api<McpState>('GET', BASE).then(set)}
        />
      ) : null}
    </div>
  )
}
