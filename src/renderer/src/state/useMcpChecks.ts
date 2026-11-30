import { useCallback, useEffect, useRef, useState } from 'react'
import type { McpServerCheck } from '@shared/mcpStatus'

/**
 * How each saved MCP server stands (see McpServerStatus), read when the screen opens, again whenever `refreshOn` changes
 * (the sign-in, say), and again when the window regains focus: the VPN is usually connected in another app. Null until the
 * first answer. A check that fails leaves the last answer in place rather than claiming anything new.
 */
export function useMcpChecks(check: () => Promise<McpServerCheck[]>, refreshOn: unknown, enabled = true) {
  const [checks, setChecks] = useState<McpServerCheck[] | null>(null)
  const [checking, setChecking] = useState(false)
  const latest = useRef(0) // only the newest check's answer counts: an old, slow one must not overwrite it

  const refresh = useCallback(() => {
    const run = ++latest.current
    setChecking(true)
    check()
      .then((answer) => run === latest.current && setChecks(answer))
      .catch(() => undefined)
      .finally(() => run === latest.current && setChecking(false))
  }, [check])

  useEffect(() => {
    if (enabled) refresh()
    else setChecks(null) // what was true when it was last looked at is not an answer when it is looked at again
  }, [enabled, refresh, refreshOn])

  useEffect(() => {
    if (!enabled) return
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [enabled, refresh])

  return { checks, checking, refresh }
}
