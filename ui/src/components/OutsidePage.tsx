import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { usePolling, useResource } from '../hooks'
import { useT, type Key } from '../i18n'
import { relativeTime } from '../transcript'
import type { OutsideListed, OutsideList, OutsidePreview, OutsideRow, OutsideState } from '../types'
import { ErrorNote } from './ErrorNote'
import { AgentTag } from './MyAgents'
import { Page, Part, Row, Seg } from './rows'
import { useAct } from './toast'
import { Button, Dialog, Field, Icon } from './ui'

const BASE = '/api/manage/outside'
const at = (name: string, more = ''): string => `${BASE}/${encodeURIComponent(name)}${more}`
type Draft = { id?: string; how?: string; name?: string; command?: string }

/** Settings → Outside agents: coding agents of other makers that can be given a piece of work, and the public list of them. */
export function OutsidePage() {
  const t = useT()
  const { act, busy } = useAct()
  const res = useResource<OutsideState>(BASE)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [typing, setTyping] = useState(false)
  const s = res.data
  const reload = res.reload
  // A start, a sign-in and a download take a while: look again until none is going on.
  usePolling(reload, 1500, !!s && (s.agents.some((a) => a.busy) || s.fetching.length > 0))
  return (
    <Page title={t('t_outside')} about={t('oa_about')} action={<Button onClick={() => setTyping(true)}>{t('oa_custom')}</Button>}>
      <ErrorNote error={res.error}><Button onClick={reload}>{t('er_again')}</Button></ErrorNote>
      <Part title={t('oa_yours')} about={s && !s.agents.length ? t('oa_none') : undefined}>
        {s?.agents.length ? (
          <div className="table-wrap">
            <table className="tb oa">
              <thead><tr><th>{t('oa_agent')}</th><th>{t('oa_works')}</th><th>{t('oa_state')}</th><th /></tr></thead>
              <tbody>{s.agents.map((a) => <AgentRow key={a.name} a={a} containers={s.containers} busy={!!busy} act={act} set={res.set} />)}</tbody>
            </table>
          </div>
        ) : null}
        {s?.fetching.map((f) => <p key={f.id} className="t2 small" role="status">{t('oa_fetching', { n: f.id, m: Math.round(f.done / 1e6), of: f.total ? Math.round(f.total / 1e6) : '?' })}</p>)}
      </Part>
      <Part title={t('oa_know')}>
        <p className="t2">{t('oa_rights')}</p>
        <p className="t2">{t('oa_terms')}</p>
      </Part>
      <Listed onAdd={setDraft} known={s?.list ?? null} added={s?.agents.length ?? 0} />
      {typing ? <OwnCommand onClose={() => setTyping(false)} onNext={(d) => (setTyping(false), setDraft(d))} /> : null}
      {draft ? <Review draft={draft} containers={!!s?.containers} onClose={() => setDraft(null)} onDone={(r) => (res.set(r), setDraft(null))} /> : null}
    </Page>
  )
}

