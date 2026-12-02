/**
 * What Code Puppy is started with beyond Puppy's own environment (a proxy, for the servers of the person's own that the network
 * sends through one: see McpService.proxyEnvironment), and keeping Code Puppy in step with it. Code Puppy reads its environment
 * once, as it starts, so a change needs a start again.
 */
export class AgentEnvironment {
  private current: Record<string, string> = {}

  constructor(
    /** What Code Puppy needs right now. Never rejects. */
    private readonly needed: () => Promise<Record<string, string>>,
    /** Stops Code Puppy and starts it again (which comes back here for `refresh`). */
    private readonly restart: () => Promise<void>,
  ) {}

  /** What Code Puppy is started with: given to the process as it starts. */
  get(): Record<string, string> {
    return this.current
  }

  /** Before each start of Code Puppy: looked at again, since it changes with the network. */
  async refresh(): Promise<void> {
    this.current = await this.needed()
  }

  /**
   * After a server is added or removed: starts Code Puppy again, but only if what it needs is now different, because a start
   * again interrupts a chat in progress. Rejects if that start fails; the new environment is kept, since the next start is the one that matters.
   */
  async follow(): Promise<void> {
    const needed = await this.needed()
    if (JSON.stringify(needed) === JSON.stringify(this.current)) return
    this.current = needed
    await this.restart()
  }
}
