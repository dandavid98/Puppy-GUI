import { createServer, type Server } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { reachUrl, waitForServer, withoutFramingBlocks } from './localServer'

describe('withoutFramingBlocks', () => {
  it('drops X-Frame-Options whatever its casing', () => {
    expect(withoutFramingBlocks({ 'X-Frame-Options': ['DENY'], 'Content-Type': ['text/html'] })).toEqual({ 'Content-Type': ['text/html'] })
    expect(withoutFramingBlocks({ 'x-frame-options': ['SAMEORIGIN'] })).toEqual({})
  })

  it('removes only the frame-ancestors part of a CSP', () => {
    const result = withoutFramingBlocks({ 'Content-Security-Policy': ["default-src 'self'; frame-ancestors 'none'; img-src *"] })
    expect(result['Content-Security-Policy']).toEqual(["default-src 'self'; img-src *"])
  })

  it('drops a CSP header that held nothing else', () => {
    expect(withoutFramingBlocks({ 'content-security-policy': ["frame-ancestors 'self'"] })).toEqual({})
  })

  it('leaves unrelated headers alone', () => {
    const headers = { 'Cache-Control': ['no-store'], 'Set-Cookie': ['a=1', 'b=2'] }
    expect(withoutFramingBlocks(headers)).toEqual(headers)
  })
})

describe('waitForServer', () => {
  let server: Server | undefined
  afterEach(() => server?.close())

  const listen = () =>
    new Promise<number>((done) => {
      server = createServer().listen(0, '127.0.0.1', () => done((server!.address() as { port: number }).port))
    })

  it('resolves true as soon as something is listening', async () => {
    const port = await listen()
    expect(await waitForServer(`http://localhost:${port}/`, { timeoutMs: 2_000 })).toBe(true)
  })

  it('waits for a server that is slow to start', async () => {
    let attempts = 0
    const probe = async () => ++attempts >= 3
    expect(await waitForServer('http://localhost:9999', { intervalMs: 5, timeoutMs: 2_000, probe })).toBe(true)
    expect(attempts).toBe(3)
  })

  it('gives up with false when nothing ever answers', async () => {
    expect(await waitForServer('http://localhost:9', { intervalMs: 5, timeoutMs: 50, probe: async () => false })).toBe(false)
  })
})

describe('reachUrl', () => {
  let open: Server | undefined
  afterEach(() => open?.close())

  it("says what it saw: it answers, the name does not exist, or the name exists but nothing answers", async () => {
    open = createServer().listen(0, '127.0.0.1')
    await new Promise((done) => open!.once('listening', done))
    const { port } = open.address() as { port: number }
    expect(await reachUrl(`http://127.0.0.1:${port}/mcp`)).toBe('answers')
    open.close()
    expect(await reachUrl(`http://127.0.0.1:${port}/mcp`)).toBe('no-answer') // a real address, closed again
    expect(await reachUrl('https://this-name-does-not-exist.invalid/mcp', 2_000)).toBe('unknown-host') // DNS has never heard of it
    expect(await reachUrl('not a url')).toBe('unknown-host')
  })
})

describe('reachUrl through a proxy', () => {
  const servers: Server[] = []
  afterEach(() => {
    for (const server of servers.splice(0)) server.close()
  })

  /** A proxy that answers every CONNECT with `reply` (or says nothing), and notes what it was asked to connect to. */
  async function proxy(reply: string | null) {
    const asked: string[] = []
    const server = createServer((socket) => {
      socket.once('data', (chunk) => {
        asked.push(chunk.toString().split('\r\n')[0] ?? '')
        if (reply !== null) socket.end(reply)
      })
      socket.on('error', () => undefined)
    }).listen(0, '127.0.0.1')
    servers.push(server)
    await new Promise((done) => server.once('listening', done))
    return { asked, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` }
  }

  it('asks the proxy to open a way to the name, so a name only the proxy knows is answered, not called unknown', async () => {
    const { asked, url } = await proxy('HTTP/1.1 200 Connection established\r\n\r\n')
    expect(await reachUrl('https://only-the-proxy-knows.invalid/aitrace/api/mcp', 2_000, url)).toBe('answers') // DNS has never heard of it
    expect(asked).toEqual(['CONNECT only-the-proxy-knows.invalid:443 HTTP/1.1'])
  })

  it('asks for the port the address names', async () => {
    const named = await proxy('HTTP/1.0 200 OK\r\n\r\n')
    await reachUrl('http://only-the-proxy-knows.invalid:8123/mcp', 2_000, named.url)
    expect(named.asked).toEqual(['CONNECT only-the-proxy-knows.invalid:8123 HTTP/1.1'])
  })

  it('writes an IPv6 address as a proxy wants it: in brackets, before the port', async () => {
    const { asked, url } = await proxy('HTTP/1.1 200 OK\r\n\r\n')
    await reachUrl('http://[::1]:8123/mcp', 2_000, url)
    expect(asked).toEqual(['CONNECT [::1]:8123 HTTP/1.1'])
  })

  it.each([
    ['refuses', 'HTTP/1.1 502 Bad Gateway\r\n\r\n'],
    ['wants a sign-in first', 'HTTP/1.1 407 Proxy Authentication Required\r\n\r\n'],
  ])('says nothing answered when the proxy %s', async (_what, reply) => {
    const { url } = await proxy(reply)
    expect(await reachUrl('https://only-the-proxy-knows.invalid/mcp', 2_000, url)).toBe('no-answer')
  })

  it('says nothing answered when the proxy stays silent, or is not there at all', async () => {
    const silent = await proxy(null)
    expect(await reachUrl('https://only-the-proxy-knows.invalid/mcp', 300, silent.url)).toBe('no-answer')
    const gone = await proxy('HTTP/1.1 200 OK\r\n\r\n')
    servers.pop()?.close()
    expect(await reachUrl('https://only-the-proxy-knows.invalid/mcp', 2_000, gone.url)).toBe('no-answer')
  })

  it('still says unknown for something that is not an address, proxy or not', async () => {
    const { url } = await proxy('HTTP/1.1 200 OK\r\n\r\n')
    expect(await reachUrl('not a url', 2_000, url)).toBe('unknown-host')
  })
})
