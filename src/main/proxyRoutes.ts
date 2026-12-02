/**
 * Proxies. Walmart's network sends some addresses through a proxy (its PAC file says which) and a browser follows that.
 * Code Puppy, and the programs it runs, do not read the PAC: they use a proxy only when the environment names one.
 */

const HOST_AND_PORT = /^[A-Za-z0-9.-]+:\d{1,5}$/
const SCHEMES: Record<string, string> = { PROXY: 'http', HTTP: 'http' } // a proxy spoken to over TLS (HTTPS) or SOCKS is skipped: nothing here speaks to one

/**
 * The proxy a route names, as an address to give programs (`http://host:port`), or null for direct. A route is what the
 * system's proxy rules answer for an address, in Chromium's words: `PROXY host:port; DIRECT`. The first choice decides, and
 * what cannot be used here (SOCKS, or a proxy spoken to over TLS) is skipped. Only a host and a port are taken from it, so nothing else can ride along.
 */
export function proxyFromRoute(route: string): string | null {
  for (const choice of route.split(';')) {
    const [kind = '', target = '', ...rest] = choice.trim().split(/\s+/)
    if (kind.toUpperCase() === 'DIRECT') return null
    const scheme = SCHEMES[kind.toUpperCase()]
    if (scheme && rest.length === 0 && HOST_AND_PORT.test(target)) return `${scheme}://${target}`
  }
  return null
}

/** A proxy as people read it: `host:port`. */
export const proxyName = (proxy: string): string => proxy.replace(/^https?:\/\//, '')

/**
 * What stays off the proxy: this Mac, and Walmart's own addresses, which the PAC sends direct (Code Puppy's own backend and mirrors
 * among them). It is Walmart's list, the one its install scripts export and Code Puppy's Walmart plugin adds to NO_PROXY every
 * time it starts. A bare domain and its subdomains are separate entries, because httpx reads `.domain` as subdomains only.
 */
const DIRECT_DOMAINS = ['walmart.com', 'wal-mart.com', 'walmart.net', 'wal-mart.net']
const DIRECT_HOSTS = ['localhost', '127.0.0.1']
const STAY_DIRECT = [...DIRECT_DOMAINS.flatMap((domain) => [domain, `.${domain}`]), ...DIRECT_HOSTS, '::1']

/**
 * Whether Code Puppy reaches this address direct whatever proxy it is given: its Walmart plugin puts these in NO_PROXY as it starts,
 * which Puppy cannot take back. Such an address is checked direct too, or a check could pass through a proxy that a chat never uses.
 * (`::1` is not among them: Code Puppy does not add it.)
 */
export function staysDirect(host: string): boolean {
  const name = host.toLowerCase()
  return DIRECT_HOSTS.includes(name) || DIRECT_DOMAINS.some((domain) => name === domain || name.endsWith(`.${domain}`))
}
const PROXY_VARIABLES = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']

const entriesOf = (list: string | undefined): string[] =>
  (list ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)

/**
 * What to start Code Puppy with so that it reaches `proxiedHosts` through `proxy`. It is for the whole process: one proxy,
 * with Walmart's own addresses (and anything the person already excluded) kept direct. An address is taken off the direct
 * list only when named there exactly: never a whole domain, which would send all of Walmart's traffic through the proxy.
 *
 * When the person has set a proxy themselves, nothing is added: that is their choice, and the server is checked as it stands.
 */
export function proxyEnvironment(proxy: string, proxiedHosts: string[], base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  if (PROXY_VARIABLES.some((name) => base[name])) return {}
  const proxied = proxiedHosts.map((host) => host.replace(/^\[|\]$/g, '')) // a URL brackets an IPv6 address; NO_PROXY does not
  const direct = [...new Set([...STAY_DIRECT, ...entriesOf(base.NO_PROXY), ...entriesOf(base.no_proxy)])].filter((entry) => !proxied.includes(entry))
  const list = direct.join(',')
  return { HTTPS_PROXY: proxy, https_proxy: proxy, HTTP_PROXY: proxy, http_proxy: proxy, NO_PROXY: list, no_proxy: list }
}

/**
 * What the system's proxy rules say about an address, asked through `resolve` (Electron's own resolver, in the app). It never
 * throws and never waits long: Code Puppy is started after it, so rules that hang must not stop it starting. Direct, then, as before.
 */
export async function systemRoute(resolve: (url: string) => Promise<string>, url: string, timeoutMs = 3_000): Promise<string> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<string>((done) => {
    timer = setTimeout(() => done('DIRECT'), timeoutMs)
  })
  try {
    return await Promise.race([resolve(url), late])
  } catch {
    return 'DIRECT'
  } finally {
    clearTimeout(timer)
  }
}

/**
 * A test's stand-in for the system's rules, which a test cannot change: `PUPPY_DESKTOP_PROXY_ROUTES` is a JSON object of
 * host -> route (`{"127.0.0.1": "PROXY 127.0.0.1:4242"}`). Null when it is not set or not usable; says nothing for a host it does not name.
 */
export function routeOverrides(raw: string | undefined): ((url: string) => string | undefined) | null {
  if (!raw) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const byHost = parsed as Record<string, unknown>
  return (url) => {
    try {
      const route = byHost[new URL(url).hostname]
      return typeof route === 'string' ? route : undefined
    } catch {
      return undefined
    }
  }
}
