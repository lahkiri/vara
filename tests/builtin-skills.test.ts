import { describe, expect, it } from 'vitest'
import { BUILTIN_SKILLS, describedIn } from '../src/core/builtin-skills.js'
import { skillIndex, validSkillName } from '../src/core/skills.js'
import { offerTools, toolsFor } from '../src/tools/registry.js'

/** Names and descriptions go with every request; the steps only when a skill is loaded. */
describe('the skills that ship with VARA', () => {
  it('have a valid name and a description of at most 60 characters that says when', () => {
    expect(new Set(BUILTIN_SKILLS.map((s) => s.name)).size).toBe(BUILTIN_SKILLS.length)
    for (const s of BUILTIN_SKILLS) {
      expect(validSkillName(s.name), s.name).toBe(true)
      expect(s.description.length, s.name).toBeLessThanOrEqual(60)
    }
  })

  it('cost less than 400 tokens a request, all together', () => {
    expect(skillIndex(BUILTIN_SKILLS).length / 4).toBeLessThan(400)
  })

  it('are deep enough to be worth loading, and fit in one answer', () => {
    for (const s of BUILTIN_SKILLS) {
      expect(s.body.length, s.name).toBeGreaterThan(800)
      expect(s.body.length, s.name).toBeLessThan(6_000)
      expect(s.body, s.name).toMatch(/^# /)
    }
  })

  it('name only tools that exist', () => {
    const { shelf } = offerTools('build', 'task', { hasSkills: true, canManage: true })
    const known = new Set([...toolsFor('task', 'build', { hasSkills: true, canManage: true }), ...shelf].map((t) => t.name).concat('find_tool', 'use_tool', 'preview', 'web_fetch', 'web_search'))
    for (const s of BUILTIN_SKILLS) for (const [, name] of s.body.matchAll(/`([a-z]+_[a-z_]+)`/g)) expect(known.has(name!), `${s.name}: ${name}`).toBe(true)
  })

  it('are described in Arabic on an Arabic screen, all of them; a skill of your own keeps its words', () => {
    const mine = { name: 'debug', description: 'my way', source: 'user' }
    const shown = describedIn('ar', [...BUILTIN_SKILLS, mine])
    for (const s of shown.slice(0, -1)) expect(s.description, s.name).toMatch(/^[\u0600-\u06FF]/)
    expect(shown.at(-1)).toEqual(mine)
    expect(describedIn('en', BUILTIN_SKILLS)).toBe(BUILTIN_SKILLS)
    expect(skillIndex(BUILTIN_SKILLS)).not.toMatch(/[\u0600-\u06FF]/)
  })
})
