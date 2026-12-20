import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { usePolling } from '../hooks'
import { useT } from '../i18n'
import { relativeTime } from '../transcript'
import { QR } from './Admin'
import { Badge, Button, CopyButton } from './ui'

export interface DeviceRow {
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
export function DevicesPanel({ state, reload }: { state: DevicesState | null; reload: () => void }) {
  const t = useT()
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const [requests, setRequests] = useState<PairRequest[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const start = async (): Promise<void> => {
    setError(null)
    setBusy(true)
    try {
      setPairing(await api<Pairing>('POST', '/api/pair/start'))
    } catch (e) {
      setError((e as Error).message)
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
      setError((e as Error).message)
    }
  }
  const revoke = async (d: DeviceRow): Promise<void> => {
    if (!confirm(t('dv_revokeConfirm').replace('{name}', d.name))) return
    try {
      await api('DELETE', `/api/devices/${encodeURIComponent(d.id)}`)
      reload()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div>
      <h3 className="sec first">{t('dv_pairTitle')}</h3>
      <p className="muted">{t('dv_pairHelp')}</p>
      {error ? <div className="inline-error">{error}</div> : null}
      {!pairing ? (
        <Button kind="primary" onClick={start} disabled={busy}>
          {t('dv_pairStart')}
        </Button>
      ) : (
        <div className="pair-box">
          {pairing.reachable ? null : <div className="warn-box" role="alert">{t('dv_notReachable')}</div>}
          <QR text={pairing.link} size={208} />
          <dl className="pair-facts">
            <div>
              <dt>{t('dv_address')}</dt>
              <dd dir="ltr">{pairing.address}</dd>
            </div>
            {pairing.remote && pairing.remote !== pairing.address ? (
              <div>
                <dt>{t('dv_remote')}</dt>
                <dd dir="ltr">{pairing.remote}</dd>
              </div>
            ) : null}
            <div>
              <dt>{t('dv_code')}</dt>
              <dd dir="ltr">
                <code>{pairing.code}</code> <CopyButton text={pairing.code} />
              </dd>
            </div>
            <div>
              <dt>{t('dv_fingerprint')}</dt>
              <dd dir="ltr">
                <code>{pairing.fingerprint}</code>
              </dd>
            </div>
          </dl>
          <p className="muted">{t('dv_codeOnce')}</p>
          <Button kind="ghost" onClick={() => setPairing(null)}>
            {t('cancel')}
          </Button>
        </div>
      )}

      {requests.map((r) => (
        <div key={r.id} className="pair-request" role="alert">
          <strong>{t('dv_asks').replace('{name}', r.name)}</strong>
          <div className="muted">
            {t('dv_itsKey')} <code dir="ltr">{r.keyFingerprint}</code>
          </div>
          <div className="muted">{t('dv_checkKey')}</div>
          <div className="row-actions">
            <Button kind="primary" onClick={() => decide(r, true)}>{t('dv_accept')}</Button>
            <Button kind="ghost" onClick={() => decide(r, false)}>
              {t('dv_reject')}
            </Button>
          </div>
        </div>
      ))}

      <h3 className="sec">{t('dv_listTitle')}</h3>
      {state?.fingerprint ? (
        <p className="muted">
          {t('dv_hostKey')} <code dir="ltr">{state.fingerprint}</code>
        </p>
      ) : null}
      {!state ? null : state.devices.length === 0 ? (
        <p className="muted">{t('dv_none')}</p>
      ) : (
        <ul className="device-list">
          {state.devices.map((d) => (
            <li key={d.id}>
              <div>
                <strong>{d.name}</strong> <Badge>{d.kind === 'paired' ? t('dv_kindPaired') : t('dv_kindBrowser')}</Badge> {d.current ? <Badge tone="ok">{t('dv_thisOne')}</Badge> : null}
                <div className="muted">
                  {t('dv_lastSeen')} {relativeTime(new Date(d.lastSeen).toISOString())}
                </div>
              </div>
              <Button kind="danger" small onClick={() => revoke(d)}>
                {t('dv_revoke')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
