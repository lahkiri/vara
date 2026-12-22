import React, { useEffect, useState } from 'react'
import { Text, useInput, useStdout } from 'ink'
import type { VaraConfig } from '../config/config.js'
import { MCP_PRESETS, type McpHub, type ServerView } from '../mcp/hub.js'
import type { McpServerConfig } from '../mcp/client.js'
import { windowStart, useSync } from './providers.js'
import { serverFromInput } from '../mcp/input.js'
import { truncate } from './entries.js'
import { Field, Screen, chosen } from './screen.js'
import { theme } from './theme.js'

const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,30}$/

export { serverFromInput, splitCommand } from '../mcp/input.js'

type Row = { kind: 'server'; view: ServerView } | { kind: 'preset'; index: number } | { kind: 'custom' }

const STATE: Record<string, { text: string; color: () => string }> = {
  ready: { text: 'connected', color: () => theme.ok },
  error: { text: 'stopped', color: () => theme.err },
  connecting: { text: 'connecting', color: () => theme.run },
  disabled: { text: 'off', color: () => theme.muted },
}

/**
 * /mcp: connect external tool servers. Add one in two keystrokes from the
 * presets, or paste any command line / URL. Status is live.
 */
export function McpScreen({
  config,
  hub,
  maxRows = 10,
  onChange,
  onClose,
}: {
  config: VaraConfig
  hub: McpHub
  maxRows?: number
  onChange: (config: VaraConfig) => void
  onClose: () => void
}): React.ReactElement {
  const [cfg, setCfg, cfgR] = useSync(config)
  const [, setTick] = useState(0)
  const [screen, setScreen, screenR] = useSync<'list' | 'tools' | 'name' | 'command' | 'confirm'>('list')
  const [idx, setIdx, idxR] = useSync(0)
  const [text, setText, textR] = useSync('')
  const [draftName, , draftR] = useSync('')
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null)

  useEffect(() => hub.onChange(() => setTick((t) => t + 1)), [hub])

  const { stdout } = useStdout()
  const servers = cfg.mcp.servers
  const views = hub.view(servers)
  const rows: Row[] = [
    ...views.map((view): Row => ({ kind: 'server', view })),
    { kind: 'custom' },
    ...MCP_PRESETS.map((p, index) => ({ p, index }))
      .filter(({ p }) => !servers[p.name])
      .map(({ index }): Row => ({ kind: 'preset', index })),
  ]
  const sel = Math.min(idx, rows.length - 1)

  const apply = (next: VaraConfig) => {
    setCfg(next)
    onChange(next)
  }
  const setServers = (s: Record<string, McpServerConfig>) => apply({ ...cfgR.current, mcp: { ...cfgR.current.mcp, servers: s as never } })

  const add = (name: string, server: McpServerConfig) => {
    setServers({ ...cfgR.current.mcp.servers, [name]: { args: [], env: {}, secretEnv: [], headers: {}, ...server, enabled: true } as never })
    setMsg({ text: `${name} added, connecting`, err: false })
  }

  useInput((raw, key) => {
    const screen = screenR.current
    const rowsNow = (() => {
      const sv = cfgR.current.mcp.servers
      return [
        ...Object.keys(sv).map((name) => ({ kind: 'server' as const, name })),
        { kind: 'custom' as const },
        ...MCP_PRESETS.map((_, index) => ({ kind: 'preset' as const, index })).filter((r) => !sv[MCP_PRESETS[r.index]!.name]),
      ]
    })()
    const i = Math.min(idxR.current, rowsNow.length - 1)
    const row = rowsNow[i]

    if (screen === 'name' || screen === 'command') {
      if (key.escape) {
        setScreen('list')
        setText('')
        return
      }
      if (key.return) {
        const t = textR.current.trim()
        if (screen === 'name') {
          if (!NAME_RE.test(t)) return setMsg({ text: 'Name: letters, digits, "-" or "_".', err: true })
          if (cfgR.current.mcp.servers[t]) return setMsg({ text: `"${t}" already exists.`, err: true })
          draftR.current = t
          setText('')
          setMsg(null)
          return setScreen('command')
        }
        const parsed = serverFromInput(t)
        if (typeof parsed === 'string') return setMsg({ text: parsed, err: true })
        add(draftR.current, parsed)
        setText('')
        return setScreen('list')
      }
      if (key.backspace || key.delete) return setText((s) => s.slice(0, -1))
      if (raw && !key.ctrl && !key.meta && raw >= ' ') setText((s) => s + raw.replace(/[\r\n]/g, ''))
      return
    }
    if (screen === 'confirm') {
      if ((raw === 'y' || raw === 'Y') && row?.kind === 'server') {
        const { [row.name]: _gone, ...rest } = cfgR.current.mcp.servers
        setServers(rest)
        setIdx(0)
      }
      return setScreen('list')
    }
    if (screen === 'tools') {
      if (key.escape || key.return) setScreen('list')
      return
    }

    if (key.escape) return onClose()
    if (key.upArrow) return setIdx(Math.max(0, i - 1))
    if (key.downArrow) return setIdx(Math.min(rowsNow.length - 1, i + 1))
    if (!row) return
    if (key.return) {
      if (row.kind === 'custom') {
        setText('')
        setMsg(null)
        return setScreen('name')
      }
      if (row.kind === 'preset') {
        const p = MCP_PRESETS[row.index]!
        return add(p.name, p.config)
      }
      return setScreen('tools')
    }
    if (row.kind !== 'server') return
    if (raw === 't') {
      const cur = cfgR.current.mcp.servers[row.name]!
      return setServers({ ...cfgR.current.mcp.servers, [row.name]: { ...cur, enabled: cur.enabled === false } })
    }
    if (raw === 'r') {
      setMsg({ text: `Reconnecting ${row.name}`, err: false })
      return void hub.reconnect(row.name).then(() => setTick((t) => t + 1))
    }
    if (raw === 'd') return setScreen('confirm')
  })

  const width = Math.max(40, (stdout?.columns ?? 100) - 4)
  const banner = msg ? <Text color={msg.err ? theme.err : theme.ok} wrap="truncate-end">{msg.text}</Text> : null
  if (screen === 'name' || screen === 'command') {
    return (
      <Screen
        title={screen === 'command' ? `Add ${draftR.current}` : 'Add a tool'}
        foot={<>{banner}<Text color={theme.muted} wrap="truncate-end">Never paste a token here. Keep it with  vara secret set NAME  and name it under secretEnv in the config.</Text></>}
        keys={[['Enter', screen === 'command' ? 'connect' : 'next'], ['Esc', 'cancel']]}
      >
        <Text bold>{screen === 'name' ? 'What should it be called?' : 'The command that starts it, or its address'}</Text>
        <Field value={text} hint={screen === 'name' ? 'docs' : 'npx -y @modelcontextprotocol/server-memory, or https://mcp.example.com/mcp'} />
      </Screen>
    )
  }

  const toolsOf = (name: string) => hub.tools().filter((t) => t.name.startsWith(`mcp__${name.replace(/[^a-zA-Z0-9_-]/g, '_')}__`))
  const selRow = rows[sel]
  if (screen === 'tools' && selRow?.kind === 'server') {
    const v = selRow.view
    const list = toolsOf(v.name)
    const label = Math.min(34, Math.floor(width * 0.35))
    return (
      <Screen
        title={<>{v.name}<Text bold={false} color={STATE[v.status]?.color()}>  {STATE[v.status]?.text ?? v.status}</Text></>}
        right={`${list.length} tools`}
        foot={v.error ? <Text color={theme.err} wrap="truncate-end">{v.error}</Text> : <Text color={theme.muted} wrap="truncate-end">{v.config.url ?? [v.config.command, ...(v.config.args ?? [])].join(' ')}</Text>}
        keys={[['Esc', 'back']]}
      >
        {list.slice(0, maxRows).map((t) => (
          <Text key={t.name} wrap="truncate-end">
            {truncate(t.name.split('__').slice(2).join('__'), label - 2).padEnd(label)}
            <Text color={t.readonly ? theme.muted : theme.warn}>{(t.readonly ? 'only reads' : 'changes things').padEnd(16)}</Text>
            <Text color={theme.soft}>{t.description.replace(/^\[MCP [^\]]*\]\s*/, '').replace(/\s+/g, ' ')}</Text>
          </Text>
        ))}
        {list.length > maxRows ? <Text color={theme.muted}>{list.length - maxRows} more</Text> : null}
      </Screen>
    )
  }
  if (screen === 'confirm' && selRow?.kind === 'server') {
    return (
      <Screen title={`Remove ${selRow.view.name}?`} keys={[['y', 'remove'], ['Esc', 'keep it']]}>
        <Text color={theme.soft}>VARA can no longer use it. You can add it again.</Text>
      </Screen>
    )
  }

  const start = windowStart(sel, maxRows, rows.length)
  const name = Math.min(24, Math.floor(width * 0.24))
  const server = selRow?.kind === 'server' ? selRow.view : null
  return (
    <Screen
      title="Tools"
      right="services and programs VARA can use while it works"
      foot={banner ?? (server?.error ? <Text color={theme.err} wrap="truncate-end">{server.error}</Text> : <Text color={theme.soft} wrap="truncate-end">{server ? (server.config.url ?? [server.config.command, ...(server.config.args ?? [])].join(' ')) : selRow?.kind === 'custom' ? 'Any program that speaks MCP, by its command or its address.' : 'Enter adds it.'}</Text>)}
      keys={server ? [['Enter', 'what it can do'], ['t', server.status === 'disabled' ? 'on' : 'off'], ['r', 'reconnect'], ['d', 'remove'], ['Esc', 'back']] : [['Enter', 'add'], ['Esc', 'back']]}
    >
      {rows.slice(start, start + maxRows).map((r, k) => {
        const on = chosen(start + k === sel)
        if (r.kind !== 'server') {
          const p = r.kind === 'preset' ? MCP_PRESETS[r.index]! : null
          return <Text key={p?.name ?? 'custom'} wrap="truncate-end" {...on}>{'  '}<Text color={theme.soft}>{`+ ${truncate(p?.label ?? 'Your own', name - 4)}`.padEnd(name)}</Text><Text color={theme.muted}>{truncate(p?.note ?? 'by command or address', width - name - 2).padEnd(width - name - 2)}</Text></Text>
        }
        const v = r.view
        const list = toolsOf(v.name)
        const writes = list.filter((t) => !t.readonly).length
        const st = STATE[v.status]
        return (
          <Text key={v.name} wrap="truncate-end" {...on}>
            {'  '}{truncate(v.name, name - 2).padEnd(name)}
            <Text color={theme.muted}>{(v.config.url ? 'remote' : 'local').padEnd(10)}</Text>
            <Text color={theme.soft}>{(v.status === 'ready' ? `${v.tools} tools${writes ? `, ${writes} change things` : ''}` : '').padEnd(Math.max(1, width - name - 30))}</Text>
            <Text color={st?.color()}>{(st?.text ?? v.status).padStart(16)}</Text>{'  '}
          </Text>
        )
      })}
    </Screen>
  )
}
