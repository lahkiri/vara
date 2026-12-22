import { useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { useT, type Key } from '../i18n'
import type { Grant, HealthLine, Me, SettingsState } from '../types'
import { Page, Part, Row, Rows, Seg, Toggle } from './rows'
import { useAct } from './toast'
import { Button, CopyButton, Dialog, Icon } from './ui'

function describeGrant(g: Grant, t: ReturnType<typeof useT>): string[] {
  const out: string[] = []
  if (g.watch) out.push(t('canWatch'))
  if (g.sendShared) out.push(t('canSendShared'))
  if (g.ownSession) out.push(t('canOwn'))
  out.push(g.mode === 'plan' ? t('readonlyAgent') : t('yourAgentBuild'))
  if (g.maxModelCalls) out.push(`${t('maxCalls')}: ${g.maxModelCalls}`)
  if (g.maxCostUsd) out.push(`${t('maxCost')}: ${g.maxCostUsd}`)
  return out
}

const KEYS: Array<[string, Key]> = [
  ['Ctrl K', 'k_palette'], ['Ctrl Shift O', 'k_new'], ['Ctrl .', 'k_panel'], ['@', 'k_mention'], ['/', 'k_slash'], ['Shift Enter', 'k_newline'], ['Y', 'k_yes'], ['N', 'k_no'],
]

/** What a bug report needs and nothing else: versions and settings by name, no paths, no text from any session. */
function report(me: Me, health: HealthLine[] | null): string {
  const lines = [`VARA ${me.host.version}`, `Browser: ${navigator.userAgent}`, ...(health ?? []).filter((h) => h.key !== 'keys').map((h) => `${h.key}: ${h.ok ? h.value || 'found' : 'not found'}`), `Language: ${document.documentElement.lang}, theme: ${document.documentElement.dataset['theme'] ?? ''}`]
  return `${lines.join('\n')}\n\nWhat happened:\n\nWhat I expected:\n`
}

/** Settings → About and updates: this VARA, what it finds on this computer, and the keys. */
export function AboutPage({ me }: { me: Me }) {
  const t = useT()
  const owner = me.role === 'owner'
  const { act } = useAct()
  const health = useResource<HealthLine[]>(owner ? '/api/manage/health' : null)
  const settings = useResource<SettingsState>(owner ? '/api/manage/settings' : null)
  const [text, setText] = useState<string | null>(null)
  const patch = (updates: unknown): void => void act('save', () => api<SettingsState>('PATCH', '/api/manage/settings', { updates })).then((r) => r && settings.set(r))
  const up = me.host.update
  const u = settings.data?.updates
  return (
    <Page title={t('t_about')} about={t(owner ? 'ab_about' : 'ab_guest')}>
      <div className="card hd ab-version">
        <div>
          <b>{up ? t('ab_ready', { v: up.latest }) : t('ab_version', { v: me.host.version })}</b>
          <p className="t3">{up ? t('ab_have', { v: up.current }) : owner ? t(u?.check === false ? 'ab_notChecked' : 'ab_newest') : null}</p>
        </div>
        {up ? <><a className="btn" href={up.url} target="_blank" rel="noreferrer noopener">{t('ab_changes')}</a><span className="cell-acts"><code>vara update</code><CopyButton text="vara update" /></span></> : null}
      </div>
      {up ? <p className="t3 note-line">{t('ab_how')}</p> : null}
      {u ? (
        <Rows>
          <Row label={t('a_channel')} help={t('ab_channelHelp')}><Seg value={u.channel} label={t('a_channel')} options={[{ value: 'stable', label: t('a_channelStable') }, { value: 'beta', label: t('a_channelBeta') }]} onChange={(v) => patch({ channel: v })} /></Row>
          <Toggle label={t('a_updates')} help={t('ab_checkHelp')} on={u.check} onChange={(v) => patch({ check: v })} />
        </Rows>
      ) : null}
      {me.role === 'guest' ? <Part title={`${t('youAre')} ${me.name}`}><ul className="dots">{describeGrant(me.grant, t).map((x) => <li key={x}>{x}</li>)}</ul></Part> : null}
      {health.data ? (
        <Part title={t('ab_health')}>
          <table className="tb c">
            <tbody>
              {health.data.map((h) => (
                <tr key={h.key}>
                  <td>{h.ok ? <span className="cell-name"><i className="dot st-ok" />{t(`ab_h_${h.key}` as Key, { v: h.value })}</span> : <span className="cell-name wait"><Icon name="alert" size={14} />{t(`ab_no_${h.key}` as Key)}</span>}</td>
                  <td className="t3">{t(`ab_${h.ok ? 'w' : 'm'}_${h.key}` as Key, { v: h.value })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Part>
      ) : null}
      <Part title={t('k_title')}>
        <dl className="keys">
          {KEYS.filter(([k]) => owner || !['Y', 'N'].includes(k)).map(([k, label]) => <div key={k}><dt className="t2">{t(label)}</dt><dd>{k.split(' ').map((p) => <kbd key={p}>{p}</kbd>)}</dd></div>)}
        </dl>
      </Part>
      {owner ? (
        <Rows>
          <Row label={t('folder')} help={<bdi dir="ltr" className="m">{me.host.folder}</bdi>} />
          <Row label={t('ab_report')} help={t('ab_reportHelp')}><Button onClick={() => setText(report(me, health.data))}>{t('ab_prepare')}</Button></Row>
        </Rows>
      ) : null}
      {text !== null ? (
        <Dialog title={t('ab_report')} onClose={() => setText(null)} wide>
          <p className="t2">{t('ab_reportRead')}</p>
          <textarea rows={12} dir="ltr" className="m" value={text} onChange={(e) => setText(e.target.value)} aria-label={t('ab_report')} />
          <div className="dialog-foot">
            <CopyButton text={text} />
            <a className="btn btn-primary" href={`https://github.com/lahkiri/vara/issues/new?body=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer noopener">{t('ab_open')}</a>
          </div>
        </Dialog>
      ) : null}
    </Page>
  )
}
