import { ErrorNote } from './ErrorNote'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { useT, type Key } from '../i18n'
import type { McpServerRow, McpState, Me } from '../types'
import { CONNECTORS, ConnectDialog, SignInDialog, type ConnectorRow } from './Connectors'
import { AddToolDialog, EditToolDialog, McpKeyDialog } from './Mcp'
import { Page, Part } from './rows'
import { useAct } from './toast'
import { Button, Icon, Switch } from './ui'

const MCP = '/api/manage/mcp'

type Open = { kind: 'key' | 'edit'; s: McpServerRow } | { kind: 'signin'; name: string; title: string; lede: string; base: string } | { kind: 'connect'; c: ConnectorRow; change?: boolean } | { kind: 'add' } | null

/** One connected tool: what it is, what it can do, how it stands. Opening the row shows where it runs and each thing it offers. */
export function ToolRow({ s, c, busy, onToggle, onOpen, onReconnect, onRemove, onSignOut, signIn }: {
  s: McpServerRow
  c?: ConnectorRow | undefined
  busy: boolean
  onToggle: (on: boolean) => void
  onOpen: (o: Open) => void
  onReconnect: () => void
  onRemove: () => void
  onSignOut: () => void
  signIn: () => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const writes = s.toolList.filter((x) => !x.readOnly).length
  const oauth = s.auth === 'oauth' || !!c?.oauth
  const id = `tool-${s.name}`
  return (
    <>
      <tr className={s.enabled ? '' : 'is-off'}>
        <td>
          <button className="cell-open" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={id}>
            <b>{c?.name ?? <bdi dir="ltr">{s.name}</bdi>}</b>
            {c ? <span className="t3 clip">{c.description}</span> : <bdi dir="ltr" className="m t3 clip">{s.target.replace(/^https?:\/\//, '')}</bdi>}
          </button>
        </td>
        <td className="t3">{t(s.kind === 'remote' ? 'm_remote' : 'm_local')}</td>
        <td className={s.status === 'ready' ? '' : 't3'}>{s.status === 'ready' ? writes ? t('to_writes', { n: s.tools, m: writes }) : t('m_tools', { n: s.tools }) : t('to_later')}</td>
        <td>
          {s.needsAuth ? <span className="wait" role="alert">{t(oauth ? 'to_signin' : 'to_key')}</span>
            : s.status === 'error' ? <span className="bad" title={s.error}>{t(`pb_${s.problem ?? 'tool_down'}` as Key)}</span>
            : <span className={`state st-${s.status === 'ready' ? 'ok' : s.status === 'connecting' ? 'run' : 'idle'}`}><i className="dot" />{t(`m_st_${s.status}` as Key)}</span>}
        </td>
        <td>
          {s.needsAuth && s.kind === 'remote' ? (
            <span className="cell-acts">{oauth ? null : <Button small onClick={() => onOpen({ kind: 'key', s })}>{t('mk_enterKey')}</Button>}<Button small {...(oauth ? {} : { kind: 'ghost' as const })} onClick={signIn}>{t('mk_signIn')}</Button></span>
          ) : s.status === 'error' ? <Button small disabled={busy || !s.enabled} onClick={onReconnect}>{t('m_reconnect')}</Button>
            : <Switch checked={s.enabled} onChange={onToggle} label={<span className="sr-only">{c?.name ?? s.name}</span>} />}
        </td>
      </tr>
      {open ? (
        <tr id={id} className="more">
          <td colSpan={5}>
            <bdi dir="ltr" className="m t3">{s.target}</bdi>
            {s.toolList.length ? (
              <ul className="tool-list" dir="ltr">
                {s.toolList.map((x) => <li key={x.name}><span className="m">{x.name}</span><span className="t3 clip">{x.description}</span><span className="t3">{x.readOnly ? '' : t('to_changes')}</span></li>)}
              </ul>
            ) : null}
            <div className="bar">
              {s.connector ? null : <Button small onClick={() => onOpen({ kind: 'edit', s })}>{t('m_edit')}</Button>}
              {c?.secrets.length ? <Button small onClick={() => onOpen({ kind: 'connect', c, change: true })}>{t('mk_replaceKey')}</Button> : null}
              {s.kind === 'remote' && s.auth === 'key' && !s.needsAuth && !s.connector ? <Button small onClick={() => onOpen({ kind: 'key', s })}>{t('mk_replaceKey')}</Button> : null}
              {oauth && !s.needsAuth ? <Button small disabled={busy} onClick={onSignOut}>{t('mk_signOut')}</Button> : null}
              <Button small kind="ghost" disabled={busy || !s.enabled} onClick={onReconnect}>{t('m_reconnect')}</Button>
              <Button small kind="danger" disabled={busy} onClick={onRemove}>{t('remove')}</Button>
              {s.status === 'error' ? <span className="sp" /> : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}

/** Settings → Tools: services and programs VARA can use while it works, connected or ready to add. */
export function ToolsPage({ me }: { me: Me }) {
  const t = useT()
  const { act, busy } = useAct()
  const mcp = useResource<McpState>(me.features?.mcp === false ? null : MCP)
  const conn = useResource<ConnectorRow[]>(me.features?.connectors === false ? null : CONNECTORS)
  const [open, setOpen] = useState<Open>(null)
  const servers = mcp.data?.servers ?? []
  const connecting = servers.some((s) => s.status === 'connecting')
  const reload = (): void => (mcp.reload(), conn.reload())
  // Servers connect in the background: keep looking until none is still connecting.
  useEffect(() => {
    if (!connecting) return
    const id = setInterval(mcp.reload, 1500)
    return () => clearInterval(id)
  }, [connecting, mcp.reload])
  const url = (n: string): string => `${MCP}/${encodeURIComponent(n)}`
  const patch = (n: string, body: unknown): void => void act('mcp', () => api<McpState>('PATCH', url(n), body)).then((r) => r && mcp.set(r))
  const signIn = (n: string, c?: ConnectorRow): void => setOpen({ kind: 'signin', name: n, title: t('mk_signInTitle', { name: c?.name ?? n }), lede: c?.description ?? t('mk_oauthHint'), base: c ? `${CONNECTORS}/${encodeURIComponent(c.id)}/login` : `${url(n)}/login` })
  const byId = new Map((conn.data ?? []).map((c) => [c.id, c]))
  const more = [
    ...(conn.data ?? []).filter((c) => !c.added).map((c) => ({ key: `c:${c.id}`, name: c.name, about: c.description, action: () => (c.oauth ? signIn(c.id, c) : setOpen({ kind: 'connect', c })), word: c.oauth ? t('mk_signIn') : t('add') })),
    ...(mcp.data?.presets ?? []).filter((p) => !p.added && !byId.has(p.name)).map((p) => ({ key: `p:${p.name}`, name: p.label, about: p.note, action: () => void act('add', () => api<McpState>('POST', MCP, { preset: p.name }), t('m_added')).then((r) => r && mcp.set(r)), word: t('add') })),
  ]
  return (
    <Page title={t('t_tools')} about={t('to_about')} action={mcp.data ? <Button onClick={() => setOpen({ kind: 'add' })}>{t('to_custom')}</Button> : null}>
      <ErrorNote error={mcp.error}><Button onClick={mcp.reload}>{t('er_again')}</Button></ErrorNote>
      <Part title={t('to_connected')} about={mcp.data && !servers.length ? t('to_none') : undefined}>
        {servers.length ? (
          <div className="table-wrap">
            <table className="tb tools">
              <thead><tr><th>{t('to_tool')}</th><th>{t('to_runs')}</th><th>{t('to_can')}</th><th>{t('to_state')}</th><th /></tr></thead>
              <tbody>
                {servers.map((s) => {
                  const c = s.connector ? byId.get(s.name) : undefined
                  return (
                    <ToolRow
                      key={s.name} s={s} c={c} busy={!!busy} onOpen={setOpen} signIn={() => signIn(s.name, c?.oauth ? c : undefined)}
                      onToggle={(v) => patch(s.name, { enabled: v })}
                      onReconnect={() => patch(s.name, { reconnect: true })}
                      onRemove={() => void act('rm', () => api<McpState>('DELETE', url(s.name))).then((r) => r && (mcp.set(r), conn.reload()))}
                      onSignOut={() => void act('out', () => api('POST', c?.oauth ? `${CONNECTORS}/${encodeURIComponent(c.id)}/logout` : `${url(s.name)}/logout`, {}), t('mk_signedOut')).then(reload)}
                    />
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Part>
      {more.length ? (
        <Part title={t('to_add')} about={t('to_addHelp')}>
          <div className="g3">
            {more.map((m) => (
              <div key={m.key} className="card">
                <div><b>{m.name}</b><p className="t3" dir="auto">{m.about}</p></div>
                <Button small disabled={!!busy} onClick={m.action}>{m.word}</Button>
              </div>
            ))}
          </div>
        </Part>
      ) : null}
      <p className="t3 note-line"><Icon name="key" size={14} /> {t('to_keys')}</p>

      {open?.kind === 'add' ? <AddToolDialog onClose={() => setOpen(null)} onAdded={(r, name) => (mcp.set(r), name ? setTimeout(() => signIn(name), 0) : undefined)} /> : null}
      {open?.kind === 'key' ? <McpKeyDialog s={open.s} onClose={() => setOpen(null)} set={mcp.set} /> : null}
      {open?.kind === 'edit' ? <EditToolDialog s={open.s} onClose={() => setOpen(null)} set={mcp.set} /> : null}
      {open?.kind === 'connect' ? <ConnectDialog c={open.c} {...(open.change ? { change: true } : {})} onClose={() => setOpen(null)} onDone={(r) => (conn.set(r), mcp.reload())} /> : null}
      {open?.kind === 'signin' ? <SignInDialog title={open.title} lede={open.lede} base={open.base} onClose={() => setOpen(null)} onFinish={async () => reload()} /> : null}
    </Page>
  )
}
