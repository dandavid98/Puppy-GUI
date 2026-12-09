import { describe, expect, it, vi } from 'vitest'
import { bounceDock } from './dockBounce'

const setup = ({ focused = false, hasDock = true } = {}) => {
  const bounce = vi.fn()
  return { bounce, done: bounceDock(hasDock ? { bounce } : undefined, () => focused) }
}

describe('bounceDock: the little bounce when Code Puppy is done and you are somewhere else', () => {
  it('bounces once, the gentle way (a second of it, not until you come back), when a reply is finished and Puppy is behind other windows', () => {
    const { bounce, done } = setup()
    done({ stopReason: 'end_turn' })
    expect(bounce).toHaveBeenCalledOnce()
    expect(bounce).toHaveBeenCalledWith('informational')
  })

  it('does not bounce when you are looking at Puppy: you can see it finish', () => {
    const { bounce, done } = setup({ focused: true })
    done({ stopReason: 'end_turn' })
    expect(bounce).not.toHaveBeenCalled()
  })

  it('does not bounce for a turn you stopped yourself', () => {
    const { bounce, done } = setup()
    done({ stopReason: 'cancelled' })
    expect(bounce).not.toHaveBeenCalled()
  })

  it('bounces when the turn broke down too: it is over, and you will want to see why', () => {
    const { bounce, done } = setup()
    done({}) // no stop reason: the request failed
    expect(bounce).toHaveBeenCalledOnce()
  })

  it('bounces for any other way a turn can end', () => {
    for (const stopReason of ['max_tokens', 'max_turn_requests', 'refusal'] as const) {
      const { bounce, done } = setup()
      done({ stopReason })
      expect(bounce, stopReason).toHaveBeenCalledOnce()
    }
  })

  it('does nothing where there is no dock (it is a macOS thing)', () => {
    const { done } = setup({ hasDock: false })
    expect(() => done({ stopReason: 'end_turn' })).not.toThrow()
  })
})
