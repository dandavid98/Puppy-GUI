import { describe, expect, it } from 'vitest'
import { replacementFor, type ModelCosts } from './fallbackChoice'

// The shape of a real menu: the top tier (1), paid models below it, and free ones.
const OPUS = 'claude-opus-5-5'
const SONNET = 'claude-sonnet-5-5'
const SONNET_OLD = 'claude-5-sonnet'
const costs: ModelCosts = {
  names: [OPUS, SONNET, SONNET_OLD, 'gpt-5.5', 'gpt-5.6-terra', 'gpt-5.4', 'gemini-3.5-flash', 'claude-haiku-5-5', 'gpt-5.4-mini', 'gpt-5.4-nano', 'gemini-3.1-flash-lite', 'mystery'],
  burnRates: { [OPUS]: 1, [SONNET]: 0.7, [SONNET_OLD]: 0.7, 'gpt-5.5': 1, 'gpt-5.6-terra': 0.7, 'gpt-5.4': 0.65, 'gemini-3.5-flash': 0.5, 'claude-haiku-5-5': 0, 'gpt-5.4-mini': 0, 'gpt-5.4-nano': 0, 'gemini-3.1-flash-lite': 0 },
}

describe('replacementFor', () => {
  it('starts with the most capable model below the large tier, in the failed model\'s own family', () => {
    expect(replacementFor(OPUS, 'large_model_tokens', [], costs)).toBe(SONNET_OLD) // the least surprise mid-task: the same family, as capable as any
    expect(replacementFor('gpt-5.5', 'large_model_tokens', [], costs)).toBe('gpt-5.6-terra')
  })

  it('moves to another family once one has run out twice, since the server does not say which models are large', () => {
    // On the account this was written for, Sonnet was refused with the large-model message too.
    expect(replacementFor(SONNET_OLD, 'large_model_tokens', [OPUS], costs)).toBe('gpt-5.6-terra')
  })

  it('goes to a free model after a few paid ones have run out: they count against no quota, so that one works', () => {
    expect(replacementFor('gpt-5.4', 'large_model_tokens', [OPUS, SONNET_OLD, 'gpt-5.6-terra'], costs)).toBe('gpt-5.4-mini') // free ones are never out, whatever their family did; the failed model's own family first
    // ... the smallest tiers last
    expect(replacementFor('x', 'large_model_tokens', [OPUS, SONNET, SONNET_OLD, 'claude-haiku-5-5', 'gpt-5.4-mini'], costs)).toBe('gemini-3.1-flash-lite')
    expect(replacementFor('x', 'large_model_tokens', [OPUS, SONNET, SONNET_OLD, 'claude-haiku-5-5', 'gpt-5.4-mini', 'gemini-3.1-flash-lite', 'gpt-5.4-nano'], costs)).toBeNull()
  })

  it('uses only free models once the standard quota is spent, since large ones are carved out of it', () => {
    expect(replacementFor(SONNET, 'tokens', [], costs)).toBe('claude-haiku-5-5')
  })

  it('skips the models already known to be out, from earlier requests, and counts them toward going free', () => {
    expect(replacementFor(OPUS, 'large_model_tokens', [], costs, [SONNET_OLD])).toBe('gpt-5.6-terra')
    expect(replacementFor(OPUS, 'large_model_tokens', [], costs, [SONNET_OLD, SONNET])).toBe('claude-haiku-5-5') // three paid ones are out: only a free one is certain
  })

  it('does not switch on a request limit, which every model shares', () => {
    expect(replacementFor(OPUS, 'requests', [], costs)).toBeNull()
  })

  it('never picks a model whose cost it does not know', () => {
    expect(replacementFor(OPUS, 'large_model_tokens', [], { names: ['mystery'], burnRates: {} })).toBeNull()
    expect(replacementFor(OPUS, 'large_model_tokens', [], { names: costs.names, burnRates: {} })).toBeNull()
  })
})
