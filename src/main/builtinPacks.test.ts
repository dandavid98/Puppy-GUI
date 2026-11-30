import { describe, expect, it } from 'vitest'
import { fromAgent, packProblems, toAgent } from '@shared/packs'
import { BUILTIN_PACKS } from './builtinPacks'

describe('built-in packs', () => {
  it.each(BUILTIN_PACKS.map((pack) => [pack.id, pack] as const))('%s is a valid pack that survives being published', (_id, pack) => {
    expect(packProblems(pack)).toEqual([])
    expect(fromAgent(toAgent(pack))).toEqual(pack)
  })

  it('have distinct ids', () => {
    expect(new Set(BUILTIN_PACKS.map((pack) => pack.id)).size).toBe(BUILTIN_PACKS.length)
  })
})
