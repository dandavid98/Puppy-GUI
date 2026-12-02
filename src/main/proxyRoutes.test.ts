import { describe, expect, it } from 'vitest'
import { proxyEnvironment, proxyFromRoute, routeOverrides, staysDirect, systemRoute } from './proxyRoutes'

describe('proxyFromRoute: what the system proxy rules said about an address', () => {
  it.each([
    ['PROXY proxy-intlho.wal-mart.com:8080', 'http://proxy-intlho.wal-mart.com:8080'],
    ['PROXY a.example.com:8080; DIRECT', 'http://a.example.com:8080'], // the first choice is the one to use
    ['proxy lower.example.com:3128', 'http://lower.example.com:3128'],
    ['HTTP web.example.com:80', 'http://web.example.com:80'],
    ['SOCKS5 s.example.com:1080; PROXY p.example.com:3128', 'http://p.example.com:3128'], // what cannot be used is skipped
  ])('%s -> %s', (route, proxy) => {
    expect(proxyFromRoute(route)).toBe(proxy)
  })

  it.each([
    ['DIRECT'],
    ['DIRECT; PROXY a.example.com:8080'], // direct came first
    ['SOCKS5 s.example.com:1080'], // nothing usable
    ['HTTPS secure.example.com:443'], // a proxy spoken to over TLS: nothing here speaks to one
    [''],
    ['PROXY'],
    ['PROXY no-port.example.com'],
    ['PROXY a.example.com:notaport'],
    ['PROXY two words.example.com:80'],
    ['PROXY evil.example.com:80/path?x=1'], // an address and a port, nothing else
    ['PROXY user:pass@evil.example.com:80'],
  ])('%j -> no proxy', (route) => {
    expect(proxyFromRoute(route)).toBeNull()
  })
})

describe('proxyEnvironment: what Code Puppy is started with to use that proxy', () => {
  const PROXY = 'http://proxy-intlho.wal-mart.com:8080'
  const entries = (env: Record<string, string>) => (env.NO_PROXY ?? '').split(',')

  it('sets the proxy under every spelling programs look for, and the same direct list under both', () => {
    const env = proxyEnvironment(PROXY, ['aitrace.example.com'], {})
    for (const name of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) expect(env[name]).toBe(PROXY)
    expect(env.no_proxy).toBe(env.NO_PROXY)
  })

  it("keeps this Mac and Walmart's own addresses off the proxy, by Walmart's own list: the PAC sends them direct, Code Puppy's own traffic included", () => {
    // The list Code Puppy's Walmart plugin and Walmart's install scripts use: a bare domain and its subdomains are separate entries.
    expect(entries(proxyEnvironment(PROXY, ['aitrace.example.com'], {}))).toEqual(
      expect.arrayContaining(['walmart.com', '.walmart.com', 'wal-mart.com', '.wal-mart.com', 'walmart.net', '.walmart.net', 'wal-mart.net', '.wal-mart.net', 'localhost', '127.0.0.1', '::1']),
    )
  })

  it('takes an IPv6 address off the direct list however it is written: a URL brackets it, NO_PROXY does not', () => {
    const list = entries(proxyEnvironment(PROXY, ['[::1]'], {}))
    expect(list).not.toContain('::1')
    expect(list).toEqual(expect.arrayContaining(['localhost', '127.0.0.1']))
  })

  it('takes a proxied address off the direct list when it is named there exactly, and only then', () => {
    const local = entries(proxyEnvironment(PROXY, ['127.0.0.1'], {}))
    expect(local).not.toContain('127.0.0.1')
    expect(local).toContain('localhost')
    // A whole domain is never dropped for one address in it: that would send all of Walmart's traffic through the proxy.
    expect(entries(proxyEnvironment(PROXY, ['odd.walmart.com'], {}))).toContain('.walmart.com')
  })

  it("keeps what the person already excluded, trimmed and without repeats", () => {
    const env = proxyEnvironment(PROXY, ['aitrace.example.com'], { NO_PROXY: ' foo.internal, .corp ,localhost', no_proxy: 'bar.internal' })
    const list = entries(env)
    expect(list).toEqual(expect.arrayContaining(['foo.internal', '.corp', 'bar.internal']))
    expect(list.filter((entry) => entry === 'localhost')).toHaveLength(1)
    expect(list.every((entry) => entry === entry.trim() && entry !== '')).toBe(true)
  })

  it.each(['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'])('leaves things alone when the person already set %s: that is their choice', (name) => {
    expect(proxyEnvironment(PROXY, ['aitrace.example.com'], { [name]: 'http://their.proxy:3128' })).toEqual({})
  })
})

describe('systemRoute: asking the system\u2019s proxy rules without ever being held up by them', () => {
  it('is what the rules answered', async () => {
    expect(await systemRoute(async () => 'PROXY p.example.com:8080', 'https://x.example.com/')).toBe('PROXY p.example.com:8080')
  })

  it('is DIRECT when the rules take too long: Code Puppy must not wait on them to start', async () => {
    const started = Date.now()
    expect(await systemRoute(() => new Promise<string>(() => undefined), 'https://x.example.com/', 50)).toBe('DIRECT')
    expect(Date.now() - started).toBeLessThan(1_000)
  })

  it('is DIRECT when asking fails', async () => {
    const broken = async (): Promise<string> => {
      throw new Error('no resolver')
    }
    expect(await systemRoute(broken, 'https://x.example.com/')).toBe('DIRECT')
  })
})

describe('routeOverrides: a test\u2019s stand-in for the system rules', () => {
  it.each([[undefined], [''], ['not json'], ['[1,2]'], ['"text"'], ['null']])('is nothing for %j', (raw) => {
    expect(routeOverrides(raw)).toBeNull()
  })

  it('answers by host for the hosts it names, and says nothing for the rest', () => {
    const rules = routeOverrides(JSON.stringify({ '127.0.0.1': 'PROXY 127.0.0.1:4242', 'aitrace.example.com': 'DIRECT', 'bad.example.com': 7 }))
    expect(rules?.('http://127.0.0.1:8123/mcp')).toBe('PROXY 127.0.0.1:4242')
    expect(rules?.('https://aitrace.example.com/api/mcp')).toBe('DIRECT')
    expect(rules?.('https://other.example.com/')).toBeUndefined()
    expect(rules?.('https://bad.example.com/')).toBeUndefined() // a route is text
    expect(rules?.('not a url')).toBeUndefined()
  })
})

describe('staysDirect: what Code Puppy keeps off any proxy itself, whatever it is told', () => {
  // Its Walmart plugin adds these to NO_PROXY as it starts, so an address among them is reached direct whatever Puppy says:
  // it must be checked direct too, or a check could pass through a proxy that a chat never uses.
  it.each(['puppy-backend.walmart.com', 'walmart.com', 'a.b.wal-mart.net', 'x.wal-mart.com', 'SOME.WALMART.NET', 'localhost', '127.0.0.1'])('%s stays direct', (host) => {
    expect(staysDirect(host)).toBe(true)
  })

  it.each(['aitrace-datasets.rna-walmart.rna-data.com', 'aitrace.rna-data.com', 'notwalmart.com', 'walmart.com.evil.example', 'foo.localhost', '[::1]', '::1'])('%s does not', (host) => {
    expect(staysDirect(host)).toBe(false) // Code Puppy leaves these to the proxy it is given
  })
})
