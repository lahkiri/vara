import { useState } from 'react'
import { api, ApiError } from '../api'
import { useResource } from '../hooks'
import { useT } from '../i18n'
import type { BrowserAccount } from '../types'
import { Part, Row, Rows } from './rows'
import { useToast } from './toast'
import { Button } from './ui'

const PATH = '/api/browser/accounts'

/** The sets of sign-ins of VARA's browser, one row each: what is kept, and forgetting it. */
export function AccountRows({ accounts, sure, busy, onAsk, onForget }: { accounts: BrowserAccount[]; sure: string | null; busy: boolean; onAsk: (name: string | null) => void; onForget: (name: string) => void }) {
  const t = useT()
  return (
    <Rows>
      {accounts.map((a) => (
        <Row key={a.name} label={a.name === 'main' ? t('bw_keptMain') : <bdi>{a.name}</bdi>} help={t(a.open ? 'bw_forgetOpen' : a.name === 'main' ? 'bw_keptMainHelp' : 'bw_keptOwn')}>
          {sure === a.name ? (
            <>
              <Button kind="danger" disabled={busy} onClick={() => onForget(a.name)}>{t('bw_forgetSure')}</Button>
              <Button kind="ghost" onClick={() => onAsk(null)}>{t('cancel')}</Button>
            </>
          ) : <Button disabled={a.open || busy} onClick={() => onAsk(a.name)}>{t('bw_forget')}</Button>}
        </Row>
      ))}
    </Rows>
  )
}

export function BrowserAccounts() {
  const t = useT()
  const toast = useToast()
  const res = useResource<{ accounts: BrowserAccount[] }>(PATH)
  const [sure, setSure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const forget = async (name: string): Promise<void> => {
    setBusy(true)
    try {
      await api('DELETE', `${PATH}/${encodeURIComponent(name)}`)
      toast(t('bw_forgot'))
    } catch (e) {
      toast(e instanceof ApiError && e.status === 409 ? t('bw_forgetOpen') : e, 'err')
    } finally {
      setBusy(false)
      setSure(null)
      res.reload()
    }
  }
  if (!res.data) return null
  return (
    <Part title={t('bw_kept')} about={t('bw_keptHelp')}>
      <AccountRows accounts={res.data.accounts} sure={sure} busy={busy} onAsk={setSure} onForget={(n) => void forget(n)} />
    </Part>
  )
}
