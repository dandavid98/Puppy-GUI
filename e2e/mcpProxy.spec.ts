import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { AGENT, expect, sendAndWait, shot, test, useApp } from './fixtures'
import { startProxy } from './fakeProxy'

// A server of the person's own that the network only lets them reach through a proxy (as Walmart's does for some addresses). It is
// saved already, at an address that no DNS knows, so only the proxy can say it is there; and a real proxy (one that notes every
// address it is asked for) stands in front of it. The system's rules cannot be changed by a test, so PUPPY_DESKTOP_PROXY_ROUTES
// stands in for them. Real Code Puppy, started with the proxy in its environment, does the rest.
//
// Not a working server behind it: Puppy takes plain http only for this Mac, which Code Puppy keeps off any proxy itself (its
// Walmart plugin adds localhost and 127.0.0.1 to NO_PROXY), and httpx writes an IPv6 address into a proxied request without its
// brackets. So a test of the proxy is of who asked for what: that the chat's connection arrives at the proxy as a CONNECT.
const HOST = 'puppy-e2e-proxied.example.test'
const PROXY_PORT = 50_000 + Math.floor(Math.random() * 5_000)
const profile = mkdtempSync(join(tmpdir(), 'puppy-e2e-proxied-'))
const log = join(profile, 'code-puppy.log')

let proxy: Awaited<ReturnType<typeof startProxy>>
test.beforeAll(async () => {
  // Saved before Puppy starts, so Code Puppy is started with the proxy (registered before useApp, which starts Puppy).
  writeFileSync(
    join(profile, 'mcp-servers.json'),
    JSON.stringify([{ id: 'custom:proxied', name: 'proxied', displayName: 'Proxied', source: 'custom', type: 'http', url: `https://${HOST}/mcp`, headers: {}, variables: [], enabled: true }]),
  )
  proxy = await startProxy(PROXY_PORT, [`${HOST}:443`])
})
// A proxy already in the environment is the person's own, and Puppy leaves it alone (a Code Puppy started by Puppy has one, if a server
// of theirs needs it). So none is inherited here, or the test would be decided by the shell it was started from.
const NO_INHERITED_PROXY = Object.fromEntries(['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'NO_PROXY', 'no_proxy'].map((name) => [name, undefined]))
const { page } = useApp({ ...NO_INHERITED_PROXY, PUPPY_DESKTOP_USER_DATA: profile, PUPPY_DESKTOP_PROXY_ROUTES: JSON.stringify({ [HOST]: `PROXY 127.0.0.1:${PROXY_PORT}; DIRECT` }) })
test.afterAll(async () => {
  await proxy?.close()
  try {
    execFileSync('/usr/bin/security', ['delete-generic-password', '-s', `Puppy MCP keys (${basename(profile)})`, '-a', 'mcp-keys'], { stdio: 'ignore' })
  } catch {
    // never created
  }
})

const yours = () => page().getByRole('list', { name: 'Your servers' })
/** How many times Code Puppy has been started: the app notes each start in its log. */
const starts = () => (existsSync(log) ? (readFileSync(log, 'utf8').match(/--- code-puppy started in/g) ?? []).length : 0)
const askedFor = () => proxy.asked.filter((address) => address === `${HOST}:443`).length

test('a name only the proxy knows is reported reachable, through it, rather than as a wrong address', async () => {
  expect(starts()).toBe(1) // started once, at launch, already with the proxy
  await page().getByRole('button', { name: 'MCP servers' }).click()
  await expect(yours().getByRole('listitem').filter({ hasText: 'Proxied' })).toContainText('Reachable (through 127.0.0.1)', AGENT)
  expect(askedFor()).toBeGreaterThan(0) // asked through the proxy, since no DNS has heard of it
  await shot(page(), 'mcp-through-proxy')
})

test("a chat's connection to it goes through the proxy, and Code Puppy's own traffic stays direct", async () => {
  const before = askedFor()
  await page().getByRole('button', { name: 'New chat' }).click()
  await sendAndWait(page(), 'What is the capital of France? Reply with just that one word.')
  // The model answered: its own traffic (Walmart's addresses) was kept off the proxy that a whole process was told to use.
  await expect(page().getByRole('log', { name: 'Conversation' }).getByText('Paris').last()).toBeVisible(AGENT)
  expect(proxy.refused.filter((address) => /walmart\.com|wal-mart\.com|walmart\.net|wal-mart\.net/.test(address))).toEqual([])
  // And the chat asked the proxy for the server, which no direct connection would have: nothing could look its name up.
  expect(askedFor()).toBeGreaterThan(before)
  test.info().annotations.push({ type: 'other addresses the proxy was asked for', description: [...new Set(proxy.refused)].join(', ') || 'none' })
})

test('removing it starts Code Puppy again, off the proxy', async () => {
  expect(starts()).toBe(1)
  await page().getByRole('button', { name: 'MCP servers' }).click()
  await page().getByRole('button', { name: 'Remove Proxied' }).click()
  await expect(yours()).toHaveCount(0)
  await expect.poll(starts, AGENT).toBe(2) // what it needs had changed
  await expect(page().getByText('Code Puppy is ready')).toBeVisible(AGENT)
})
