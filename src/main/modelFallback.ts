import type { SessionNotification } from '@agentclientprotocol/sdk'
import type { ModelFallbackSettings } from '@shared/api'
import { replacementFor, type ModelCosts } from '@shared/fallbackChoice'
import { fallbackPair } from '@shared/modelFallback'
import { retryAfterMinutes, switchingHelps, usageLimitIn, type UsageLimit } from '@shared/usageLimit'

/**
 * Added to the retried request when the first attempt had already used tools: its edits are on disk
 * but the model never saw them (a failed turn is not kept in its history).
 */
export const RETRY_NOTE =
  'Note from Puppy: the previous model ran out of usage partway through this request, so you are carrying on in its place. ' +
  'Some of the work may already be done. Check the current state of the files before repeating anything.'

export interface FallbackPlan {
  from: string
  to: string
}

interface Held {
  notification: SessionNotification
  limit: UsageLimit
}

/** A model that ran out is not tried again for as long as the notice said (or this long, when it did not say), and never for longer than this. */
const DEFAULT_SPENT_MINUTES = 15
const MAX_SPENT_MINUTES = 6 * 60

/**
 * What to do when a turn stops because the model's quota is spent.
 *
 * Every update on its way to the window passes through `route`. All but one kind go straight on:
 * the "agent run failed ... quota exceeded" notice, when another model could carry on, is held, so the
 * window does not show an error for a turn that is about to continue. The workspace then either takes
 * a plan (and switches model) or gives the notice back, so the user always hears about a failure that
 * was not handled.
 *
 * Which model: the user's own pair first when they chose one (from the main model to the secondary); then,
 * for what the pair cannot cover (the secondary is out too, or the chat is on some other model) and unless they
 * turned "keep going" off, the best model that still has quota (see replacementFor), for whatever model the chat is on.
 * With "keep going" off the pair is all there is.
 *
 * Which models are out is learned from the notices (the server does not say in advance), and remembered
 * until they should be back, so the next message in a chat, and the next chat, do not run into the same
 * wall: `preempt` moves such a chat on before anything is sent.
 */
export class ModelFallback {
  private readonly held = new Map<string, Held>()
  /** Models that ran out, with the limit they hit and when to try them again. */
  private readonly spent = new Map<string, { limit: UsageLimit; until: number }>()

  constructor(
    private readonly settings: () => ModelFallbackSettings,
    /** The model a chat runs on. */
    private readonly modelOf: (sessionId: string) => string | null,
    private readonly forward: (notification: SessionNotification) => void,
    /** What the models cost, to choose a replacement from. */
    private readonly costs: () => ModelCosts = () => ({ names: [], burnRates: {} }),
    private readonly now: () => number = Date.now,
  ) {}

  route(notification: SessionNotification): void {
    const limit = this.limitOf(notification)
    if (limit) this.learn(notification, limit)
    if (limit && this.planFor(notification.sessionId, limit, [])) this.held.set(notification.sessionId, { notification, limit })
    else this.forward(notification)
  }

  /**
   * Takes over a held notice: the plan to carry out, and a way to give the notice back if it cannot be.
   * `tried` are the models this request has already run out on. Null when nothing is held, or no other
   * model can help (the notice is then given back here, so it is never lost).
   */
  take(sessionId: string, tried: readonly string[] = []): { plan: FallbackPlan; giveBack: () => void } | null {
    const held = this.held.get(sessionId)
    if (!held) return null
    this.held.delete(sessionId)
    const giveBack = () => this.forward(held.notification)
    const plan = this.planFor(sessionId, held.limit, tried)
    if (!plan) {
      giveBack()
      return null
    }
    return { plan, giveBack }
  }

  /** Where to move a chat before sending, because the model it is on is known to be out. Null when it is not, or it is not for Puppy to choose. */
  preempt(sessionId: string): FallbackPlan | null {
    const from = this.modelOf(sessionId)
    const known = from ? this.spentNow().get(from) : undefined
    return from && known ? this.planFor(sessionId, known.limit, []) : null
  }

  forget(sessionId: string): void {
    this.held.delete(sessionId)
  }

  /** Remember that the model the chat was on has run out: until the notice's time, or a while. */
  private learn({ sessionId, update }: SessionNotification, limit: UsageLimit): void {
    const model = this.modelOf(sessionId)
    if (!model || update.sessionUpdate !== 'agent_message_chunk' || update.content.type !== 'text') return
    const minutes = Math.min(retryAfterMinutes(update.content.text) ?? DEFAULT_SPENT_MINUTES, MAX_SPENT_MINUTES)
    this.spent.set(model, { limit, until: this.now() + minutes * 60_000 })
  }

  /** Those still out; the ones due back are forgotten, so they get tried again. */
  private spentNow(): Map<string, { limit: UsageLimit; until: number }> {
    for (const [model, { until }] of this.spent) if (until <= this.now()) this.spent.delete(model)
    return this.spent
  }

  private limitOf({ update }: SessionNotification): UsageLimit | null {
    if (update.sessionUpdate !== 'agent_message_chunk' || update.content.type !== 'text') return null
    const limit = usageLimitIn(update.content.text)
    return limit && switchingHelps(limit) ? limit : null
  }

  private planFor(sessionId: string, limit: UsageLimit, tried: readonly string[]): FallbackPlan | null {
    const from = this.modelOf(sessionId)
    if (!from) return null
    const settings = this.settings()
    const spent = this.spentNow()
    // The user's own pair is the first choice: from the main model to the secondary, unless that is known to be out too.
    const own = fallbackPair(settings)
    if (own && from === own.main && !tried.includes(own.secondary) && !(settings.automatic && spent.has(own.secondary))) return { from, to: own.secondary }
    // What the pair cannot cover (the secondary is out as well, or the chat is on some other model): carry on automatically, unless turned off.
    if (!settings.automatic) return null
    const to = replacementFor(from, limit, tried, this.costs(), [...spent.keys()])
    return to ? { from, to } : null
  }
}
