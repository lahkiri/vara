import { useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { useT, type Key } from '../i18n'
import { relativeTime, until } from '../transcript'
import type { ConnectionAnswer, ConnectionView, SecretRow, SharingView } from '../types'
import { ErrorNote } from './ErrorNote'
import { GithubSteps } from './Github'
import { Page, Part, Row, Seg } from './rows'
import { useToast } from './toast'
import { Button, Dialog, Field } from './ui'

const VERBS = ['read', 'change', 'remove'] as const
const useAnswers = (): Array<{ value: ConnectionAnswer; label: string }> => {
  const t = useT()
  return [{ value: 'allow', label: t('pm_allow') }, { value: 'ask', label: t('pm_ask') }, { value: 'never', label: t('pm_never') }]
}

/** Settings → Connections: whose account, what it may do and where, when it was used, and one button that cuts it. */
export function ConnectionsPage({ onAdd }: { onAdd: () => void }) {
  const t = useT()
  const toast = useToast()
  const answers = useAnswers()
  const all = useResource<{ connections: ConnectionView[] }>('/api/connections')
  const rules = useResource<SharingView>('/api/sharing')
  const people = useResource<Array<{ id: string; name: string; revoked: boolean }>>('/api/admin/guests')
  const keys = useResource<{ secrets: SecretRow[] }>('/api/secrets')
  const [cutting, setCutting] = useState<ConnectionView | null>(null)
  const [adding, setAdding] = useState(false)
  const [turning, setTurning] = useState<SecretRow | null>(null)
  const [who, setWho] = useState('guests')
  const [error, setError] = useState<unknown>(null)
  const run = async <T,>(job: () => Promise<T>, then?: (v: T) => void): Promise<void> => {
    setError(null)
    try {
      const v = await job()
      then?.(v)
    } catch (e) {
      setError(e)
    }
  }
  const list = all.data?.connections ?? []
  const guests = (people.data ?? []).filter((g) => !g.revoked)
  const setMatter = (area: 'matters' | 'people', matter: string, answer: ConnectionAnswer): void =>
    void run(() => api<SharingView>('PATCH', '/api/sharing', { area, id: area === 'people' ? who : '', matter, answer }), rules.set)
  const personal = (m: string): boolean => !!rules.data?.personal.includes(m)

  return (
    <Page title={t('t_connections')} about={t('cx_about')} action={<Button kind="primary" onClick={() => setAdding(true)}>{t('cx_github')}</Button>}>
      <ErrorNote error={error ?? all.error} />
      <Part title={t('cx_list')} about={all.data && !list.length ? t('cx_none') : undefined}>
        {list.map((c) => (
          <section key={c.id} className="card cx">
            <header>
              <div><b>{c.name}</b>{c.account ? <span className="t2"> <bdi>{c.account}</bdi></span> : null}<div className="t3 small"><bdi dir="ltr">{c.host}</bdi>{t('comma')}{c.lastUsed ? t('cx_used', { t: relativeTime(c.lastUsed) }) : t('cx_unused')}{c.endsAt ? `${t('comma')}${t('cx_ends', { t: until(c.endsAt) })}` : ''}</div></div>
              <Button small kind="danger" onClick={() => setCutting(c)}>{t('cx_cut')}</Button>
            </header>
            {c.state === 'ended' ? <p className="wait" role="alert">{t('cx_ended')}</p> : c.state === 'error' ? <p className="bad" role="alert">{c.error ?? t('pb_tool_down')}</p> : null}
            {c.places ? (
              <ul className="lt">
                {c.places.map((p) => (
                  <li key={p.name} className="cx-place">
                    <bdi className="m clip">{p.name}</bdi>
                    <Seg value={p.access} label={t('gh_far')} options={[{ value: 'read', label: t('gh_read') }, { value: 'write', label: t('gh_write') }]} onChange={(access) => void run(() => api('POST', '/api/github/open', { repo: p.name, access }), all.reload)} />
                    <button className="link bad" onClick={() => void run(() => api('POST', '/api/github/open', { repo: p.name, access: null }), all.reload)}>{t('cx_close')}</button>
                  </li>
                ))}
                {c.places.length ? null : <li className="t3">{t('cx_nothingOpen')}</li>}
              </ul>
            ) : VERBS.map((v) => {
              const tools = c.can?.[v] ?? []
              return tools.length || v === 'read' ? (
                <Row key={v} label={t(`cx_${v}` as Key)} help={tools.length ? <span className="m small">{tools.slice(0, 6).join(', ')}{tools.length > 6 ? ' …' : ''}</span> : undefined}>
                  <Seg value={c.rules[v]} label={t(`cx_${v}` as Key)} options={answers} onChange={(answer) => void run(() => api<{ connections: ConnectionView[] }>('PATCH', `/api/connections/${encodeURIComponent(c.id)}`, { verb: v, answer }), all.set)} />
                </Row>
              ) : null
            })}
          </section>
        ))}
        <p><button className="link" onClick={onAdd}>{t('cx_more')}</button></p>
      </Part>

      {rules.data ? (
        <>
          <Part title={t('cx_matters')} about={t('cx_mattersHelp')}>
            {rules.data.all.map((m) => (
              <Row key={m} label={t(`mt_${m}` as Key)}>
                <Seg value={rules.data!.matters[m] ?? (personal(m) ? 'ask' : 'allow')} label={t(`mt_${m}` as Key)} options={answers} onChange={(a) => setMatter('matters', m, a)} />
              </Row>
            ))}
          </Part>
          <Part title={t('cx_people')} about={t('cx_peopleHelp')}>
            <Seg value={who} label={t('cx_people')} options={[{ value: 'guests', label: t('cx_everyone') }, ...guests.map((g) => ({ value: g.id, label: <bdi>{g.name}</bdi> }))]} onChange={setWho} />
            {rules.data.all.map((m) => (
              <Row key={m} label={t(`mt_${m}` as Key)}>
                <Seg value={rules.data!.people[who]?.[m] ?? rules.data!.people['guests']?.[m] ?? (personal(m) ? 'never' : 'ask')} label={t(`mt_${m}` as Key)} options={answers} onChange={(a) => setMatter('people', m, a)} />
              </Row>
            ))}
          </Part>
        </>
      ) : null}

      <Part title={t('cx_keys')} about={keys.data?.secrets.length ? t('cx_keysHelp') : t('cx_noKeys')}>
        {keys.data?.secrets.length ? (
          <table className="tb">
            <thead><tr><th>{t('cx_key')}</th><th>{t('cx_for')}</th><th>{t('cx_lastUse')}</th><th /></tr></thead>
            <tbody>
              {keys.data.secrets.map((s) => (
                <tr key={s.name + (s.scope ?? '')}>
                  <td><bdi className="m">{s.name}</bdi></td>
                  <td>{s.service === 'yours' ? t('cx_yours') : <bdi>{s.service}</bdi>}</td>
                  <td className="t3">{s.lastUsed ? relativeTime(s.lastUsed) : '–'}</td>
                  <td><span className="cell-acts">{s.own ? null : <button className="link" onClick={() => setTurning(s)}>{t('cx_replace')}</button>}<button className="link bad" onClick={() => void run(() => api<{ secrets: SecretRow[] }>('DELETE', `/api/secrets/${encodeURIComponent(s.name)}`), keys.set)}>{t('remove')}</button></span></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Part>

      {adding ? <Dialog title={t('gate_github')} onClose={() => setAdding(false)}><GithubSteps here done={t('gh_openIt')} onDone={() => (setAdding(false), all.reload())} /></Dialog> : null}
      {cutting ? <Cut c={cutting} onClose={() => setCutting(null)} onDone={(r) => (setCutting(null), all.set({ connections: r.connections }), keys.reload(), toast(t(r.ended === 'unsure' ? 'cx_cutUnsure' : 'cx_cutDone', { n: cutting.name }), r.ended === 'unsure' ? 'err' : undefined), r.kept.length ? toast(t('cx_kept', { f: r.kept.map((k) => k.folder).join(', ') }), 'err') : undefined)} /> : null}
      {turning ? <NewValue s={turning} onClose={() => setTurning(null)} onDone={(v) => (setTurning(null), keys.set(v), toast(t('saved')))} /> : null}
    </Page>
  )
}

interface CutAnswer { ended: 'yes' | 'unsure' | 'local'; kept: Array<{ folder: string; why: string }>; connections: ConnectionView[] }

function Cut({ c, onClose, onDone }: { c: ConnectionView; onClose: () => void; onDone: (r: CutAnswer) => void }) {
  const t = useT()
  const [copies, setCopies] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  return (
    <Dialog title={t('cx_cutQ', { n: c.name })} onClose={onClose}>
      <p className="t2">{t(c.id === 'github' ? 'cx_cutGithub' : 'cx_cutHelp')}</p>
      {c.copies?.length ? <label className="gate-check"><input type="checkbox" checked={copies} onChange={(e) => setCopies(e.target.checked)} /> {t('cx_cutCopies')} <bdi className="m small" dir="ltr">{c.copies.map((x) => x.folder).join(', ')}</bdi></label> : null}
      <ErrorNote error={error} />
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>{t('cancel')}</Button>
        <Button kind="danger" disabled={busy} onClick={() => { setBusy(true); void api<CutAnswer>('DELETE', `/api/connections/${encodeURIComponent(c.id)}${copies ? '?copies=1' : ''}`).then(onDone).catch(setError).finally(() => setBusy(false)) }}>{t('cx_cut')}</Button>
      </div>
    </Dialog>
  )
}

function NewValue({ s, onClose, onDone }: { s: SecretRow; onClose: () => void; onDone: (v: { secrets: SecretRow[] }) => void }) {
  const t = useT()
  const [value, setValue] = useState('')
  const [error, setError] = useState<unknown>(null)
  return (
    <Dialog title={t('cx_replaceQ', { n: s.name })} onClose={onClose}>
      <Field label={t('cx_newValue')}><input type="password" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" dir="ltr" /></Field>
      <ErrorNote error={error} />
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>{t('cancel')}</Button>
        <Button kind="primary" disabled={!value.trim()} onClick={() => void api<{ secrets: SecretRow[] }>('PUT', `/api/secrets/${encodeURIComponent(s.name)}`, { value }).then(onDone).catch(setError)}>{t('save')}</Button>
      </div>
    </Dialog>
  )
}
