import type { UsageLimit } from './usageLimit'

/**
 * Models at this burn rate or above certainly count against the separate large-model quota.
 * Some below it do too (the server does not publish which models are "large": on the account this was
 * written against, a 0.7 model was refused with "Large-model token quota exceeded"), so this only says
 * where to start looking; what actually ran out is learned from the refusals (see replacementFor).
 */
export const LARGE_MODEL_MIN_BURN_RATE = 1

/** The models there are to choose from, and what each costs (0 is free). A model without a rate is never chosen: it may be the very one that is spent. */
export interface ModelCosts {
  names: readonly string[]
  burnRates: Readonly<Record<string, number>>
}

/** After this many paid models have run out in one request, only free ones are tried: they count against no quota, so that one works. */
const MAX_PAID_FAILURES = 3

/** "claude-sonnet-5-5" and "claude-opus-5-5" are the same family: the same tool habits, the least surprise mid-task. */
const family = (name: string) => /^[a-z]+/.exec(name.toLowerCase())?.[0] ?? name

/** The smallest tiers: fine to answer with when nothing else is left, never the first choice. */
const SMALLEST = /nano|lite/i

/**
 * The model to carry on with when `failed` has run into `limit`, or null when nothing can help.
 *
 * - The large-model quota is spent: a model outside the large tier, the most capable first (a higher burn
 *   rate stands for a bigger model), preferring the failed model's own family, since it is the least
 *   surprise mid-task. A family that has run out twice is out: the next one is another family.
 * - The standard quota is spent (large models are carved out of it): only free models can still answer.
 * - Once several paid models have run out, only free ones, which cannot.
 * - A request limit counts every model, so no other model helps.
 *
 * `tried` are the models this request has already run out on; `spent` those known (from earlier requests) to
 * have run out and not yet to be back. Neither is chosen, so a run of switches always ends.
 */
export function replacementFor(failed: string, limit: UsageLimit, tried: readonly string[], costs: ModelCosts, spent: readonly string[] = []): string | null {
  if (limit === 'requests') return null
  const rate = (name: string) => costs.burnRates[name]
  const out = new Set([failed, ...tried, ...spent])
  const outFamilies = new Set([...out].map(family).filter((name) => [...out].filter((other) => family(other) === name).length >= 2))
  const paidFailures = [...out].filter((name) => rate(name) > 0).length
  const freeOnly = limit === 'tokens' || paidFailures >= MAX_PAID_FAILURES
  const usable = costs.names.filter((name) => !out.has(name) && rate(name) !== undefined)
  const fits = (name: string) => (freeOnly ? rate(name) === 0 : rate(name) < LARGE_MODEL_MIN_BURN_RATE)
  /** A paid model whose family has run out twice is out too; a free one never is, whatever its family did. */
  const familyOut = (name: string) => rate(name) > 0 && outFamilies.has(family(name))
  const own = (name: string) => Number(family(name) === family(failed) && !familyOut(name))
  const ranked = usable
    .filter(fits)
    .sort(
      (a, b) =>
        Number(rate(a) === 0) - Number(rate(b) === 0) || // paid ones first: they are the more capable, until it is time for the free ones
        Number(familyOut(a)) - Number(familyOut(b)) ||
        Number(SMALLEST.test(a)) - Number(SMALLEST.test(b)) ||
        rate(b) - rate(a) ||
        own(b) - own(a) ||
        a.localeCompare(b),
    )
  return ranked[0] ?? null
}
