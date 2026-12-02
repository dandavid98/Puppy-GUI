import { lookup } from 'node:dns/promises'
import { connect } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import type { ReachResult } from '@shared/mcpStatus'

export function canConnect(host: string, port: number, timeoutMs = 800): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect({ host, port, timeout: timeoutMs })
    const finish = (up: boolean) => {
      socket.destroy()
      done(up)
    }
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

/**
 * Asks an HTTP proxy to open a way to host:port (CONNECT), and says whether it agreed. The name is the proxy's to look up, so a
 * name only the proxy knows is answered. Nothing is sent through the way it opens: that the proxy agrees is the answer.
 */
function connectThrough(proxy: string, host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((done) => {
    const { hostname, port: proxyPort } = new URL(proxy)
    const socket = connect({ host: hostname, port: Number(proxyPort) || 80, timeout: timeoutMs })
    let reply = ''
    const finish = (agreed: boolean) => {
      socket.destroy()
      done(agreed)
    }
    const authority = host.includes(':') ? `[${host}]:${port}` : `${host}:${port}` // an IPv6 address goes in brackets
    socket.once('connect', () => socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`))
    socket.on('data', (chunk) => {
      reply += chunk.toString()
      if (reply.includes('\r\n')) finish(/^HTTP\/1\.[01] 200\b/.test(reply)) // its first line is its answer
    })
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
    socket.once('close', () => finish(false)) // closed without saying
  })
}

/**
 * What asking an address showed (see ReachResult): told apart, because "the name does not exist" and "nothing answered" have
 * different fixes. Through `proxy` when the address has to go that way: then the name is the proxy's to look up, so "does not
 * exist" cannot be told from "nothing answered", and is the second.
 */
export async function reachUrl(url: string, timeoutMs = 3_000, proxy?: string): Promise<ReachResult> {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'unknown-host'
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '')
  const port = Number(parsed.port) || (parsed.protocol === 'https:' ? 443 : 80)
  if (proxy) return (await connectThrough(proxy, host, port, timeoutMs)) ? 'answers' : 'no-answer'
  try {
    await lookup(host)
  } catch {
    return 'unknown-host'
  }
  return (await canConnect(host, port, timeoutMs)) ? 'answers' : 'no-answer'
}

interface WaitOptions {
  timeoutMs?: number
  intervalMs?: number
  probe?: (host: string, port: number) => Promise<boolean>
}

/**
 * Dev servers take a moment to start, and the agent often mentions the address
 * before the server is listening. Poll until it answers so the preview panel
 * never opens on a connection error. Resolves false if it never comes up.
 */
export async function waitForServer(url: string, { timeoutMs = 20_000, intervalMs = 400, probe = canConnect }: WaitOptions = {}): Promise<boolean> {
  const { hostname, port } = new URL(url)
  const host = hostname.replace(/^\[|\]$/g, '')
  const deadline = Date.now() + timeoutMs
  do {
    if (await probe(host, Number(port) || 80)) return true
    await sleep(intervalMs)
  } while (Date.now() < deadline)
  return false
}

/**
 * Many dev servers (Django by default) refuse to be shown inside a frame, which
 * would leave the preview panel blank. These are the user's own local servers,
 * so drop the two headers that forbid framing: X-Frame-Options, and the
 * frame-ancestors directive of Content-Security-Policy.
 */
export function withoutFramingBlocks(headers: Record<string, string[]>): Record<string, string[]> {
  const kept: Record<string, string[]> = {}
  for (const [name, values] of Object.entries(headers)) {
    const lower = name.toLowerCase()
    if (lower === 'x-frame-options') continue
    if (lower === 'content-security-policy') {
      const cleaned = values.map((value) => value.split(';').filter((directive) => !/^\s*frame-ancestors\b/i.test(directive)).join(';')).filter((value) => value.trim())
      if (cleaned.length) kept[name] = cleaned
      continue
    }
    kept[name] = values
  }
  return kept
}
