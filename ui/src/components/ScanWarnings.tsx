import { useT } from '../i18n'
import type { ScanFinding } from '../types'

/** What looks like a hidden order in a skill's text (security/project-trust.ts scanFindings), in the reader's language. */
export function scanLines(list: ScanFinding[], t: ReturnType<typeof useT>): string[] {
  return list.map((f) =>
    f.code === 'hidden'
      ? t('scan_hidden', { n: f.detail ?? '?' })
      : f.code === 'override'
        ? t('scan_override')
        : f.code === 'sends'
          ? t('scan_sends')
          : t('scan_private', { what: `⁨${f.detail ?? ''}⁩` }),
  )
}

export function ScanWarnings({ list }: { list?: ScanFinding[] }) {
  const t = useT()
  if (!list?.length) return null
  return (
    <div className="ask" role="status">
      <b>{t('scan_title')}</b>
      <ul className="dots">
        {scanLines(list, t).map((l) => (
          <li key={l} dir="auto">
            {l}
          </li>
        ))}
      </ul>
      <p className="t3">{t('scan_help')}</p>
    </div>
  )
}