/** One of yours: whether it starts and is signed in. Opened: the exact command, where it works, the ways to sign in. */
export function AgentRow({ a, containers, busy, act, set, start }: { a: OutsideRow; containers: boolean; busy: boolean; act: ReturnType<typeof useAct>['act']; set: (s: OutsideState) => void; start?: boolean }) {
  const t = useT()
  const c = a.checked
  const [open, setOpen] = useState(!!start)
  const [image, setImage] = useState(a.image ?? '')
  const id = `outside-${a.name}`
  const post = (path: string, body: unknown = {}): void => void act('oa', () => api<OutsideState>('POST', at(a.name, path), body)).then((r) => r && set(r))
  const run = (to: string, img?: string): void => void act('oa', () => api<OutsideState>('PATCH', at(a.name), { isolation: to, ...(img ? { image: img } : {}) }), t('saved')).then((r) => r && set(r))
  const signIn = c?.state === 'sign_in'
  const needsImage = a.how === 'custom' && a.isolation === 'copy' && !image.trim()
  return (
    <>
      <tr>
        <td>
          <button className="cell-open" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={id}>
            <b><AgentTag name={a.name} color="gray" /></b>
            <span className="t3 clip"><bdi>{a.title}</bdi>{a.by ? <>{t('comma')}<bdi>{a.by}</bdi></> : null}</span>
          </button>
        </td>
        <td className="t3">{t(a.isolation === 'container' ? 'oa_box' : 'oa_copy')}</td>
        <td>
          {a.busy ? <span className="state st-run" role="status"><i className="dot" />{t(a.busy === 'checking' ? 'oa_starting' : 'oa_signing')}</span>
            : a.missing ? <span className="bad" role="alert">{t('oa_missing', { p: a.missing.split(/[\\/]/).pop()! })}</span>
            : signIn ? <span className="wait" role="alert">{t('oa_needsSignIn')}</span>
            : c?.state === 'error' ? <span className="bad" role="alert">{t('oa_failed')}</span>
            : c ? <span className="state st-ok"><i className="dot" />{t('oa_ready')}</span>
            : <span className="t3">{t('oa_unchecked')}</span>}
        </td>
        <td>
          {a.busy === 'signing_in' ? <Button small kind="ghost" onClick={() => post('/cancel')}>{t('cancel')}</Button>
            : signIn ? <Button small onClick={() => setOpen(true)}>{t('mk_signIn')}</Button>
            : <Button small kind={c?.state === 'ready' ? 'ghost' : 'default'} disabled={busy || !!a.busy} onClick={() => post('/check')}>{t('oa_check')}</Button>}
        </td>
      </tr>
      {open ? (
        <tr id={id} className="more">
          <td colSpan={4}>
            <pre className="gate-cmd m" dir="ltr">{a.command}</pre>
            {a.said ? <pre className="gate-cmd m" dir="auto" role="status">{a.said}</pre> : null}
            {c?.message && c.state !== 'ready' ? <p className={c.state === 'error' ? 'bad small' : 't2 small'} dir="auto">{c.message}</p> : null}
            {c?.says ? <p className="t3 small">{t('oa_says')} <bdi>{c.says}</bdi>{t('comma')}{relativeTime(c.at)}</p> : null}
            {signIn ? (
              c.methods.length ? c.methods.map((m) => (
                <Row key={m.id} label={<bdi>{m.name}</bdi>} help={m.type === 'terminal' ? <>{t('oa_inTerminal')} <bdi className="m" dir="ltr">vara outside login {a.name}</bdi></> : <bdi>{m.description || t('oa_byItself')}</bdi>}>
                  {m.type === 'agent' ? <Button small disabled={busy || !!a.busy} onClick={() => post('/login', { method: m.id })}>{t('mk_signIn')}</Button> : null}
                </Row>
              )) : <p className="t2 small">{t('oa_noWays')}</p>
            ) : null}
            {a.how === 'binary' ? null : (
              <Row label={t('oa_works')} help={!containers && a.isolation === 'copy' ? t('oa_noDocker') : needsImage ? `${t('oa_boxHelp')} ${t('oa_imageFirst')}` : t('oa_boxHelp')}>
                <Seg value={a.isolation} label={t('oa_works')} disabled={busy || (!containers && a.isolation === 'copy') || needsImage} options={[{ value: 'copy', label: t('oa_copy') }, { value: 'container', label: t('oa_box') }]} onChange={(v) => run(v, image.trim())} />
              </Row>
            )}
            {a.how !== 'binary' && containers ? <Row label={t('oa_image')} help={t('oa_imageHelp')}><span className="entry"><input className="m" dir="ltr" value={image} aria-label={t('oa_image')} placeholder="node:22-slim" onChange={(e) => setImage(e.target.value)} onBlur={() => a.isolation === 'container' && image.trim() && image.trim() !== a.image && run('container', image.trim())} /></span></Row> : null}
            <div className="bar">
              {a.newer ? <span className="t3 small">{t('oa_newer', { v: a.newer })}</span> : null}
              <Button small kind="danger" disabled={busy} onClick={() => void act('oa', () => api<OutsideState>('DELETE', at(a.name)), t('oa_removed')).then((r) => r && set(r))}>{t('remove')}</Button>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}

/** The public list. It is read from the network when the person asks for it, and not before. */
function Listed({ onAdd, known, added }: { onAdd: (d: Draft) => void; known: OutsideState['list']; added: number }) {
  const t = useT()
  const [list, setList] = useState<OutsideList | null>(null)
  const [q, setQ] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const load = useCallback((fresh: boolean): void => {
    setLoading(true)
    setError(null)
    void api<OutsideList>('POST', `${BASE}/registry`, fresh ? { fresh: true } : {}).then(setList).catch(setError).finally(() => setLoading(false))
  }, [])
  // One that was read before is here already; showing it asks nobody.
  useEffect(() => {
    if (known) void api<OutsideList>('GET', `${BASE}/registry`).then((r) => r.at && setList(r)).catch(() => {})
  }, [known?.at, added]) // eslint-disable-line react-hooks/exhaustive-deps
  const words = q.trim().toLowerCase()
  const hits = (list?.agents ?? []).filter((e) => !words || `${e.id} ${e.name} ${e.by} ${e.description}`.toLowerCase().includes(words))
  return (
    <Part title={t('oa_list')} about={t('oa_listHelp')}>
      <ErrorNote error={error} />
      {list ? (
        <>
          <div className="bar">
            <label className="find"><Icon name="search" size={14} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('oa_find')} aria-label={t('oa_find')} /></label>
            <span className="t3 small num" role="status">{t('oa_count', { n: hits.length, m: list.agents.length })}{list.at ? <>{t('comma')}{t('oa_read')} {relativeTime(list.at)}</> : null}</span>
            <span className="sp" />
            <Button small kind="ghost" disabled={loading} onClick={() => load(true)}>{t('oa_again')}</Button>
          </div>
          <div className="table-wrap">
            <table className="tb oa-list">
              <tbody>{hits.map((e) => <Entry key={e.id} e={e} onAdd={onAdd} />)}</tbody>
            </table>
          </div>
          {hits.length ? null : <p className="t3">{t('set_none')}</p>}
        </>
      ) : <div className="bar"><Button disabled={loading} onClick={() => load(false)}>{t(loading ? 'loading' : 'oa_show')}</Button></div>}
    </Part>
  )
}

export function Entry({ e, onAdd }: { e: OutsideListed; onAdd: (d: Draft) => void }) {
  const t = useT()
  return (
    <tr>
      <td>
        <b><bdi>{e.name}</bdi></b> <bdi className="t3 num" dir="ltr">{e.version}</bdi>
        {e.description ? <div className="t2 small" dir="auto">{e.description}</div> : null}
        <div className="t3 small">
          {e.by ? <bdi>{e.by}</bdi> : t('oa_noMaker')}{t('comma')}
          {e.licenseUrl ? <a href={e.licenseUrl} target="_blank" rel="noreferrer noopener"><bdi>{e.license || t('oa_licence')}</bdi></a> : <bdi>{e.license || t('oa_noLicence')}</bdi>}{t('comma')}
          {e.how.length ? e.how.map((h) => (h === 'binary' ? t('oa_download') : h)).join(t('oa_or')) : t('oa_notHere')}
        </div>
      </td>
      <td>{e.added ? <span className="t3">{t('oa_added')}</span> : e.how.length ? <Button small onClick={() => onAdd({ id: e.id, how: e.how[0]! })} title={t('oa_addOne', { n: e.name })}>{t('add')}</Button> : null}</td>
    </tr>
  )
}

function OwnCommand({ onClose, onNext }: { onClose: () => void; onNext: (d: Draft) => void }) {
  const t = useT()
  const [name, setName] = useState('')
  const [command, setCommand] = useState('')
  return (
    <Dialog title={t('oa_custom')} onClose={onClose}>
      <Field label={t('oa_name')} hint={t('oa_nameHelp')}><input value={name} onChange={(e) => setName(e.target.value)} dir="ltr" maxLength={24} spellCheck={false} autoFocus /></Field>
      <Field label={t('oa_command')} hint={t('oa_commandHelp')}><input className="m" value={command} onChange={(e) => setCommand(e.target.value)} dir="ltr" spellCheck={false} placeholder="tool acp" /></Field>
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>{t('cancel')}</Button>
        <Button kind="primary" disabled={!name.trim() || !command.trim()} onClick={() => onNext({ name: name.trim(), command: command.trim() })}>{t('oa_next')}</Button>
      </div>
    </Dialog>
  )
}

/** The question before one is added: the exact command, who made it, and what it may do. What was shown is what is kept. */
function Review({ draft, containers, onClose, onDone }: { draft: Draft; containers: boolean; onClose: () => void; onDone: (s: OutsideState) => void }) {
  const t = useT()
  const [name, setName] = useState(draft.name ?? '')
  const [how, setHow] = useState(draft.how)
  const [box, setBox] = useState<'copy' | 'container'>('copy')
  const [image, setImage] = useState('')
  const [p, setP] = useState<OutsidePreview | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const body = { ...draft, ...(how ? { how } : {}), ...(name.trim() ? { name: name.trim() } : {}), isolation: box, ...(image.trim() ? { image: image.trim() } : {}) }
  const key = JSON.stringify(body)
  useEffect(() => {
    let live = true
    const id = setTimeout(() => {
      void api<OutsidePreview>('POST', `${BASE}/preview`, body).then((r) => live && (setP(r), setError(null), setName((n) => n || r.name))).catch((e) => live && (setP((x) => (x ? { ...x, stale: true } : x)), setError(e)))
    }, 200)
    return () => void ((live = false), clearTimeout(id))
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const add = (): void => {
    setBusy(true)
    void api<OutsideState>('POST', BASE, { ...body, confirm: p!.command }).then(onDone).catch(setError).finally(() => setBusy(false))
  }
  const fact = (k: Key, v: string | undefined) => (v ? <><dt>{t(k)}</dt><dd><bdi>{v}</bdi></dd></> : null)
  return (
    <Dialog title={t('oa_addQ', { n: `⁨${p?.title ?? draft.name ?? draft.id ?? ''}⁩` })} onClose={onClose} wide>
      {p ? (
        <>
          <p className="t2">{t(box === 'container' ? 'oa_willRunBox' : 'oa_willRun')}</p>
          <pre className="gate-cmd m" dir="ltr">{p.command}</pre>
          <dl className="facts">
            {fact('oa_maker', p.by)}
            {fact('oa_licence', p.license)}
            {fact('oa_version', p.version)}
            {p.download ? <><dt>{t('oa_from')}</dt><dd><bdi className="m small" dir="ltr">{p.download.from}</bdi><div className={p.download.checksum ? 't3 small' : 'wait small'}>{t(p.download.checksum ? 'oa_sum' : 'oa_noSum')}</div></dd></> : null}
          </dl>
          {p.missing ? <p className="wait small" role="alert">{t('oa_missing', { p: p.missing })}</p> : null}
        </>
      ) : error ? null : <p className="t3">{t('loading')}</p>}
      <Field label={t('oa_name')} hint={t('oa_nameHelp')}><input value={name} onChange={(e) => setName(e.target.value)} dir="ltr" maxLength={24} spellCheck={false} /></Field>
      {how === 'binary' ? null : (
        <Row label={t('oa_works')} help={t(containers ? 'oa_boxHelp' : 'oa_noDocker')}>
          <Seg value={box} label={t('oa_works')} disabled={!containers} options={[{ value: 'copy', label: t('oa_copy') }, { value: 'container', label: t('oa_box') }]} onChange={setBox} />
        </Row>
      )}
      {box === 'container' ? <Field label={t('oa_image')} hint={t('oa_imageHelp')}><input className="m" value={image} onChange={(e) => setImage(e.target.value)} dir="ltr" spellCheck={false} placeholder={p?.image ?? 'node:22-slim'} /></Field> : null}
      <p className="t2 small">{t(box === 'container' ? 'oa_rightsBox' : 'oa_rights')}</p>
      <p className="t2 small">{t('oa_terms')}</p>
      <ErrorNote error={error} />
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>{t('cancel')}</Button>
        <Button kind="primary" disabled={!p || !!p.stale || !!error || busy} onClick={add}>{t(p?.download ? 'oa_addFetch' : 'oa_add')}</Button>
      </div>
    </Dialog>
  )
}
