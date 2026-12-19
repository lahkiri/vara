import { useState } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import type { Workspace } from '../types'
import { useAct } from './toast'
import { Button, Dialog, Field, Icon } from './ui'

/**
 * Workspaces (owner only): group chats like projects, each with instructions every chat in it
 * follows and, if you like, a folder its new chats work in. Deleting one keeps its chats.
 */

/** The picker at the top of the session list: all chats, or one workspace. */
export function WorkspacePicker({ list, current, onPick, onChanged }: { list: Workspace[]; current: string | null; onPick: (id: string | null) => void; onChanged: () => void }) {
  const t = useT()
  const [editing, setEditing] = useState<Workspace | 'new' | null>(null)
  const active = list.find((w) => w.id === current) ?? null
  return (
    <div className="ws-picker">
      <label className="ws-select">
        <Icon name="folder" size={14} />
        <select
          value={active?.id ?? ''}
          aria-label={t('ws_title')}
          onChange={(e) => {
            if (e.target.value === '__new') setEditing('new')
            else onPick(e.target.value || null)
          }}
        >
          <option value="">{t('ws_all')}</option>
          {list.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
              {typeof w.sessions === 'number' ? ` (${w.sessions})` : ''}
            </option>
          ))}
          <option value="__new">{t('ws_new')}</option>
        </select>
      </label>
      {active ? (
        <button className="icon-btn" onClick={() => setEditing(active)} aria-label={t('ws_edit')} title={t('ws_edit')}>
          <Icon name="settings" size={14} />
        </button>
      ) : null}
      {editing ? (
        <WorkspaceDialog
          ws={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(w) => {
            setEditing(null)
            onChanged()
            onPick(w ? w.id : null)
          }}
        />
      ) : null}
    </div>
  )
}

/** Create, rename, change the instructions or folder of, or delete a workspace. */
export function WorkspaceDialog({ ws, onClose, onSaved }: { ws: Workspace | null; onClose: () => void; onSaved: (w: Workspace | null) => void }) {
  const t = useT()
  const { act, busy } = useAct()
  const [name, setName] = useState(ws?.name ?? '')
  const [instructions, setInstructions] = useState(ws?.instructions ?? '')
  const [folder, setFolder] = useState(ws?.folder ?? '')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const save = async (): Promise<void> => {
    const body = { name, instructions, folder: folder.trim() }
    const r = await act('ws', () => (ws ? api<Workspace>('PATCH', `/api/workspaces/${encodeURIComponent(ws.id)}`, body) : api<Workspace>('POST', '/api/workspaces', body)), t('saved'))
    if (r) onSaved(r)
  }
  const remove = async (): Promise<void> => {
    if (!ws) return
    const r = await act('ws-del', () => api<true>('DELETE', `/api/workspaces/${encodeURIComponent(ws.id)}`), t('ws_deleted'))
    if (r) onSaved(null)
  }
  return (
    <Dialog title={ws ? t('ws_edit') : t('ws_new')} onClose={onClose} wide>
      <Field label={t('ws_name')}>
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} dir="auto" autoFocus />
      </Field>
      <Field label={t('ws_instructions')} hint={t('ws_instructionsHint')}>
        <textarea value={instructions} maxLength={8000} rows={8} onChange={(e) => setInstructions(e.target.value)} dir="auto" />
      </Field>
      <Field label={t('ws_folder')} hint={t('ws_folderHint')}>
        <input value={folder} onChange={(e) => setFolder(e.target.value)} dir="ltr" placeholder="/path/to/project" />
      </Field>
      <div className="dialog-foot">
        {ws ? (
          confirmDelete ? (
            <Button kind="danger" onClick={() => void remove()} disabled={!!busy}>
              {t('ws_deleteConfirm')}
            </Button>
          ) : (
            <Button kind="ghost" icon="trash" onClick={() => setConfirmDelete(true)}>
              {t('ws_delete')}
            </Button>
          )
        ) : null}
        <span className="spacer" />
        <Button kind="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button kind="primary" onClick={() => void save()} disabled={!name.trim() || !!busy}>
          {t('save')}
        </Button>
      </div>
    </Dialog>
  )
}

/** In a chat's side panel: which workspace it belongs to (owner's own chats only). */
export function WorkspaceMove({ sessionId, current, list, onMoved }: { sessionId: string; current: string | undefined; list: Workspace[]; onMoved: () => void }) {
  const t = useT()
  const { act } = useAct()
  const [value, setValue] = useState(current ?? '')
  return (
    <select
      value={value}
      aria-label={t('ws_title')}
      onChange={(e) => {
        const next = e.target.value
        void act('ws-move', () => api<true>('POST', `/api/sessions/${encodeURIComponent(sessionId)}/workspace`, { workspaceId: next || null }), t('saved')).then((r) => {
          if (!r) return
          setValue(next)
          onMoved()
        })
      }}
    >
      <option value="">{t('ws_none')}</option>
      {list.map((w) => (
        <option key={w.id} value={w.id}>
          {w.name}
        </option>
      ))}
    </select>
  )
}
