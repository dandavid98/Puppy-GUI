import { useEffect, useState } from 'react'
import { CircleCheck, RefreshCw, TriangleAlert, X } from 'lucide-react'
import type { McpState } from '@shared/api'
import { hasNewServers, packSources, packSourcesProblem, type McpServerCheck } from '@shared/mcpStatus'
import type { InstalledPack } from '@shared/packs'
import { useMcpChecks } from '../state/useMcpChecks'
import { readableError } from '../state/usePuppy'
import { BUTTON } from './ui/Page'

interface Props {
  /** The pack of the chat on screen, if that chat is in a pack. Nothing is shown (or checked) without one. */
  pack: InstalledPack | undefined
  chatId: string | undefined
  checkServers: () => Promise<McpServerCheck[]>
  /** Changes when the sign-in does: the servers are looked at again. */
  signedIn: boolean | null | undefined
  signIn: () => Promise<McpState>
  onNewChat: (packId: string) => void
}

function Dismiss({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Dismiss" className="shrink-0 rounded-md p-1 text-muted hover:bg-raised hover:text-ink">
      <X size={14} aria-hidden />
    </button>
  )
}

/**
 * A pack is its instructions plus the data servers it needs, and a chat that cannot reach some of them just answers without them,
 * which looks like an answer from the data. So the chat says so, and says how to fix it. A chat is given its servers when it
 * starts, so once they are back this chat still lacks the ones it started without: a new chat in the pack picks them up.
 *
 * It can be closed. That is for this chat only, and holds until there is something new to say: the same servers staying out through
 * every look, or some coming back, does not bring it back; a server going out that was not out then does, and so does the all-clear.
 *
 * Always mounted (it renders nothing without a pack chat on screen) rather than mounted and unmounted with the chat.
 */
export function PackSourcesBanner({ pack, chatId, checkServers, signedIn, signIn, onNewChat }: Props) {
  const { checks, checking, refresh } = useMcpChecks(checkServers, signedIn, pack !== undefined)
  const [signingIn, setSigningIn] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problem = pack && checks ? packSourcesProblem(pack.name, packSources(pack, checks)) : null
  // Whether the chat began without some of its servers: what it began with is what it keeps. Settled by the first answer for that chat.
  const [began, setBegan] = useState<{ chatId: string | undefined; without: boolean } | null>(null)
  const startedWithout = began && began.chatId === chatId ? began.without : null
  // What each chat has closed: the warning (with the servers that were out) or the all-clear.
  const [closed, setClosed] = useState<Record<string, string[] | 'all-clear'>>({})
  const before = chatId === undefined ? undefined : closed[chatId]
  const dismissed = before !== undefined && (problem ? Array.isArray(before) && !hasNewServers(problem.ids, before) : before === 'all-clear')
  const dismiss = () => {
    if (chatId !== undefined) setClosed((now) => ({ ...now, [chatId]: problem ? problem.ids : 'all-clear' }))
  }
  useEffect(() => {
    if (pack && checks && startedWithout === null) setBegan({ chatId, without: problem !== null })
  }, [pack, checks, chatId, problem, startedWithout])

  const signInNow = () => {
    setSigningIn(true)
    setError(null)
    signIn()
      .catch((failure: unknown) => setError(readableError(failure)))
      .finally(() => setSigningIn(false))
  }

  if (!pack || !checks || dismissed) return null
  if (!problem) {
    if (!startedWithout) return null
    return (
      <div role="status" className="mx-auto flex w-full max-w-3xl items-center gap-3 rounded-xl bg-raised px-4 py-3 text-sm">
        <CircleCheck size={16} aria-hidden className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1">Everything {pack.name} needs can be reached now. This chat started without some of it, so start a new chat in the pack to use it.</span>
        <button type="button" onClick={() => onNewChat(pack.id)} className={BUTTON}>
          New {pack.name} chat
        </button>
        <Dismiss onClick={dismiss} />
      </div>
    )
  }
  return (
    <div role="alert" className="mx-auto w-full max-w-3xl space-y-2 rounded-xl bg-accent-soft px-4 py-3 text-sm">
      <div className="flex items-start gap-3">
        <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-accent" />
        <p className="min-w-0 flex-1">
          {problem.text}
          {startedWithout && ' This chat keeps the tools it started with, so once it is fixed, start a new chat in the pack.'}
        </p>
        <div className="flex shrink-0 gap-2">
          {problem.signIn && (
            <button type="button" onClick={signInNow} disabled={signingIn} className={BUTTON}>
              {signingIn ? 'Signing in...' : 'Sign in'}
            </button>
          )}
          <button type="button" onClick={refresh} disabled={checking} className={BUTTON}>
            <RefreshCw size={14} aria-hidden className={checking ? 'animate-spin' : ''} />
            Check servers again
          </button>
        </div>
        <Dismiss onClick={dismiss} />
      </div>
      {error && <p className="text-danger">{error}</p>}
    </div>
  )
}
