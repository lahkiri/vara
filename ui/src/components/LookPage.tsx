import { useContext, useState } from 'react'
import { LangContext, useT, type Key, type Lang } from '../i18n'
import { SIZES, usePrefs } from '../prefs'
import { DENSITY_IDS, FONTS, OWN_THEMES, PALETTES, applyDensity, applyFont, savedDensity, savedFont, type Theme } from '../theme'
import { Picker } from './Picker'
import { Page, Part, Row, Rows, Seg, Toggle } from './rows'

/** A theme as a small window: the sidebar, a sheet, a removed line and an added one. */
function Mini({ th, split }: { th: Theme; split?: Theme }) {
  return (
    <span className="mini" style={{ background: split ? `linear-gradient(90deg, ${split.bg} 50%, ${th.bg} 50%)` : th.bg }} aria-hidden="true">
      <span className="mini-side">{[1, 0.6, 0.6, 0.6].map((o, i) => <i key={i} style={{ background: split ? split.text : th.text, opacity: o * 0.45 }} />)}</span>
      <span className="mini-sheet" style={{ background: split ? `linear-gradient(90deg, ${split.surface} 42%, ${th.surface} 42%)` : th.surface, ...(th.id === 'contrast' ? { boxShadow: `inset 0 0 0 1px ${th.border}` } : {}) }}>
        <i style={{ background: th.text, inlineSize: '60%', opacity: 0.8 }} />
        <i style={{ background: th.text, inlineSize: '85%', opacity: 0.35 }} />
        <i className="tall" style={{ background: th.err, opacity: 0.4 }} />
        <i className="tall" style={{ background: th.ok, opacity: 0.5 }} />
      </span>
    </span>
  )
}

/** Settings → Appearance: how VARA looks in this browser. */
export function LookPage({ theme, onTheme, owner }: { theme: Theme; onTheme: (t: Theme) => void; owner: boolean }) {
  const t = useT()
  const { lang, setLang } = useContext(LangContext)
  const { prefs, setPrefs } = usePrefs()
  const [font, setFont] = useState(savedFont)
  const [density, setDensity] = useState(savedDensity)
  const own = OWN_THEMES.some((x) => x.id === theme.id)
  const light = OWN_THEMES.find((x) => x.id === 'light')!
  return (
    <Page title={t('t_look')} about={t('lk_about')}>
      <div className="pr themes" role="radiogroup" aria-label={t('theme')}>
        {OWN_THEMES.map((th) => (
          <button key={th.id} role="radio" aria-checked={th.id === theme.id} className={`pc${th.id === theme.id ? ' on' : ''}`} onClick={() => onTheme(th)}>
            <Mini th={th} {...(th.id === 'system' ? { split: light } : {})} />
            <b>{t(`lk_t_${th.id}` as Key)}</b>
          </button>
        ))}
      </div>
      <Rows>
        <Row label={t('lk_more')} help={t('lk_moreHelp')}>
          <Picker value={own ? '' : theme.id} options={[{ value: '', label: t('lk_none') }, ...PALETTES.map((p) => ({ value: p.id, label: p.label }))]} onChange={(id) => onTheme(PALETTES.find((p) => p.id === id) ?? OWN_THEMES.find((x) => x.id === 'vara')!)} label={t('lk_more')} search={false} />
        </Row>
        <Row label={t('language')} help={t('lk_langHelp')}><Seg value={lang} label={t('language')} options={(['en', 'ar'] as Lang[]).map((l) => ({ value: l, label: l === 'en' ? 'English' : 'العربية' }))} onChange={setLang} /></Row>
        <Row label={t('density')} help={t('lk_densityHelp')}><Seg value={density} label={t('density')} options={DENSITY_IDS.map((d) => ({ value: d, label: t(`density_${d}` as Key) }))} onChange={(d) => (applyDensity(d), setDensity(d))} /></Row>
        <Row label={t('lk_size')} help={t('lk_sizeHelp')}><Seg value={String(prefs.size)} label={t('lk_size')} options={SIZES.map((x) => ({ value: String(x), label: String(x) }))} onChange={(v) => setPrefs({ size: Number(v) as typeof prefs.size })} /></Row>
        <Row label={t('font')} help={<bdi dir="ltr" className="m">const total = taxOnce(net, region) // 0O 1lI</bdi>}><Picker value={font} options={FONTS.map((f) => ({ value: f.id, label: f.label, hint: f.sample }))} onChange={(id) => (applyFont(id), setFont(id))} label={t('font')} search={false} /></Row>
      </Rows>
      <Part title={t('lk_in')}>
        <Rows>
          <Toggle label={t('l_toolDetails')} on={prefs.toolDetails} onChange={(v) => setPrefs({ toolDetails: v })} />
          {owner ? <Toggle label={t('l_thinking')} help={t('lk_thinkingHelp')} on={prefs.showThinking} onChange={(v) => setPrefs({ showThinking: v })} /> : null}
          <Toggle label={t('lk_beside')} help={t('lk_besideHelp')} on={prefs.beside} onChange={(v) => setPrefs({ beside: v })} />
          <Toggle label={t('l_wrap')} on={prefs.wrap} onChange={(v) => setPrefs({ wrap: v })} />
          <Toggle label={t('lk_tabs')} help={t('lk_tabsHelp')} on={prefs.tabs} onChange={(v) => setPrefs({ tabs: v })} />
        </Rows>
      </Part>
    </Page>
  )
}
