import { describe, expect, it } from 'vitest'
import { canvasPrompt, parseCanvasPrompt, TWEAKS, tweakPrompt } from './rewrite'

const draft = 'Hi Sam,\n\nThanks for the update.\n\nBest,\nDaniel'

describe('canvas prompts', () => {
  it('carry the whole draft and read back as sent', () => {
    const sent = canvasPrompt({ instruction: 'Make it shorter.', draft })
    expect(sent).toContain(draft)
    expect(sent).toMatch(/Reply with only the full updated draft/)
    expect(parseCanvasPrompt(sent)).toEqual({ instruction: 'Make it shorter.', draft })
  })

  it('carry a selected part, to change only that', () => {
    const sent = canvasPrompt({ instruction: 'Sound more excited', draft, selection: 'Thanks for the update.' })
    expect(sent).toMatch(/Only change this part/)
    expect(parseCanvasPrompt(sent)).toEqual({ instruction: 'Sound more excited', draft, selection: 'Thanks for the update.' })
  })

  it('read back after a replay, which trims the message', () => {
    expect(parseCanvasPrompt(`  ${canvasPrompt({ instruction: 'Polish it.', draft })}\n`)).toEqual({ instruction: 'Polish it.', draft })
  })

  it('are not found in ordinary messages, even ones that mention drafts', () => {
    expect(parseCanvasPrompt('Draft an email to Sam')).toBeNull()
    expect(parseCanvasPrompt('What does <draft> mean in HTML?')).toBeNull()
  })
})

describe('tweaks', () => {
  it('ask for just the new version', () => {
    expect(TWEAKS.map((tweak) => tweak.label)).toEqual(['Shorter', 'Longer', 'More formal', 'Friendlier', 'Polish'])
    expect(tweakPrompt(TWEAKS[0])).toBe('Make it shorter, keeping what matters. Reply with only the new version.')
  })
})
