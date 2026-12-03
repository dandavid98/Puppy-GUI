import { describe, expect, it } from 'vitest'
import { parseChart } from './chartSpec'
import { chatRulesMd, fitRules, PRESENTATION_COMPACT, PRESENTATION_RULES } from './presentation'

/** Every chart block in the rules, as written. */
const examples = (text: string) => [...text.matchAll(/```chart\n([\s\S]*?)```/g)].map((match) => match[1])

describe('the rules for showing data', () => {
  it('give an example of a chart block, and the chat can draw it', () => {
    const found = examples(PRESENTATION_RULES)
    expect(found.length).toBeGreaterThan(0)
    for (const example of found) {
      const parsed = parseChart(example)
      expect(parsed.ok, parsed.ok ? '' : parsed.reason).toBe(true)
    }
  })

  it('name every kind of chart the chat draws, and the limits it keeps to', () => {
    for (const kind of ['"line"', '"bar"', '"hbar"', '"pie"']) expect(PRESENTATION_RULES).toContain(kind)
    expect(PRESENTATION_RULES).toContain('60')
    expect(PRESENTATION_RULES).toContain('plain numbers')
  })

  it('ask for the answer first and little else, but keep what is there to be checked', () => {
    expect(PRESENTATION_RULES).toMatch(/answer first/i)
    expect(PRESENTATION_RULES).toMatch(/at most three/i)
    expect(PRESENTATION_RULES).toMatch(/SQL you ran/)
  })

  it('keep the chart in the chat rather than in a page of its own', () => {
    expect(PRESENTATION_RULES).toMatch(/Do not write an HTML page/)
  })

  it('stay short: they are read at the start of every chat', () => {
    expect(PRESENTATION_RULES.length).toBeLessThan(3500)
  })

  it('have a short form that says the same things, for a pack with little room left', () => {
    expect(PRESENTATION_COMPACT.length).toBeLessThan(1300)
    expect(PRESENTATION_COMPACT.length).toBeLessThan(PRESENTATION_RULES.length / 1.5)
    const found = examples(PRESENTATION_COMPACT)
    expect(found.length).toBeGreaterThan(0)
    for (const example of found) expect(parseChart(example).ok).toBe(true)
    for (const kind of ['bar', 'hbar', 'line', 'pie', '60', 'answer first']) expect(PRESENTATION_COMPACT.toLowerCase()).toContain(kind)
    expect(PRESENTATION_COMPACT).toMatch(/Do not write an HTML page/)
  })

  it('give the most that fits in the room there is, and nothing when there is none', () => {
    expect(fitRules(100_000)).toBe(PRESENTATION_RULES)
    expect(fitRules(PRESENTATION_RULES.length)).toBe(PRESENTATION_RULES)
    expect(fitRules(PRESENTATION_RULES.length - 1)).toBe(PRESENTATION_COMPACT)
    expect(fitRules(PRESENTATION_COMPACT.length)).toBe(PRESENTATION_COMPACT)
    expect(fitRules(PRESENTATION_COMPACT.length - 1)).toBe('')
    expect(fitRules(0)).toBe('')
    expect(fitRules(-50)).toBe('')
  })

  it('are all a plain chat is told', () => {
    expect(chatRulesMd()).toContain(PRESENTATION_RULES)
    expect(chatRulesMd().startsWith('# ')).toBe(true)
  })
})
