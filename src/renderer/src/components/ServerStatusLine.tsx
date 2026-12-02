import { CircleCheck, KeyRound, Laptop, LoaderCircle, MapPinOff, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react'
import { STATUS_DETAIL, STATUS_LABEL, type PackSourceStatus } from '@shared/mcpStatus'
import { BUTTON } from './ui/Page'

const LOOK: Record<PackSourceStatus, { icon: LucideIcon; problem: boolean }> = {
  reachable: { icon: CircleCheck, problem: false },
  local: { icon: Laptop, problem: false },
  'needs-sign-in': { icon: KeyRound, problem: true },
  'needs-setup': { icon: TriangleAlert, problem: true },
  'wrong-address': { icon: MapPinOff, problem: true },
  offline: { icon: WifiOff, problem: true },
  unreachable: { icon: WifiOff, problem: true },
  'not-added': { icon: TriangleAlert, problem: true },
}

interface Props {
  /** Undefined while it is still being checked. */
  status: PackSourceStatus | undefined
  /** The name it is reached at: shown with a failure, so the user can see exactly what was tried. */
  host?: string
  /** The proxy's name, when the server is reached through one: said beside whether it could be reached, which is what depends on it. */
  via?: string
  /** Given, a server that needs the sign-in gets a button for it. */
  onSignIn?: () => void
  signingIn?: boolean
}

/** One server's standing, in words and an icon (never colour alone), with the way out when there is one. */
export function ServerStatusLine({ status, host, via, onSignIn, signingIn = false }: Props) {
  if (!status) {
    return (
      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted" role="status">
        <LoaderCircle size={13} aria-hidden className="animate-spin" />
        Checking...
      </p>
    )
  }
  const { icon: Icon, problem } = LOOK[status]
  const label = (status === 'wrong-address' || status === 'unreachable') && host ? `${STATUS_LABEL[status]}: ${host}` : STATUS_LABEL[status]
  const throughProxy = via && (status === 'reachable' || status === 'unreachable') ? ` (through ${via})` : ''
  return (
    <p className={`mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs ${problem ? 'text-danger' : 'text-muted'}`} title={STATUS_DETAIL[status]}>
      <Icon size={13} aria-hidden />
      <span>{label + throughProxy}</span>
      {onSignIn && (status === 'needs-sign-in' || status === 'not-added') && (
        <button type="button" onClick={onSignIn} disabled={signingIn} className={`${BUTTON} ml-1 px-2 py-0.5 text-xs`}>
          {signingIn ? 'Signing in...' : 'Sign in'}
        </button>
      )}
    </p>
  )
}
