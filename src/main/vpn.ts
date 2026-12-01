import { EventEmitter } from 'node:events'
import type { VpnStatus } from '@shared/api'
import { canConnect } from './localServer'

/**
 * Code Puppy's own backend. It only answers on the Walmart VPN or Eagle WiFi, so
 * "can I reach it?" is the same question as "am I on the network Code Puppy needs?".
 * `PUPPY_DESKTOP_VPN_HOST` points the probe elsewhere (for tests, or another environment).
 */
export const VPN_PROBE_HOST = process.env.PUPPY_DESKTOP_VPN_HOST ?? 'puppy-backend.walmart.com'

const PROBE_TIMEOUT_MS = 3_000
const RECHECK_MS = 5_000 // while offline: the warning should go away the moment the VPN connects
const WATCH_MS = 30_000 // while connected: often enough that a dropped VPN is known before long, rarely enough to cost nothing

const reachBackend = () => canConnect(VPN_PROBE_HOST, 443, PROBE_TIMEOUT_MS)

/**
 * Knows whether the user is on the VPN. Without it, a message sent off the VPN
 * just sits on "Sniffing around..." forever, with nothing to say why.
 *
 * Checks are single-flight. Once it knows either way it keeps asking by itself: quickly while offline,
 * so the warning goes away the moment the VPN connects; slowly while connected, so a VPN that drops
 * in the middle of a session (nothing wakes the app to say so) is noticed too.
 */
export class VpnWatch extends EventEmitter<{ changed: [VpnStatus] }> {
  private current: VpnStatus = 'unknown'
  private inflight: Promise<VpnStatus> | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private every = 0

  constructor(
    private readonly probe: () => Promise<boolean> = reachBackend,
    private readonly recheckMs = RECHECK_MS,
    private readonly watchMs = WATCH_MS,
  ) {
    super()
  }

  get status(): VpnStatus {
    return this.current
  }

  check(): Promise<VpnStatus> {
    this.inflight ??= this.probe()
      .catch(() => false)
      .then((up) => this.settle(up ? 'connected' : 'disconnected'))
      .finally(() => (this.inflight = null))
    return this.inflight
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.every = 0
  }

  private settle(status: VpnStatus): VpnStatus {
    this.keepAsking(status === 'disconnected' ? this.recheckMs : this.watchMs)
    if (status !== this.current) {
      this.current = status
      this.emit('changed', status)
    }
    return status
  }

  private keepAsking(every: number): void {
    if (this.timer && this.every === every) return
    this.stop()
    this.every = every
    this.timer = setInterval(() => void this.check(), every)
    this.timer.unref?.() // never the reason a process stays alive
  }
}
