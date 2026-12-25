import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Box, Text, useInput, useStdout } from 'ink'
import type { VaraConfig, ProviderEntry } from '../config/config.js'
import {
  activate,
  activeProviderName,
  addCustomProvider,
  addModel,
  addProviderFromPreset,
  contextOrigin,
  mergeDiscovered,
  removeModel,
  removeProvider,
  secretNameFor,
  setModelContext,
  setModelStatus,
  setModelThinking,
  thinkingFor,
  validProviderName,
  type WindowOrigin,
} from '../config/providers.js'
import { chatGptSignIn, type Attempt } from '../signin/flows.js'
import { keepSignIn, type SignedIn } from '../signin/tokens.js'
import { PRESETS, type ProviderPreset } from '../llm/presets.js'
import { checkModel, discoverModels, mapLimit, type CheckResult, type Endpoint } from '../llm/discovery.js'
import type { FoundModel } from '../config/providers.js'
import { keySource, resolveApiKey } from '../runtime.js'
import { setSecret } from '../security/vault.js'
import { registerSecret, scrubAll } from '../security/redact.js'
import { formatTokens } from '../core/context.js'
import { nextLevel } from '../llm/capabilities.js'
import { truncate } from './entries.js'
import { Field, Screen, chosen } from './screen.js'
import { theme } from './theme.js'

/** Everything the manager does outside React — injectable so it is testable offline. */
export interface ManagerDeps {
  discover(ep: Endpoint): Promise<FoundModel[]>
  check(ep: Endpoint, model: string): Promise<CheckResult>
  endpoint(entry: ProviderEntry): Promise<Endpoint>
  saveKey(secretName: string, value: string): Promise<void>
  /** Sign in with a ChatGPT account. */
  signIn(): Promise<Attempt<SignedIn>>
  keyState(entry: ProviderEntry): Promise<'vault' | 'env' | 'none' | 'not needed'>
}

export const defaultDeps: ManagerDeps = {
  discover: (ep) => discoverModels(ep),
  check: (ep, model) => checkModel(ep, model),
  endpoint: async (entry) => ({
    type: entry.type,
    baseUrl: entry.baseUrl,
    apiKey: await resolveApiKey(entry),
    ...(entry.flavor ? { flavor: entry.flavor } : {}),
  }),
  saveKey: async (name, value) => {
    await setSecret(name, value)
    registerSecret(value, name)
  },
  signIn: () => chatGptSignIn(),
  keyState: (entry) => keySource(entry),
}

/** "128k" / "1m" / "200000" → tokens. Empty → null (reset to automatic). */
export function parseTokens(text: string): number | null | undefined {
  const t = text.trim().toLowerCase().replace(/[,_\s]/g, '')
  if (!t) return null
  const m = /^(\d+(?:\.\d+)?)([km]?)$/.exec(t)
  if (!m) return undefined
  const n = Number(m[1]) * (m[2] === 'k' ? 1_000 : m[2] === 'm' ? 1_000_000 : 1)
  return Number.isFinite(n) && n >= 256 ? Math.round(n) : undefined
}

/** First index of a `size`-row window that keeps `selected` visible. */
export function windowStart(selected: number, size: number, total: number): number {
  if (total <= size) return 0
  return Math.max(0, Math.min(selected - Math.floor(size / 2), total - size))
}

/**
 * State whose latest value is readable synchronously. Two keystrokes can reach
 * the handler before React re-renders (a paste followed by Enter); reading the
 * ref keeps the second one from acting on stale state.
 */
export function useSync<T>(init: T): [T, (v: T | ((p: T) => T)) => void, React.MutableRefObject<T>] {
  const [value, setValue] = useState(init)
  const ref = useRef(init)
  const set = useCallback((next: T | ((p: T) => T)) => {
    ref.current = typeof next === 'function' ? (next as (p: T) => T)(ref.current) : next
    setValue(ref.current)
  }, [])
  return [value, set, ref]
}

type Screen = 'signin' | 'list' | 'models' | 'key' | 'custom' | 'ctx' | 'add-model' | 'filter' | 'confirm'
type Row =
  | { kind: 'provider'; name: string; entry: ProviderEntry }
  | { kind: 'preset'; preset: ProviderPreset }
  | { kind: 'custom' }

