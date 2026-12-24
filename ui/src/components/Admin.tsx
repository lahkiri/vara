import { ErrorNote } from './ErrorNote'
import qrcode from 'qrcode-generator'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '../api'
import { usePolling } from '../hooks'
import { useT } from '../i18n'
import { formatCost, relativeTime, until } from '../transcript'
import type { CreatedInvite, Grant, GuestRecord, GuestRow, InviteRecord, ModelsInfo, Overview, ReachStatus } from '../types'
import { nameOf } from '../status'
import { Page, Part, Row, Seg } from './rows'
import { Button, CopyButton, Dialog, Field, Icon, Switch } from './ui'
import { Picker } from './Picker'

/** The same presets the host has (src/server/access.ts) — used only to prefill the form. */
export const PRESET_GRANTS: Record<'viewer' | 'participant' | 'collaborator', Grant> = {
  viewer: { preset: 'viewer', watch: true, sendShared: false, ownSession: false, modelPolicy: 'locked', allowedModels: [], mode: 'plan', canChangeMode: false, canInterrupt: false },
  participant: { preset: 'participant', watch: true, sendShared: true, ownSession: false, modelPolicy: 'locked', allowedModels: [], mode: 'plan', canChangeMode: false, canInterrupt: false },
  collaborator: { preset: 'collaborator', watch: true, sendShared: true, ownSession: true, modelPolicy: 'locked', allowedModels: [], mode: 'plan', canChangeMode: false, canInterrupt: false },
}

/** Only the fields that differ from the preset, so the host keeps the preset's name. */
export function grantOverrides(base: Grant, next: Grant): Partial<Grant> {
  const out: Partial<Grant> = {}
  for (const k of Object.keys(next) as Array<keyof Grant>) {
    if (k === 'preset') continue
    // A cap emptied in the form is `undefined`, which JSON would drop (keeping the old cap): send null to clear it.
    if (JSON.stringify(next[k]) !== JSON.stringify(base[k])) (out as Record<string, unknown>)[k] = next[k] ?? null
  }
  return out
}

