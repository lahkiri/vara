import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { sessionDir } from '../config/paths.js'
import { z } from 'zod'
import { wholeObjective } from './proof.js'
import type { Mode, Session, SessionKind } from './types.js'
import { budgetFor, type VaraConfig } from '../config/config.js'
import { detectVerifyCommand, readProjectInstructions } from './project.js'
import { makeOwnFolder } from './own-folders.js'
import { chatFolder, tooWide } from '../security/wide-folders.js'

export const CreateSessionInput = z.object({
  kind: z.enum(['task', 'goal']).default('task'),
  mode: z.enum(['plan', 'build']).default('build'),
  objective: z.string().trim().min(1, 'Write a message first.'),
  /** Route each message by intent (chat / question / task / goal) instead of pinning `kind`. */
  auto: z.boolean().default(false),
  acceptance: z.array(z.string()).default([]),
  cwd: z.string().min(1),
  verifyCommand: z.string().optional(),
  allowPublish: z.boolean().optional(),
  model: z.string().optional(),
})

export type CreateSessionInput = z.infer<typeof CreateSessionInput>

/**
 * A new session's identity: a full UUID (`uid`, unique across devices — what sync and import will key on)
 * and the short id shown everywhere and used as the folder name. The short id is re-drawn while a folder with
 * that name exists, so a new session can never write over another one.
 */
export function newSessionIdentity(exists: (id: string) => boolean = (id) => existsSync(sessionDir(id))): { id: string; uid: string } {
  for (let i = 0; i < 64; i++) {
    const uid = randomUUID()
    const id = uid.slice(0, 8)
    if (!exists(id)) return { id, uid }
  }
  throw new Error('could not find a free session id')
}

export function createSession(input: CreateSessionInput, config: VaraConfig, opts: { ownFolder?: boolean } = {}): Session {
  const now = new Date().toISOString()
  // A session must NEVER start with an empty requirement list: an empty list
  // would let `complete` pass with zero coverage (0/0 "verified"). If the user
  // gave no acceptance conditions, the objective itself becomes requirement #1.
  const identity = newSessionIdentity()
  // Never a home, root or system folder: the whole machine would be in reach. Such a chat gets a folder of its own.
  const wide = tooWide(input.cwd)
  const own = !wide && !!opts.ownFolder
  const cwd = wide ? chatFolder(identity.id) : own ? makeOwnFolder(input.cwd, input.objective, identity.id) : input.cwd
  const instructions = readProjectInstructions(cwd)
  const requirements = input.acceptance.length
    ? [...input.acceptance]
    : [wholeObjective(input.objective)]
  return {
    ...identity,
    createdAt: now,
    updatedAt: now,
    state: 'idle',
    config: {
      kind: input.kind as SessionKind,
      mode: input.mode as Mode,
      objective: input.objective,
      acceptance: input.acceptance,
      budget: budgetFor(input.kind, config),
      // An explicit command wins, then the configured default, then what the project itself says (npm test, cargo test…).
      verifyCommand: input.verifyCommand || config.defaultVerifyCommand || detectVerifyCommand(cwd) || undefined,
      ...(instructions ? { instructions } : {}),
      cwd,
      ...(wide || own ? { startedIn: input.cwd } : {}),
      ...(own ? { ownFolder: true as const } : {}),
      model: input.model || config.provider.model,
      allowPublish: input.allowPublish ?? config.allowPublish,
      ...(input.auto ? { auto: true } : {}),
    },
    transcript: [],
    followUps: [],
    evidence: [],
    activeRequirements: requirements,
    usage: {
      turns: 0,
      modelCalls: 0,
      toolCalls: 0,
      startedAt: now,
      elapsedMs: 0,
      inputTokens: null,
      outputTokens: null,
      cachedInputTokens: null,
      cacheWriteTokens: null,
      costUsd: null,
      costPartial: false,
      unpricedCalls: 0,
    },
    modelCalls: [],
    lastProgressTurn: 0,
  }
}
