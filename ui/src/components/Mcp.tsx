import { useState } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import type { McpServerRow, McpState } from '../types'
import { useAct } from './toast'
import { Seg } from './rows'
import { Button, Dialog, Field, Icon } from './ui'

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
export function McpKeyDialog({ s, onClose, set }: { s: McpServerRow; onClose: () => void; set: (m: McpState) => void }) {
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

export function AddToolDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (s: McpState, signIn?: string) => void }) {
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
    <Dialog title={t('to_custom')} onClose={onClose} wide>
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
          <Field label={t('mk_auth')}><Seg value={auth} label={t('mk_auth')} options={[{ value: 'none', label: t('mk_none') }, { value: 'key', label: t('mk_key') }, { value: 'oauth', label: t('mk_oauth') }]} onChange={setAuth} /></Field>
          {auth === 'key' ? <KeyFields header={header} setHeader={setHeader} value={key} setValue={setKey} /> : null}
          {auth === 'oauth' ? <p className="t3 small">{t('mk_oauthHint')}</p> : null}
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
export function EditToolDialog({ s, onClose, set }: { s: McpServerRow; onClose: () => void; set: (m: McpState) => void }) {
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
        <p className="note-inline wait" role="note">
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