export function QR({ text, size = 176 }: { text: string; size?: number }) {
  const cells = useMemo(() => {
    try {
      const q = qrcode(0, 'M')
      q.addData(text)
      q.make()
      const n = q.getModuleCount()
      let d = ''
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c},${r}h1v1h-1z`
      return { d, n }
    } catch {
      return null
    }
  }, [text])
  if (!cells) return null
  const quiet = 3
  return (
    <svg className="qr" width={size} height={size} viewBox={`${-quiet} ${-quiet} ${cells.n + quiet * 2} ${cells.n + quiet * 2}`} role="img" aria-label="QR" shapeRendering="crispEdges">
      <rect x={-quiet} y={-quiet} width={cells.n + quiet * 2} height={cells.n + quiet * 2} fill="#fff" />
      <path d={cells.d} fill="#000" />
    </svg>
  )
}

function GrantForm({ grant, onChange, models }: { grant: Grant; onChange: (g: Grant) => void; models: ModelsInfo | null }) {
  const t = useT()
  const set = <K extends keyof Grant>(k: K, v: Grant[K]): void => onChange({ ...grant, [k]: v, ...(k === 'mode' && v === 'plan' ? { canChangeMode: false } : {}) })
  const all = models && models.allowed !== 'any' ? models.allowed : []
  return (
    <div className="grant-form">
      <div className="switches">
        <Switch checked={grant.watch} onChange={(v) => set('watch', v)} label={t('canWatch')} />
        <Switch checked={grant.sendShared} onChange={(v) => set('sendShared', v)} label={t('canSendShared')} />
        <Switch checked={grant.ownSession} onChange={(v) => set('ownSession', v)} label={t('canOwn')} />
        <Switch checked={grant.canInterrupt} onChange={(v) => set('canInterrupt', v)} label={t('canInterrupt')} />
      </div>

      <Field label={t('agentPower')}>
        <Picker value={grant.mode} options={[{ value: 'plan', label: t('power_plan') }, { value: 'build', label: t('power_build') }]} onChange={(v) => set('mode', v as Grant['mode'])} label={t('agentPower')} search={false} />
      </Field>
      {grant.mode === 'build' ? (
        <div className="note-inline wait" role="alert">
          <Icon name="alert" size={18} /> {t('buildWarning')}
        </div>
      ) : null}
      <Switch checked={grant.canChangeMode} disabled={grant.mode === 'plan'} onChange={(v) => set('canChangeMode', v)} label={t('canChangeMode')} />

      <Field label={t('modelPolicy')}>
        <Picker value={grant.modelPolicy} options={[{ value: 'locked', label: t('policy_locked') }, { value: 'list', label: t('policy_list') }, { value: 'any', label: t('policy_any') }]} onChange={(v) => set('modelPolicy', v as Grant['modelPolicy'])} label={t('modelPolicy')} search={false} />
      </Field>
      {grant.modelPolicy === 'list' ? (
        <div className="model-pick" role="group" aria-label={t('modelPolicy')}>
          {(all.length ? all : [models?.current ?? '']).filter(Boolean).map((m) => (
            <label key={m} className="check">
              <input type="checkbox" checked={grant.allowedModels.includes(m)} onChange={(e) => set('allowedModels', e.target.checked ? [...grant.allowedModels, m] : grant.allowedModels.filter((x) => x !== m))} />
              <span className="mono">{m}</span>
            </label>
          ))}
        </div>
      ) : null}

      <div className="two">
        <Field label={t('maxCalls')}>
          <input type="number" min={1} inputMode="numeric" value={grant.maxModelCalls ?? ''} placeholder="∞" onChange={(e) => set('maxModelCalls', e.target.value ? Math.floor(Number(e.target.value)) : undefined)} />
        </Field>
        <Field label={t('maxCost')}>
          <input type="number" min={0} step="0.5" inputMode="decimal" value={grant.maxCostUsd ?? ''} placeholder="∞" onChange={(e) => set('maxCostUsd', e.target.value ? Number(e.target.value) : undefined)} />
        </Field>
      </div>
    </div>
  )
}

type Where = 'lan' | 'public'
const mb = (bytes: number): number => Math.round(bytes / 1_000_000)

/** Open the way the guest will come by, and wait until it answers. A temporary link takes up to a minute. */
export async function openReach(where: Where, minutes: number, onStep?: (s: ReachStatus) => void, waitMs = 1500): Promise<ReachStatus> {
  let s = await api<ReachStatus>('POST', '/api/admin/reach', { where, ...(where === 'public' ? { minutes } : {}) })
  while (where === 'public' && s.public.state === 'opening') {
    onStep?.(s)
    await new Promise((r) => setTimeout(r, waitMs))
    s = await api<ReachStatus>('GET', '/api/admin/reach')
  }
  if (s[where].state !== 'on') throw new ApiError(502, s.public.error ?? '', s.public.code ?? 'no_link')
  return s
}

function InviteDialog({ models, onClose, onCreated }: { models: ModelsInfo | null; onClose: () => void; onCreated: () => void }) {
  const t = useT()
  const [preset, setPreset] = useState<'viewer' | 'participant' | 'collaborator'>('collaborator')
  const [grant, setGrant] = useState<Grant>(PRESET_GRANTS.collaborator)
  const [label, setLabel] = useState('')
  const [hours, setHours] = useState(24)
  const [uses, setUses] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [created, setCreated] = useState<(CreatedInvite & { via?: Where; checked?: boolean; slow?: boolean }) | null>(null)
  const [reach, setReach] = useState<ReachStatus | null>(null)
  const [chosen, setWhere] = useState<Where | null>(null)
  useEffect(() => void api<ReachStatus>('GET', '/api/admin/reach').then(setReach).catch(() => {}), [])
  const [step, setStep] = useState<ReachStatus | null>(null)
  const where: Where = chosen ?? (reach?.public.state === 'on' ? 'public' : 'lan')

  // A temporary link lives a day at most, and so does an invite on it.
  const temporary = !!reach && where === 'public' && !reach.public.fixed
  const works = temporary ? Math.min(hours, 24) : hours

  const pick = (p: typeof preset): void => {
    setPreset(p)
    setGrant(PRESET_GRANTS[p])
  }
  const create = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const open = reach ? await openReach(where, works * 60, setStep) : null
      const inv = await api<CreatedInvite>('POST', '/api/admin/invites', { preset, label, ttlMinutes: works * 60, maxUses: uses, grant: grantOverrides(PRESET_GRANTS[preset], grant), ...(open ? { via: where } : {}) })
      setCreated({ ...inv, ...(open ? { via: where, checked: !!open.public.checked || !!open.public.fixed, slow: !!open.public.slow } : {}) })
      onCreated()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
      setStep(null)
    }
  }

  if (created) {
    return (
      <Dialog title={t('inviteReady')} onClose={onClose}>
        <div className="invite-result">
          <QR text={created.link} />
          <div>
            <p className="t2">{t('scanQr')}</p>
            <input className="mono link-input" readOnly value={created.link} onFocus={(e) => e.currentTarget.select()} dir="ltr" aria-label={t('copyLink')} />
            <div className="row">
              <CopyButton text={created.link} label={t('copyLink')} />
            </div>
            {/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/.test(created.link) ? <div className="note-inline wait" role="alert"><Icon name="alert" size={18} /> {t('loopbackHint')}</div> : null}
            {created.via === 'public' ? <p className={created.checked ? 't2' : 'wait'}>{t(created.checked ? 'rc_checked' : 'rc_unchecked')}</p> : null}
            {created.via === 'lan' ? <p className="t2">{t('rc_firewall')}</p> : null}
            {created.via === 'public' && created.slow ? <p className="wait">{t('rc_slow')}</p> : null}
            <p className="wait">{t('inviteOnce')} {t('rc_ends', { t: until(created.expiresAt) })}</p>
          </div>
        </div>
        <div className="dialog-foot">
          <Button kind="primary" onClick={onClose}>
            {t('close')}
          </Button>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog title={t('createInvite')} onClose={onClose} wide>
      <div className="g3" role="radiogroup" aria-label={t('te_can')}>
        {(['viewer', 'participant', 'collaborator'] as const).map((p) => (
          <button key={p} role="radio" aria-checked={preset === p} className={`pc${preset === p ? ' on' : ''}`} onClick={() => pick(p)}>
            <b>{t(p === 'viewer' ? 'te_watch' : p === 'participant' ? 'te_join' : 'te_work')}</b>
            <span className="t3">{t(p === 'viewer' ? 'te_watchHelp' : p === 'participant' ? 'te_joinHelp' : 'te_workHelp')}</span>
          </button>
        ))}
      </div>
      {reach ? (
        <Field label={t('rc_where')}>
          <div className="g3" role="radiogroup" aria-label={t('rc_where')}>
            {(['lan', 'public'] as const).filter((w) => reach[w].state !== 'unavailable').map((w) => (
              <button key={w} type="button" role="radio" aria-checked={where === w} className={`pc${where === w ? ' on' : ''}`} disabled={busy} onClick={() => setWhere(w)}>
                <b>{t(w === 'lan' ? 'rc_lan' : 'rc_public')}</b>
                <span className="t3">{t(w === 'lan' ? 'rc_lanHelp' : 'rc_publicHelp')}</span>
              </button>
            ))}
          </div>
          {where === 'public' && reach.public.needsMb ? <p className="t3">{t('rc_needs', { n: reach.public.needsMb })}</p> : null}
        </Field>
      ) : null}
      <Field label={t('label')}>
        <input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} dir="auto" />
      </Field>
      <div className="two">
        <Field label={t('te_works')}>
          <Seg value={String(works)} label={t('te_works')} options={[{ value: '24', label: t('te_day') }, ...(temporary ? [] : [{ value: '72', label: t('te_days') }, { value: '168', label: t('te_week') }])]} onChange={(v) => setHours(Number(v))} />
        </Field>
        <Field label={t('uses')}>
          <input type="number" min={1} max={100} value={uses} onChange={(e) => setUses(Math.max(1, Number(e.target.value) || 1))} />
        </Field>
      </div>
      <GrantForm grant={grant} onChange={setGrant} models={models} />
      <div className="dialog-foot">
        {/* Beside the button: the form is longer than the window. */}
        {error ? <div className="grow"><ErrorNote error={error} /></div> : null}
        {busy && step ? <p className="t2 grow" role="status">{step.public.download ? t('rc_fetching', { a: mb(step.public.download.done), b: mb(step.public.download.total) }) : t('rc_opening')}</p> : null}
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button kind="primary" icon="link" disabled={busy} onClick={() => void create()}>
          {t('createInvite')}
        </Button>
      </div>
    </Dialog>
  )
}

function EditDialog({ guest, models, onClose, onSaved }: { guest: GuestRecord; models: ModelsInfo | null; onClose: () => void; onSaved: () => void }) {
  const t = useT()
  const [grant, setGrant] = useState<Grant>(guest.grant)
  const [error, setError] = useState<unknown>(null)
  const save = async (): Promise<void> => {
    try {
      await api('PATCH', `/api/admin/guests/${guest.id}`, { grant: { ...grant, maxModelCalls: grant.maxModelCalls ?? null, maxCostUsd: grant.maxCostUsd ?? null } })
      onSaved()
      onClose()
    } catch (e) {
      setError(e)
    }
  }
  return (
    <Dialog title={`${t('edit')} · ${guest.name}`} onClose={onClose} wide>
      <GrantForm grant={grant} onChange={setGrant} models={models} />
      <ErrorNote error={error} />
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button kind="primary" onClick={() => void save()}>
          {t('save')}
        </Button>
      </div>
    </Dialog>
  )
}

/** Settings → Team: who is in, what they may do, what they use. */
export function TeamPage({ models, onOpenSession }: { models: ModelsInfo | null; onOpenSession: (id: string) => void }) {
  const t = useT()
  const [overview, setOverview] = useState<Overview | null>(null)
  const [records, setRecords] = useState<GuestRecord[]>([])
  const [invites, setInvites] = useState<InviteRecord[]>([])
  const [reach, setReach] = useState<ReachStatus | null>(null)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<GuestRecord | null>(null)
  const [sure, setSure] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)

  const load = useCallback(() => {
    Promise.all([api<Overview>('GET', '/api/admin/overview'), api<GuestRecord[]>('GET', '/api/admin/guests'), api<InviteRecord[]>('GET', '/api/admin/invites')])
      .then(([o, g, i]) => (setOverview(o), setRecords(g), setInvites(i), setError(null)))
      .catch((e: unknown) => setError(e))
    api<ReachStatus>('GET', '/api/admin/reach').then(setReach).catch(() => setReach(null))
  }, [])
  usePolling(load, 5000)
  const ways = reach ? (['lan', 'public'] as const).filter((w) => reach[w].state === 'on' || reach[w].state === 'opening') : []

  const guests: GuestRow[] = (overview?.guests ?? []).filter((g) => !g.revoked)
  const openInvites = invites.filter((i) => !i.revoked && i.uses < i.maxUses && Date.parse(i.expiresAt) > Date.now())
  const can = (g: Grant): string => t(g.ownSession ? 'te_work' : g.sendShared ? 'te_join' : 'te_watch')
  return (
    <Page title={t('t_team')} about={t('te_about')} action={<Button kind="primary" onClick={() => setCreating(true)}>{t('createInvite')}</Button>}>
      <ErrorNote error={error} />
      <Part title={t('te_guests')} about={guests.length ? undefined : t('noGuests')}>
        {guests.length ? (
          <div className="table-wrap">
            <table className="tb">
              <thead><tr><th>{t('te_person')}</th><th>{t('te_can')}</th><th>{t('sessions')}</th><th>{t('te_spent')}</th><th>{t('te_limit')}</th><th /></tr></thead>
              <tbody>
                {guests.map((g) => {
                  const rec = records.find((r) => r.id === g.id)
                  const mine = overview?.sessions.filter((s) => s.participant?.id === g.id) ?? []
                  const now = mine.find((s) => s.state === 'running')
                  return (
                    <tr key={g.id}>
                      <td><b dir="auto">{g.name}</b><div className="t3 clip" dir="auto">{now ? t('te_now', { s: `\u2068${nameOf(now.objective)}\u2069` }) : t('te_seen', { t: relativeTime(g.lastSeenAt) })}</div></td>
                      <td>{rec ? can(rec.grant) : ''}{rec?.grant.mode === 'build' ? <div className="wait small">{t('te_build')}</div> : null}</td>
                      <td className="num">{mine.length ? <button className="link" onClick={() => onOpenSession(mine[0]!.id)}>{g.sessions}</button> : g.sessions}</td>
                      <td className="num">{g.modelCalls === 0 ? <span className="t3">{t('te_nothing')}</span> : (formatCost(g.costUsd) ?? t('unknown'))}</td>
                      <td className="num t3">{rec?.grant.maxCostUsd ? `$${rec.grant.maxCostUsd.toFixed(2)}` : rec?.grant.maxModelCalls ? t('te_calls', { n: rec.grant.maxModelCalls }) : t('a_noLimit')}</td>
                      <td>
                        {sure === g.id ? (
                          <span className="cell-acts"><Button small kind="danger" onClick={() => (setSure(null), void api('DELETE', `/api/admin/guests/${g.id}`).then(load))}>{t('te_removeSure')}</Button><Button small kind="ghost" onClick={() => setSure(null)}>{t('cancel')}</Button></span>
                        ) : <span className="cell-acts">{rec ? <button className="link" onClick={() => setEditing(rec)}>{t('edit')}</button> : null}<button className="link bad" onClick={() => setSure(g.id)}>{t('remove')}</button></span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Part>
      {reach ? (
        <Part title={t('rc_title')} about={ways.length ? undefined : t('rc_closed')}>
          {ways.length ? (
            <>
              {ways.map((w) => (
                <Row
                  key={w}
                  label={t(w === 'lan' ? 'rc_onLan' : 'rc_onPublic')}
                  help={
                    <>
                      <span className="mono" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{reach[w].url ?? '…'}</span>
                      <div>{reach[w].fixed ? t('rc_fixed') : w === 'public' && reach.public.slow ? t('rc_slow') : w === 'public' && reach.public.expiresAt ? t('rc_until', { t: until(reach.public.expiresAt) }) : null}</div>
                    </>
                  }
                >
                  {reach[w].fixed ? null : <button className="link bad" onClick={() => void api('DELETE', `/api/admin/reach/${w}`).then(load).catch(load)}>{t('rc_close')}</button>}
                </Row>
              ))}
            </>
          ) : null}
        </Part>
      ) : null}
      <Part title={t('te_invites')} about={openInvites.length ? undefined : t('noInvites')}>
        {openInvites.length ? (
          <table className="tb c">
            <thead><tr><th>{t('te_for')}</th><th>{t('te_can')}</th><th>{t('te_used')}</th><th>{t('te_ends')}</th><th /></tr></thead>
            <tbody>
              {openInvites.map((i) => (
                <tr key={i.id}>
                  <td dir="auto">{i.label || i.id}</td>
                  <td>{can(i.grant)}{i.grant.mode === 'plan' ? <span className="t3">{t('comma')}{t('te_plan')}</span> : null}</td>
                  <td className="num">{t('te_of', { n: i.uses, m: i.maxUses })}</td>
                  <td>{until(i.expiresAt)}</td>
                  <td><button className="link bad" onClick={() => void api('DELETE', `/api/admin/invites/${i.id}`).then(load)}>{t('te_cancel')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Part>
      {creating ? <InviteDialog models={models} onClose={() => setCreating(false)} onCreated={load} /> : null}
      {editing ? <EditDialog guest={editing} models={models} onClose={() => setEditing(null)} onSaved={load} /> : null}
    </Page>
  )
}
