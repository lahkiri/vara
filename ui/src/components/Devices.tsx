import { ErrorNote } from './ErrorNote'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { usePolling, useResource } from '../hooks'
import { useT, type Key } from '../i18n'
import { relativeTime } from '../transcript'
import { QR } from './Admin'
import { Picker } from './Picker'
import { Ask, Page, Part } from './rows'
import { Button, CopyButton } from './ui'

export interface DeviceRow {
  level?: 'full' | 'answer' | 'watch'
  id: string
  name: string
  kind: 'paired' | 'remembered'
  alg?: string
  createdAt: number
  lastSeen: number
  current: boolean
}
export interface DevicesState {
  devices: DeviceRow[]
  fingerprint: string | null
}
interface Pairing {
  code: string
  expiresAt: number
  fingerprint: string
  address: string
  remote?: string
  link: string
  reachable: boolean
}
interface PairRequest {
  id: string
  name: string
  at: number
  expiresAt: number
  keyFingerprint: string
}

/** Settings → Devices: pair a phone with a QR, accept it here, and sign out any device (VARA Mobile spec §3.6). */
export function DevicesPage() {
  const t = useT()
  const { data: state, reload } = useResource<DevicesState>('/api/devices')
  const [sure, setSure] = useState<string | null>(null)
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const [requests, setRequests] = useState<PairRequest[]>([])
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  const start = async (): Promise<void> => {
    setError(null)
    setBusy(true)
    try {
      setPairing(await api<Pairing>('POST', '/api/pair/start'))
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const poll = useCallback(() => {
    api<{ requests: PairRequest[] }>('GET', '/api/pair/pending')
      .then((r) => setRequests(r.requests))
      .catch(() => {})
  }, [])
  usePolling(poll, 1500, !!pairing || requests.length > 0)
  useEffect(() => {
    if (!pairing) return
    const left = pairing.expiresAt - Date.now()
    const id = setTimeout(() => setPairing(null), Math.max(0, left))
    return () => clearTimeout(id)
  }, [pairing])

  const decide = async (r: PairRequest, accept: boolean): Promise<void> => {
    setError(null)
    try {
      await api('POST', `/api/pair/${encodeURIComponent(r.id)}/${accept ? 'accept' : 'reject'}`)
      setRequests((x) => x.filter((y) => y.id !== r.id))
      if (accept) setPairing(null)
      reload()
    } catch (e) {
      setError(e)
    }
  }
  const revoke = async (d: DeviceRow): Promise<void> => {
    setSure(null)
    try {
      await api('DELETE', `/api/devices/${encodeURIComponent(d.id)}`)
      reload()
    } catch (e) {
      setError(e)
    }
  }

  const minutes = pairing ? Math.max(1, Math.round((pairing.expiresAt - Date.now()) / 60_000)) : 0
  return (
    <Page title={t('t_devices')} about={t('dv_about')} action={pairing ? null : <Button kind="primary" onClick={() => void start()} disabled={busy}>{t('dv_pairTitle')}</Button>}>
      <ErrorNote error={error} />
      {requests.map((r) => (
        <Ask key={r.id} title={t('dv_asks', { name: `\u2068${r.name}\u2069` })} actions={<><Button kind="primary" onClick={() => void decide(r, true)}>{t('dv_accept')}</Button><Button kind="ghost" onClick={() => void decide(r, false)}>{t('dv_reject')}</Button></>}>
          <p className="t2">{t('dv_checkKey')} <bdi dir="ltr" className="m">{r.keyFingerprint}</bdi></p>
        </Ask>
      ))}
      {pairing ? (
        <div className="card pair">
          <div className="pair-qr"><QR text={pairing.link} size={148} /></div>
          <div>
            <b>{t('dv_pairTitle')}</b>
            <p className="t2">{t('dv_pairHow')}</p>
            {pairing.reachable ? null : <p className="wait" role="alert">{t('dv_notReachable')}</p>}
            <dl className="facts">
              <dt>{t('dv_code')}</dt><dd><bdi dir="ltr" className="m pair-code">{pairing.code}</bdi> <CopyButton text={pairing.code} /></dd>
              <dt>{t('dv_address')}</dt><dd><bdi dir="ltr" className="m">{pairing.address}</bdi></dd>
              {pairing.remote && pairing.remote !== pairing.address ? <><dt>{t('dv_remote')}</dt><dd><bdi dir="ltr" className="m">{pairing.remote}</bdi></dd></> : null}
              <dt>{t('dv_fingerprint')}</dt><dd><bdi dir="ltr" className="m">{pairing.fingerprint}</bdi></dd>
            </dl>
            <p className="t3">{t('dv_once', { n: minutes })}</p>
            <Button small kind="ghost" onClick={() => setPairing(null)}>{t('cancel')}</Button>
          </div>
        </div>
      ) : null}

      <Part title={t('dv_listTitle')} about={state && !state.devices.length ? t('dv_none') : undefined}>
        {state?.devices.length ? (
          <table className="tb">
            <thead><tr><th>{t('dv_device')}</th><th>{t('dv_kind')}</th><th>{t('lastSeen')}</th><th /></tr></thead>
            <tbody>
              {state.devices.map((d) => (
                <tr key={d.id}>
                  <td><b dir="auto">{d.name}</b><div className="t3">{d.current ? t('dv_thisOne') : d.level && d.level !== 'full' ? t(`dv_l_${d.level}Help` as Key) : t(d.kind === 'paired' ? 'dv_canApp' : 'dv_canBrowser')}</div></td>
                  <td className="t3">{d.kind === 'paired' ? <Picker value={d.level ?? 'full'} options={(['full', 'answer', 'watch'] as const).map((l) => ({ value: l, label: t(`dv_l_${l}` as Key), hint: t(`dv_l_${l}Help` as Key) }))} onChange={(level) => void api('PATCH', `/api/devices/${encodeURIComponent(d.id)}`, { level }).then(reload).catch(setError)} label={t('dv_kind')} search={false} /> : t('dv_kindBrowser')}</td>
                  <td>{relativeTime(new Date(d.lastSeen).toISOString())}</td>
                  <td>{sure === d.id ? <span className="cell-acts"><Button small kind="danger" onClick={() => void revoke(d)}>{t('dv_revokeSure')}</Button><Button small kind="ghost" onClick={() => setSure(null)}>{t('cancel')}</Button></span> : <button className="link bad" onClick={() => setSure(d.id)}>{t('dv_revoke')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Part>
      {state?.fingerprint ? <p className="t3 note-line">{t('dv_hostKey')} <bdi dir="ltr" className="m">{state.fingerprint}</bdi></p> : null}
    </Page>
  )
}