const CUSTOM_STEPS = ['name', 'type', 'url', 'key', 'models'] as const
type CustomStep = (typeof CUSTOM_STEPS)[number]

const ORIGIN_LABEL: Record<WindowOrigin, string> = { manual: 'set by you', api: 'from the provider', known: 'known', assumed: 'a guess' }

/** "thinks medium" for a model that can be told how hard to think; nothing for the rest. */
function thinkWords(cfg: VaraConfig, prov: string, id: string): string {
  const { support, level } = thinkingFor(cfg, id, prov)
  return !support || !level ? '' : level === 'off' ? 'thinking off' : `thinks ${level}`
}

export function ProviderManager({
  config,
  initial = 'list',
  maxRows = 10,
  deps: depsOverride,
  onChange,
  onUse,
  onClose,
}: {
  config: VaraConfig
  initial?: 'list' | 'models'
  maxRows?: number
  deps?: Partial<ManagerDeps>
  /** Called after every edit (providers, models, status, context) — persist it. */
  onChange: (config: VaraConfig) => void
  /** Called when the user picks a model to use. */
  onUse: (config: VaraConfig) => void
  onClose: () => void
}): React.ReactElement {
  const deps: ManagerDeps = { ...defaultDeps, ...depsOverride }
  const depsRef = useRef(deps)
  const { stdout } = useStdout()
  depsRef.current = deps

  const [cfg, setCfg] = useState(config)
  const cfgRef = useRef(config)
  const [screen, setScreen, screenR] = useSync<Screen>(initial === 'models' ? 'models' : 'list')
  const [prov, setProv, provR] = useSync(activeProviderName(config))
  const every = initial === 'models'
  const [index, setIndex, indexR] = useSync(0)
  const [query, setQuery, queryR] = useSync('')
  const [text, setText, textR] = useSync('')
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'err' | 'info' } | null>(null)
  const [keys, setKeys] = useState<Record<string, string>>({})
  const [pendingPreset, setPendingPreset, presetR] = useSync<ProviderPreset | null>(null)
  const [custom, setCustom, customR] = useSync<{ step: CustomStep; name: string; type: 'openai' | 'anthropic'; url: string; key: string }>({
    step: 'name',
    name: '',
    type: 'openai',
    url: '',
    key: '',
  })
  const [ctxStep, setCtxStep, ctxR] = useSync<{ stage: 'window' | 'output'; window?: number | null }>({ stage: 'window' })
  const mounted = useRef(true)
  const busyRef = useRef(false)
  useEffect(
    () => () => {
      mounted.current = false
    },
    [],
  )

  const say = useCallback((text: string, tone: 'ok' | 'err' | 'info' = 'info') => {
    if (mounted.current) setMsg({ text, tone })
  }, [])

  /** Apply an edit to the LATEST config (async tasks must not use stale state). */
  const commit = useCallback(
    (fn: (c: VaraConfig) => VaraConfig): VaraConfig => {
      const next = fn(cfgRef.current)
      cfgRef.current = next
      if (mounted.current) setCfg(next)
      onChange(next)
      return next
    },
    [onChange],
  )

  const refreshKeys = useCallback(async () => {
    const out: Record<string, string> = {}
    for (const [name, entry] of Object.entries(cfgRef.current.providers)) out[name] = await depsRef.current.keyState(entry)
    if (mounted.current) setKeys(out)
  }, [])
  useEffect(() => {
    void refreshKeys()
  }, [refreshKeys, cfg.providers])

  /** Run a long task with a busy banner; only one at a time. */
  const run = useCallback(async (label: string, task: () => Promise<void>) => {
    if (busyRef.current) return
    busyRef.current = true
    if (mounted.current) {
      setBusy(label)
      setMsg(null)
    }
    try {
      await task()
    } catch (err) {
      say(scrubAll((err as Error).message), 'err')
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(null)
    }
  }, [say])

  const fetchModels = useCallback(
    (name: string) =>
      run(`Fetching models from ${name}…`, async () => {
        const entry = cfgRef.current.providers[name]
        if (!entry) return
        const found = await depsRef.current.discover(await depsRef.current.endpoint(entry))
        if (!found.length) {
          say('The provider listed no models. Add one by name with n.', 'err')
          return
        }
        commit((c) => mergeDiscovered(c, name, found))
        say(`${found.length} models. t tests one, a tests them all.`, 'ok')
      }),
    [run, commit, say],
  )

  const testModels = useCallback(
    (name: string, ids: string[]) =>
      run(`Testing ${ids.length} model${ids.length === 1 ? '' : 's'}…`, async () => {
        const entry = cfgRef.current.providers[name]
        if (!entry || !ids.length) return
        const ep = await depsRef.current.endpoint(entry)
        let done = 0
        let okCount = 0
        await mapLimit(ids, 4, async (id) => {
          const r = await depsRef.current.check(ep, id)
          if (r.status === 'ok') okCount++
          commit((c) => (c.providers[name]?.models[id] ? setModelStatus(c, name, id, r.status, r.detail) : c))
          done++
          if (mounted.current) setBusy(`Testing models… ${done}/${ids.length}`)
        })
        say(`${okCount} of ${ids.length} work`, okCount === ids.length ? 'ok' : okCount === 0 ? 'err' : 'info')
      }),
    [run, commit, say],
  )

  /* ---------------- derived lists ---------------- */
  /** Computed from the refs so the key handler and the render always agree. */
  const derive = () => {
    const c = cfgRef.current
    const activeName = activeProviderName(c)
    const configured = Object.entries(c.providers)
      .sort(([x], [y]) => (x === activeName ? -1 : y === activeName ? 1 : x.localeCompare(y)))
      .map(([name, e]): Row => ({ kind: 'provider', name, entry: e }))
    const available = PRESETS.filter((p) => !c.providers[p.name]).map((preset): Row => ({ kind: 'preset', preset }))
    // "Custom provider" sits right under the configured ones so it is always in view.
    const rows: Row[] = [...configured, { kind: 'custom' }, ...available]
    const entry = c.providers[provR.current]
    // `/model` chooses from every provider that has a key, the one in use first; a provider's own page shows its own.
    const from = every ? configured.flatMap((r) => (r.kind === 'provider' && (r.name === activeName || (keys[r.name] ?? 'none') !== 'none') ? [r] : [])) : entry ? [{ name: provR.current, entry }] : []
    const allModels = from.flatMap((r) => Object.entries(r.entry.models).sort(([x], [y]) => x.localeCompare(y)).map(([id, m]) => [id, m, r.name] as const))
    const q = queryR.current.toLowerCase()
    const modelRows = q ? allModels.filter(([id, , from]) => `${id} ${from} ${c.providers[from]?.label ?? ''}`.toLowerCase().includes(q)) : allModels
    const listLen = screenR.current === 'list' ? rows.length : modelRows.length
    const sel = Math.min(indexR.current, Math.max(0, listLen - 1))
    return { c, activeName, rows, entry, allModels, modelRows, listLen, sel }
  }
  const { activeName, rows, entry, allModels, modelRows, sel } = derive()

  /* ---------------- actions ---------------- */
  const openProvider = (name: string) => {
    setProv(name)
    setQuery('')
    setIndex(0)
    setScreen('models')
  }

  const beginKey = (name: string, preset: ProviderPreset | null) => {
    setPendingPreset(preset)
    setProv(name)
    setText('')
    setMsg(null)
    setScreen('key')
  }

  const finishAddPreset = async (preset: ProviderPreset, key: string) => {
    await run('Saving…', async () => {
      if (key) await depsRef.current.saveKey(secretNameFor(preset.name), key)
      commit((c) => (c.providers[preset.name] ? c : addProviderFromPreset(c, preset)))
      openProvider(preset.name)
    })
    void fetchModels(preset.name)
  }

  /** The browser does it; here the address stands, and waits. */
  const signRef = useRef<Attempt<SignedIn> | null>(null)
  const [signUrl, setSignUrl] = useState('')
  const signIn = async (): Promise<void> => {
    setMsg(null)
    setText('')
    try {
      const a = await depsRef.current.signIn()
      signRef.current = a
      setSignUrl(a.url)
      setScreen('signin')
      const s = await a.done
      const name = 'chatgpt'
      await keepSignIn(secretNameFor(name), s)
      commit((c) => (c.providers[name] ? c : addProviderFromPreset(c, PRESETS.find((p) => p.name === name)!)))
      openProvider(name)
      say(s.who ? `Signed in as ${s.who}` : 'Signed in', 'ok')
      void refreshKeys()
      void fetchModels(name)
    } catch (e) {
      if (screenR.current === 'signin') setScreen('list')
      say(`Not signed in: ${(e as Error).message}`, 'err')
    } finally {
      signRef.current = null
    }
  }

  const submitKey = async () => {
    const key = textR.current.replace(/\s+/g, '')
    setText('')
    const p = presetR.current
    const name = p?.name ?? provR.current
    const e = cfgRef.current.providers[name]
    const envName = p?.apiKeyEnv ?? e?.apiKeyEnv ?? ''
    const hasEnv = !!(envName && process.env[envName])
    if (!key && !hasEnv) {
      say('Paste the key first.', 'err')
      return
    }
    if (p) {
      await finishAddPreset(p, key)
      return
    }
    await run('Saving key…', async () => {
      if (key) await depsRef.current.saveKey(e?.apiKeySecret || secretNameFor(name), key)
      setScreen('models')
      say(`Key saved for ${name}`, 'ok')
    })
    void refreshKeys()
    void fetchModels(name)
  }

  const submitCustom = async (value: string) => {
    const v = value.trim()
    const c = customR.current
    if (c.step === 'name') {
      const name = v.toLowerCase()
      if (!validProviderName(name)) return say('Use lowercase letters, digits, "-" or "_" (e.g. my-llm).', 'err')
      if (cfgRef.current.providers[name]) {
        // Not a dead end: its own screen is where the key and the models are changed.
        openProvider(name)
        return say(`"${name}" is already there. This is its page: change its key or models here.`, 'info')
      }
      setCustom({ ...c, name, step: 'type' })
      setText('')
      return say('', 'info')
    }
    if (c.step === 'type') {
      setCustom({ ...c, step: 'url' })
      setText('')
      return
    }
    if (c.step === 'url') {
      if (!/^https?:\/\//i.test(v)) return say('The address must start with http:// or https://', 'err')
      setCustom({ ...c, url: v, step: 'key' })
      setText('')
      return say('', 'info')
    }
    if (c.step === 'key') {
      setCustom({ ...c, key: v.replace(/\s+/g, ''), step: 'models' })
      setText('')
      return
    }
    // models: empty → fetch all; otherwise a comma-separated list.
    const ids = v.split(/[,\s]+/).filter(Boolean)
    await run('Adding provider…', async () => {
      commit((cur) => addCustomProvider(cur, { name: c.name, type: c.type, baseUrl: c.url, keyless: !c.key, models: ids }))
      if (c.key) await depsRef.current.saveKey(secretNameFor(c.name), c.key)
      openProvider(c.name)
    })
    setCustom({ step: 'name', name: '', type: 'openai', url: '', key: '' })
    setText('')
    if (!ids.length) void fetchModels(c.name)
    else void testModels(c.name, ids)
  }

  const use = (name: string, model: string) => {
    try {
      onUse(activate(cfgRef.current, name, model))
    } catch (err) {
      say((err as Error).message, 'err')
    }
  }

  /* ---------------- keyboard ---------------- */
  useInput((raw, key) => {
    if (busyRef.current) return // one thing at a time; the banner says what
    const screen = screenR.current
    const text = textR.current
    const query = queryR.current
    // In the list of every provider, what a key does is done to the provider of the row it is on.
    const at = every && screen === 'models' ? derive() : null
    const rowOf = at?.modelRows[at.sel]?.[2]
    if (rowOf && rowOf !== provR.current) setProv(rowOf)
    const prov = provR.current
    const custom = customR.current
    const ctxStep = ctxR.current
    const pendingPreset = presetR.current
    const { rows, entry, modelRows, listLen, sel } = derive()

    const typing = (setter: (fn: (s: string) => string) => void): boolean => {
      if (key.backspace || key.delete) {
        setter((s) => s.slice(0, -1))
        return true
      }
      if (raw && !key.ctrl && !key.meta && !key.return && !key.escape && !key.tab && raw >= ' ') {
        setter((s) => s + raw.replace(/[\r\n]/g, ''))
        return true
      }
      return false
    }

    /* text-entry screens */
    if (screen === 'key') {
      if (key.escape) {
        setScreen(pendingPreset ? 'list' : 'models')
        setPendingPreset(null)
        setText('')
        return
      }
      if (key.return) return void submitKey()
      typing(setText)
      return
    }
    if (screen === 'signin') {
      if (key.escape) return signRef.current?.cancel()
      if (key.return) return void (text.trim() ? signRef.current?.paste(text.trim()).catch((e: Error) => say(e.message, 'err')) : undefined)
      typing(setText)
      return
    }
    if (screen === 'custom') {
      if (key.escape) {
        setScreen('list')
        setCustom({ step: 'name', name: '', type: 'openai', url: '', key: '' })
        setText('')
        setMsg(null)
        return
      }
      if (custom.step === 'type') {
        if (key.tab || key.leftArrow || key.rightArrow || key.upArrow || key.downArrow) {
          setCustom((c) => ({ ...c, type: c.type === 'openai' ? 'anthropic' : 'openai' }))
          return
        }
        if (key.return) return void submitCustom('')
        return
      }
      if (key.return) return void submitCustom(text)
      typing(setText)
      return
    }
    if (screen === 'ctx') {
      if (key.escape) {
        setScreen('models')
        setText('')
        return
      }
      if (key.return) {
        const parsed = parseTokens(text)
        if (parsed === undefined) return say('Write a number like 128000, 128k or 1m (256 or more), or nothing for automatic.', 'err')
        const id = modelRows[sel]?.[0]
        if (!id) return
        if (ctxStep.stage === 'window') {
          setCtxStep({ stage: 'output', window: parsed })
          setText('')
          setMsg(null)
          return
        }
        commit((c) => setModelContext(c, prov, id, { contextWindow: ctxStep.window ?? null, maxOutputTokens: parsed }))
        say(`Saved for ${id}`, 'ok')
        setScreen('models')
        setText('')
        return
      }
      typing(setText)
      return
    }
    if (screen === 'add-model') {
      if (key.escape) {
        setScreen('models')
        setText('')
        return
      }
      if (key.return) {
        const id = text.trim()
        if (!id) return
        commit((c) => addModel(c, prov, id))
        setText('')
        setScreen('models')
        void testModels(prov, [id])
        return
      }
      typing(setText)
      return
    }
    if (screen === 'filter') {
      if (key.escape) {
        setQuery('')
        setScreen('models')
        return
      }
      if (key.return) {
        setScreen('models')
        return
      }
      if (typing(setQuery)) setIndex(0)
      return
    }
    if (screen === 'confirm') {
      if (raw === 'y' || raw === 'Y') {
        try {
          commit((c) => removeProvider(c, prov))
          say(`Removed ${prov}`, 'ok')
        } catch (err) {
          say((err as Error).message, 'err')
        }
        setScreen('list')
        setIndex(0)
        return
      }
      setScreen('list')
      return
    }

    /* navigation (list / models) */
    const total = listLen
    if (key.upArrow) return setIndex(Math.max(0, sel - 1))
    if (key.downArrow) return setIndex(Math.min(total - 1, sel + 1))
    if (key.pageUp) return setIndex(Math.max(0, sel - maxRows))
    if (key.pageDown) return setIndex(Math.min(total - 1, sel + maxRows))

    if (screen === 'list') {
      const row = rows[sel]
      if (key.escape) return onClose()
      if (!row) return
      if (key.return) {
        if (row.kind === 'custom') {
          setScreen('custom')
          setText('')
          setMsg(null)
          return
        }
        if (row.kind === 'preset') {
          if (row.preset.signIn === 'chatgpt') return void signIn()
          if (row.preset.keyless) return void finishAddPreset(row.preset, '')
          return beginKey(row.preset.name, row.preset)
        }
        if ((keys[row.name] ?? '') === 'none') return row.name === 'chatgpt' ? void signIn() : beginKey(row.name, null)
        return openProvider(row.name)
      }
      if (raw === 'k' && row.kind === 'provider' && !row.entry.keyless) return beginKey(row.name, null)
      if (raw === 'd' && row.kind === 'provider') {
        if (row.name === activeName) return say('VARA is using this one. Switch to another first.', 'err')
        setProv(row.name)
        return setScreen('confirm')
      }
      return
    }

    // models screen
    const id = modelRows[sel]?.[0]
    if (key.escape) {
      if (query) return setQuery('')
      return initial === 'models' ? onClose() : setScreen('list')
    }
    if (key.return) {
      if (!id) return
      return use(prov, id)
    }
    if (raw === 't' && id) return void testModels(prov, [id])
    if (raw === 'a') return void testModels(prov, modelRows.filter(([, , from]) => from === prov).slice(0, 60).map(([m]) => m))
    if (raw === 'r') return void fetchModels(prov)
    if (raw === 'n') {
      setText('')
      return setScreen('add-model')
    }
    if (raw === '/') {
      setScreen('filter')
      return
    }
    if (raw === 'k' && entry && !entry.keyless) return beginKey(prov, null)
    if (raw === 'h' && id) {
      const { support, level } = thinkingFor(cfgRef.current, id, prov)
      if (!support) return say('This model has no thinking level to set.', 'info')
      const next = nextLevel(support, level)
      commit((c) => setModelThinking(c, prov, id, next))
      return say(`Thinking ${next}, used while it works (${support.note})`, 'ok')
    }
    if (raw === 'c' && id) {
      setCtxStep({ stage: 'window' })
      setText('')
      setMsg(null)
      return setScreen('ctx')
    }
    if (raw === 'x' && id) {
      try {
        commit((c) => removeModel(c, prov, id))
        say(`Removed ${id}`, 'ok')
      } catch (err) {
        say((err as Error).message, 'err')
      }
    }
  })

  /* ---------------- rendering ---------------- */
  const masked = '•'.repeat(Math.min(text.length, 40))
  const width = Math.max(40, (stdout?.columns ?? 100) - 4)
  const banner = busy ? <Text color={theme.run}>{busy}</Text> : msg?.text ? <Text color={msg.tone === 'ok' ? theme.ok : msg.tone === 'err' ? theme.err : theme.soft} wrap="truncate-end">{msg.text}</Text> : null

  if (screen === 'key') {
    const p = pendingPreset
    const name = p?.name ?? prov
    const e = cfg.providers[name]
    const envName = p?.apiKeyEnv ?? e?.apiKeyEnv ?? ''
    const hasEnv = !!(envName && process.env[envName])
    return (
      <Screen title={`Key for ${p?.label ?? e?.label ?? name}`} right="encrypted on this computer, never shown again" foot={banner} keys={[['Enter', hasEnv && !text ? 'use the one that is set' : 'save'], ['Esc', 'cancel']]}>
        <Field value={masked} hint="paste your key" />
        <Box marginTop={1} flexDirection="column">
          {p ? <Text color={theme.soft}>Get one at {p.note}</Text> : null}
          {hasEnv ? <Text color={theme.ok}>${envName} is already set here. Press Enter to use it.</Text> : null}
        </Box>
      </Screen>
    )
  }

  if (screen === 'signin') {
    return (
      <Screen title="Use your ChatGPT plan" right="chatgpt.com/settings/usage shows what is used" foot={banner} keys={[['Enter', 'use what was pasted'], ['Esc', 'cancel']]}>
        <Text color={theme.soft}>Open this address in a browser on this computer and sign in. VARA waits.</Text>
        <Text> </Text>
        <Text wrap="wrap">{signUrl}</Text>
        <Text> </Text>
        <Text color={theme.soft}>Is the browser on another device? Paste the address it ended on:</Text>
        <Text wrap="truncate-end">{text ? `${text.slice(0, Math.max(10, width - 4))}` : '…'}</Text>
      </Screen>
    )
  }

  if (screen === 'custom') {
    const labels: Record<CustomStep, string> = {
      name: 'What should it be called?',
      type: 'Which protocol does it speak?',
      url: 'Its address',
      key: 'Its key, or nothing for a local server',
      models: 'Which models? Enter asks the provider for all of them, or type names separated by commas',
    }
    const hints: Record<CustomStep, string> = { name: 'my-llm', type: '', url: 'https://llm.example.com/v1', key: 'paste the key', models: 'all of them' }
    const idx = CUSTOM_STEPS.indexOf(custom.step)
    const said: Array<[string, string]> = [
      ...(custom.name ? [['Name', custom.name] as [string, string]] : []),
      ...(custom.step !== 'name' && custom.step !== 'type' ? [['Protocol', custom.type === 'openai' ? 'OpenAI-compatible' : 'Anthropic'] as [string, string]] : []),
      ...(custom.url ? [['Address', custom.url] as [string, string]] : []),
    ]
    return (
      <Screen title="Add your own provider" right={`${idx + 1} of ${CUSTOM_STEPS.length}`} foot={banner} keys={[['Enter', 'next'], ...(custom.step === 'type' ? [['Tab', 'the other one'] as [string, string]] : []), ['Esc', 'cancel']]}>
        {said.map(([k, v]) => <Text key={k}><Text color={theme.muted}>{k.padEnd(12)}</Text>{v}</Text>)}
        <Box marginTop={said.length ? 1 : 0} flexDirection="column">
          <Text bold>{labels[custom.step]}</Text>
          {custom.step === 'type' ? (
            (['openai', 'anthropic'] as const).map((t) => <Text key={t} {...chosen(custom.type === t)}>{`  ${t === 'openai' ? 'OpenAI-compatible' : 'Anthropic'}`.padEnd(28)}</Text>)
          ) : (
            <Field value={custom.step === 'key' ? masked : text} hint={hints[custom.step]} />
          )}
        </Box>
      </Screen>
    )
  }

  if (screen === 'ctx' || screen === 'add-model') {
    const id = modelRows[sel]?.[0] ?? ''
    const o = id ? contextOrigin(cfg, prov, id) : null
    return (
      <Screen
        title={screen === 'add-model' ? `Add a model to ${entry?.label ?? prov}` : `Room in ${id}`}
        right={screen === 'ctx' && o ? `now ${formatTokens(o.windowTokens)} tokens, ${ORIGIN_LABEL[o.origin]}` : undefined}
        foot={banner}
        keys={[['Enter', screen === 'ctx' && ctxStep.stage === 'window' ? 'next' : 'save'], ['Esc', 'cancel']]}
      >
        <Text bold>{screen === 'add-model' ? 'Its name, exactly as the provider writes it' : ctxStep.stage === 'window' ? 'How many tokens fit in a conversation?' : 'How many tokens to keep free for the answer?'}</Text>
        <Field value={text} hint={screen === 'add-model' ? 'model name' : '128k, 1m, or nothing for automatic'} />
      </Screen>
    )
  }

  if (screen === 'confirm') {
    return (
      <Screen title={`Remove ${cfg.providers[prov]?.label ?? prov}?`} keys={[['y', 'remove'], ['Esc', 'keep it']]}>
        <Text color={theme.soft}>Its models and their settings go too. The key stays in the vault, so adding it again needs no new key.</Text>
      </Screen>
    )
  }

  if (screen === 'list') {
    const start = windowStart(sel, maxRows, rows.length)
    const name = Math.min(30, Math.floor(width * 0.28))
    const host = Math.min(34, Math.floor(width * 0.3))
    const hostOf = (url: string | undefined): string => (url ?? '').replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    const row = rows[sel]
    const at = row?.kind === 'provider' ? row : null
    const stateOf = (r: { name: string; entry: ProviderEntry }): { text: string; color?: string } => {
      const models = Object.values(r.entry.models)
      if (keys[r.name] === 'none') return { text: 'no key yet', color: theme.warn }
      if (r.name === activeName) return { text: 'in use', color: theme.ok }
      if (models.some((m) => m.status === 'ok')) return { text: 'works', color: theme.ok }
      return models.some((m) => m.status === 'fail') ? { text: 'last test failed', color: theme.err } : { text: 'not tested', color: theme.muted }
    }
    const about = !row ? '' : row.kind === 'custom' ? 'Any address that speaks the OpenAI or the Anthropic protocol.' : row.kind === 'preset' ? row.preset.note : at!.name === activeName ? `VARA thinks with ${cfg.provider.model}.` : keys[at!.name] === 'none' ? 'Press Enter to add its key.' : `${Object.keys(at!.entry.models).length} models. Press Enter to choose one.`
    return (
      <Screen
        title="Models"
        right="keys are encrypted on this computer"
        foot={banner ?? <Text color={theme.soft} wrap="truncate-end">{about}</Text>}
        keys={[['↑↓', 'move'], ['Enter', at ? 'its models' : 'add'], ...(at && !at.entry.keyless ? [['k', 'replace key'] as [string, string]] : []), ...(at ? [['d', 'remove'] as [string, string]] : []), ['Esc', 'back']]}
      >
        <Text color={theme.muted}>{'  '}{'Provider'.padEnd(name)}{'Address'.padEnd(host)}{'Models'.padEnd(8)}{'State'.padStart(Math.max(6, width - name - host - 12))}</Text>
        {rows.slice(start, start + maxRows).map((r, i) => {
          const on = start + i === sel
          if (r.kind !== 'provider') {
            const label = r.kind === 'custom' ? 'Your own' : r.preset.label
            return <Text key={r.kind === 'custom' ? 'custom' : r.preset.name} wrap="truncate-end" {...chosen(on)}>{'  '}<Text color={theme.soft}>{`+ ${truncate(label, name - 4)}`.padEnd(name)}</Text><Text color={theme.muted}>{truncate(r.kind === 'custom' ? 'any address' : r.preset.note, width - name - 4).padEnd(Math.max(1, width - name - 2))}</Text></Text>
          }
          const st = stateOf(r)
          return (
            <Text key={r.name} wrap="truncate-end" {...chosen(on)}>
              {'  '}{truncate(r.entry.label ?? r.name, name - 2).padEnd(name)}
              <Text color={theme.soft}>{truncate(hostOf(r.entry.baseUrl), host - 2).padEnd(host)}</Text>
              {String(Object.keys(r.entry.models).length).padEnd(8)}
              <Text color={st.color}>{st.text.padStart(Math.max(6, width - name - host - 12))}</Text>{'  '}
            </Text>
          )
        })}
      </Screen>
    )
  }

  // models screen
  const start = windowStart(sel, maxRows, modelRows.length)
  const [, selModel] = modelRows[sel] ?? []
  const mixed = new Set(allModels.map(([, , from]) => from)).size > 1
  const from = mixed ? 14 : 0
  const name = Math.min(46, Math.floor(width * 0.45) - from)
  const detail = selModel && selModel.status !== 'unknown' && selModel.statusDetail ? selModel.statusDetail : ''
  return (
    <Screen
      title={mixed ? 'Models, all providers' : `Models of ${entry?.label ?? prov}`}
      right={query || screen === 'filter' ? `find: ${query}${screen === 'filter' ? '▏' : ''}` : `${allModels.length} model${allModels.length === 1 ? '' : 's'}`}
      foot={banner ?? <Text color={selModel?.status === 'fail' ? theme.err : theme.soft} wrap="truncate-end">{detail || 'c sets how much fits in a conversation, h how hard it thinks, n adds a model by name.'}</Text>}
      keys={[['Enter', 'use'], ['t', 'test'], ['a', 'all'], ['r', 'refresh'], ['c', 'room'], ['h', 'thinking'], ['n', 'add'], ['x', 'remove'], ['/', 'find'], ['Esc', 'back']]}
    >
      {modelRows.length === 0 ? <Text color={theme.soft}>{allModels.length ? 'No model has that name.' : 'No models yet. Press r to ask the provider for them, or n to add one by name.'}</Text> : (
        <Text color={theme.muted}>{'  '}{'Model'.padEnd(name)}{mixed ? 'From'.padEnd(from) : ''}{'Room'.padEnd(22)}State</Text>
      )}
      {modelRows.slice(start, start + maxRows).map(([id, m, at], i) => {
        const o = contextOrigin(cfg, at, id)
        const inUse = at === activeName && id === cfg.provider.model
        return (
          <Text key={`${at} ${id}`} wrap="truncate-end" {...chosen(start + i === sel)}>
            {'  '}<Text bold={inUse}>{truncate(id, name - 2).padEnd(name)}</Text>
            {mixed ? <Text color={theme.soft}>{truncate(cfg.providers[at]?.label ?? at, from - 2).padEnd(from)}</Text> : null}
            <Text color={o.origin === 'assumed' ? theme.warn : theme.soft}>{`${formatTokens(o.windowTokens)}, ${ORIGIN_LABEL[o.origin]}`.padEnd(22)}</Text>
            <Text color={m.status === 'ok' || (inUse && m.status !== 'fail') ? theme.ok : m.status === 'fail' ? theme.err : theme.muted}>{`${inUse ? 'in use' : ''}${m.status === 'fail' ? `${inUse ? ', ' : ''}down` : inUse ? '' : m.status === 'ok' ? 'works' : 'not tested'}`.padEnd(14)}</Text>
            <Text color={theme.muted}>{thinkWords(cfg, at, id).padEnd(Math.max(1, width - name - from - 38))}</Text>
          </Text>
        )
      })}
      {modelRows.length > maxRows ? <Text color={theme.muted}>  {sel + 1} of {modelRows.length}</Text> : null}
    </Screen>
  )
}
