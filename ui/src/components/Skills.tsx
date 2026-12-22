import { useEffect, useState } from 'react'
import { api } from '../api'
import { useResource } from '../hooks'
import { useT } from '../i18n'
import type { ProposalRow, SkillRow } from '../types'
import { ProposalsPanel } from './Proposals'
import { Page, Part, Seg } from './rows'
import { ScanWarnings, scanLines } from './ScanWarnings'
import { useAct } from './toast'
import { Button, Dialog, Field, Switch } from './ui'

const BASE = '/api/manage/skills'

function Editor({ skill, onClose, onSaved }: { skill: SkillRow; onClose: () => void; onSaved: (s: SkillRow[]) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [text, setText] = useState<string | null>(null)
  // Load the raw file (front matter included) when the dialog opens.
  useEffect(() => {
    let live = true
    api<{ content: string }>('GET', `${BASE}/${encodeURIComponent(skill.name)}/source`)
      .then((r) => live && setText(r.content))
      .catch(() => live && setText(skill.body))
    return () => {
      live = false
    }
  }, [skill])
  if (text === null) {
    return (
      <Dialog title={skill.name} onClose={onClose} wide>
        <p className="t3">{t('loading')}</p>
      </Dialog>
    )
  }
  return (
    <Dialog title={<span className="mono" dir="ltr">{skill.name}</span>} onClose={onClose} wide>
      <p className="t2">{skill.editable ? t('s_editHelp') : t('s_builtinHelp')}</p>
      <ScanWarnings list={skill.warnings} />
      <textarea className="m" value={text} onChange={(e) => setText(e.target.value)} readOnly={!skill.editable} spellCheck={false} dir="ltr" rows={16} aria-label={skill.name} />
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {skill.editable ? t('cancel') : t('close')}
        </Button>
        {skill.editable ? (
          <Button
            kind="primary"
            disabled={!!busy || !text.trim()}
            onClick={() =>
              void act('save', () => api<SkillRow[]>('PATCH', `${BASE}/${encodeURIComponent(skill.name)}`, { content: text }), t('saved')).then((r) => r && (onSaved(r), onClose()))
            }
          >
            {t('save')}
          </Button>
        ) : null}
      </div>
    </Dialog>
  )
}

function CreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (s: SkillRow[], name: string) => void }) {
  const t = useT()
  const { busy, act } = useAct()
  const [name, setName] = useState('')
  const [scope, setScope] = useState<'user' | 'project'>('user')
  const valid = /^[a-z0-9][a-z0-9_-]{0,39}$/.test(name)
  return (
    <Dialog title={t('s_new')} onClose={onClose}>
      <Field label={t('p_name')} hint={t('s_nameHint')}>
        <input value={name} onChange={(e) => setName(e.target.value.toLowerCase())} dir="ltr" maxLength={40} autoFocus placeholder="release-notes" />
      </Field>
      <Field label={t('s_where')}>
        <Seg value={scope} label={t('s_where')} options={[{ value: 'user', label: t('s_everywhere') }, { value: 'project', label: t('s_thisProject') }]} onChange={setScope} />
      </Field>
      <div className="dialog-foot">
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button kind="primary" disabled={!valid || !!busy} onClick={() => void act('create', () => api<SkillRow[]>('POST', BASE, { name, scope })).then((r) => r && (onCreated(r, name), onClose()))}>
          {t('s_create')}
        </Button>
      </div>
    </Dialog>
  )
}

function SkillTable({ rows, onOpen, onToggle }: { rows: SkillRow[]; onOpen: (s: SkillRow) => void; onToggle: (s: SkillRow, on: boolean) => void }) {
  const t = useT()
  return (
    <table className="tb">
      <tbody>
        {rows.map((s) => (
          <tr key={s.name} className={s.enabled ? '' : 'is-off'}>
            <td>
              <b><bdi dir="ltr">{s.name}</bdi></b>
              <div className={s.warnings?.length ? 'bad' : 't3'} dir="auto">{s.warnings?.length ? t('sk_warn', { what: scanLines(s.warnings, t)[0]! }) : s.description}</div>
            </td>
            {s.source === 'builtin' ? null : <td className="t3">{t(`s_src_${s.source}` as 's_src_user')}</td>}
            <td><button className="link" onClick={() => onOpen(s)}>{s.editable ? t('edit') : t('s_view')}</button></td>
            <td><Switch checked={s.enabled} onChange={(v) => onToggle(s, v)} label={<span className="sr-only">{s.name}</span>} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Settings → Skills: written instructions the agent loads when they fit, and the ones it would like to add. */
export function SkillsPage() {
  const t = useT()
  const { act } = useAct()
  const res = useResource<SkillRow[]>('/api/manage/skills')
  const proposals = useResource<ProposalRow[]>('/api/manage/skill-proposals')
  const [open, setOpen] = useState<SkillRow | null>(null)
  const [creating, setCreating] = useState(false)
  const skills = res.data
  const toggle = (s: SkillRow, on: boolean): void => void act('toggle', () => api<SkillRow[]>('PATCH', `${BASE}/${encodeURIComponent(s.name)}`, { enabled: on })).then((r) => r && res.set(r))
  const mine = (skills ?? []).filter((s) => s.source !== 'builtin')
  return (
    <Page title={t('t_skills')} about={t('sk_about')} action={<Button onClick={() => setCreating(true)}>{t('s_new')}</Button>}>
      <ProposalsPanel rows={proposals.data} set={proposals.set} onInstalled={res.reload} />
      {skills ? null : <p className="t3">{res.error ?? t('loading')}</p>}
      {skills ? <Part title={t('sk_yours')} about={mine.length ? undefined : t('sk_none')}>{mine.length ? <SkillTable rows={mine} onOpen={setOpen} onToggle={toggle} /> : null}</Part> : null}
      {skills ? <Part title={t('sk_builtin')}><SkillTable rows={skills.filter((s) => s.source === 'builtin')} onOpen={setOpen} onToggle={toggle} /></Part> : null}
      {open ? <Editor skill={open} onClose={() => setOpen(null)} onSaved={res.set} /> : null}
      {creating ? <CreateDialog onClose={() => setCreating(false)} onCreated={(list, name) => (res.set(list), setOpen(list.find((s) => s.name === name) ?? null))} /> : null}
    </Page>
  )
}
