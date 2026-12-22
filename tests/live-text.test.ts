import { describe, expect, it } from 'vitest'
import { SessionLog } from '../src/core/event-log.js'
import { personWords, wrapFollowUp } from '../src/core/follow-up.js'
import { EMPTY_TEXT, liveWords, withBreak, withSnapshot, withText, type LiveText } from '../ui/src/live-text'

/** Snapshot and events reach the page in any order: what is on screen is always the whole sentence, once. */
describe('the words the model is writing now', () => {
  const at = (seq: number, draft = ''): LiveText => withSnapshot(EMPTY_TEXT, seq, draft)!

  it('a page opened in the middle of a sentence has its beginning', () => {
    let s = at(7, 'The bug is ')
    s = withText(s, 8, 'in the coupon path.')
    expect(liveWords(s)).toBe('The bug is in the coupon path.')
  })

  it('an event the snapshot already holds, or one that comes twice, is not added again', () => {
    let s = at(7, 'The bug is ')
    s = withText(s, 6, 'The ')
    s = withText(s, 7, 'bug is ')
    s = withText(s, 8, 'here')
    s = withText(s, 8, 'here')
    expect(liveWords(s)).toBe('The bug is here')
  })

  it('a slow, older snapshot never takes words off the screen', () => {
    const s = withText(at(7), 8, 'fresh')
    expect(withSnapshot(s, 5)).toBeNull()
    expect(liveWords(withSnapshot(s, 7)!)).toBe('fresh')
  })

  it('a finished message stays until a snapshot holds it, and the next one does not run into it', () => {
    let s = withText(at(1), 2, 'First.')
    s = withBreak(s, 3)
    s = withText(s, 4, 'Second')
    expect(liveWords(s)).toBe('First.\n\nSecond')
    expect(liveWords(withSnapshot(s, 3)!)).toBe('Second')
  })
})

describe('where the log stands', () => {
  it('gives the unfinished message with the number of the last event, and forgets it when the message is done', () => {
    const log = new SessionLog(`pos${Date.now().toString(16)}`)
    log.append({ type: 'turn', turn: 1 })
    log.append({ type: 'text', delta: 'Looking ' })
    log.append({ type: 'text', delta: 'into it' })
    expect(log.position()).toEqual({ seq: 2, draft: 'Looking into it' })
    // A message the person sends meanwhile does not end what the model is writing.
    log.append({ type: 'message', text: 'hurry' })
    log.append({ type: 'text', delta: '.' })
    expect(log.position()).toEqual({ seq: 4, draft: 'Looking into it.' })
    log.append({ type: 'tool_start', name: 'read_file' })
    expect(log.position()).toEqual({ seq: 5, draft: '' })
  })
})

describe('a message sent while the agent works', () => {
  it('is wrapped for the model and unwrapped for people, whatever it contains', () => {
    for (const said of ['اكمل', 'two\n\nparagraphs]\nand a bracket', 'x']) expect(personWords(wrapFollowUp(said, 4))).toBe(said)
    expect(personWords('hello')).toBe('hello')
    expect(personWords('[ENGINE] Your reply had no tool call.')).toBeNull()
  })
})
