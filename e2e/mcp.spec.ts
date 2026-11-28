import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AGENT, expect, sendAndWait, shot, test, useApp } from './fixtures'
import { SECRET, startMcpServer } from './mcpServer'

// A throwaway profile, seeded with two servers before Puppy starts: one real, one where nothing listens.
const PORT = 41_000 + Math.floor(Math.random() * 9_000)
const profile = mkdtempSync(join(tmpdir(), 'puppy-e2e-mcp-'))
const serversFile = join(profile, 'mcp-servers.json')
const server = (id: string, displayName: string, port: number) => ({ id, name: id, displayName, type: 'http', url: `http://127.0.0.1:${port}/mcp`, headers: {}, enabled: true })
writeFileSync(serversFile, JSON.stringify([server('localtest', 'Local test server', PORT), server('deadtest', 'Unreachable server', PORT + 1)]))

let mcp: Awaited<ReturnType<typeof startMcpServer>>
test.beforeAll(async () => {
  mcp = await startMcpServer(PORT) // registered before useApp, so it is listening before Puppy starts
})
const { page } = useApp({ PUPPY_DESKTOP_USER_DATA: profile })
test.afterAll(() => mcp?.close())

/** The Walmart marketplace sign-in, as the Connections list shows it. */
const walmartSignIn = () => page().getByRole('list', { name: 'Connections' }).getByRole('listitem').filter({ hasText: 'Walmart sign-in' })

const savedServers = () => JSON.parse(readFileSync(serversFile, 'utf8')) as { id: string; enabled: boolean; headers: Record<string, string> }[]

test('a chat uses a tool from a server added in Puppy, and an unreachable one does not break it', async () => {
  await sendAndWait(page(), 'Call the secret_word tool from the localtest MCP server, then reply with exactly the word it returned and nothing else.')
  const log = page().getByRole('log', { name: 'Conversation' })
  await expect(log.getByText(SECRET).last()).toBeVisible()
  expect(mcp.calls).toContain('tools/call')
  await shot(page(), 'mcp-tool-in-chat')
})

test('the MCP servers page lists them; one can be switched off and removed', async () => {
  await page().getByRole('button', { name: 'MCP servers' }).click()
  await expect(page().getByRole('heading', { name: 'MCP servers', level: 1 })).toBeVisible()
  const yours = page().getByRole('list', { name: 'Your servers' })
  await expect(yours.getByRole('switch', { name: 'Local test server' })).toHaveAttribute('aria-checked', 'true')
  await expect(walmartSignIn()).toContainText(/Connected|Expires soon|Not connected/, AGENT)

  await page().getByRole('button', { name: 'Remove Unreachable server' }).click()
  await yours.getByRole('switch', { name: 'Local test server' }).click()
  await expect(yours.getByRole('switch', { name: 'Local test server' })).toHaveAttribute('aria-checked', 'false')
  await expect(yours.getByRole('listitem')).toHaveCount(1)
  expect(savedServers()).toMatchObject([{ id: 'localtest', enabled: false }])
  await shot(page(), 'mcp-page')
})

test('the Walmart marketplace has pages of 40, numbered, and a search starts again from page 1', async () => {
  const section = page().getByRole('region', { name: 'Walmart MCP marketplace' })
  const market = section.getByRole('list', { name: 'Marketplace servers' })
  const pager = section.getByRole('navigation', { name: 'Marketplace servers pages' })
  const servers = market.getByRole('listitem')
  await expect(servers.first()).toBeVisible(AGENT) // read through code-puppy, over the VPN
  const total = (await page().evaluate(() => window.puppy.listMcpMarketplace())).length
  expect(total).toBeGreaterThan(40)
  const pages = Math.ceil(total / 40)

  await expect(servers).toHaveCount(40)
  await expect(section.getByRole('status')).toHaveText(`Showing 1–40 of ${total}`)
  await expect(pager.getByRole('button', { name: 'Page 1', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(pager.getByRole('button', { name: 'Previous page' })).toBeDisabled()
  const firstOfPage1 = await servers.first().textContent()

  await pager.getByRole('button', { name: 'Page 2', exact: true }).click()
  await expect(section.getByRole('status')).toHaveText(`Showing 41–80 of ${total}`)
  await expect(pager.getByRole('button', { name: 'Page 2', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(servers.first()).not.toHaveText(firstOfPage1!)
  await expect(servers.first()).toBeInViewport() // the pager is at the bottom: the new page is shown from its top
  await shot(page(), 'mcp-marketplace-page-2')

  await pager.getByRole('button', { name: `Page ${pages}`, exact: true }).click() // the last page is always offered
  await expect(servers).toHaveCount(total - (pages - 1) * 40)
  await expect(pager.getByRole('button', { name: 'Next page' })).toBeDisabled()
  await pager.getByRole('button', { name: 'Previous page' }).click()
  await expect(pager.getByRole('button', { name: `Page ${pages - 1}`, exact: true })).toHaveAttribute('aria-current', 'page')

  await page().getByLabel('Search the marketplace').fill('a') // broad enough for more than one page
  await expect(section.getByRole('status')).toHaveText(/^Showing 1–40 of \d+$/)
  await page().getByLabel('Search the marketplace').fill('')
})

test('the Walmart marketplace can be searched, and a server added without saving any token', async () => {
  const market = page().getByRole('list', { name: 'Marketplace servers' })
  await expect(market.getByRole('listitem').first()).toBeVisible(AGENT) // read through code-puppy, over the VPN
  await page().getByLabel('Search the marketplace').fill('accelerator mcp')
  await page().getByRole('button', { name: 'Add Accelerator MCP Server' }).click()
  const yours = page().getByRole('list', { name: 'Your servers' })
  await expect(yours.getByRole('switch', { name: 'Accelerator MCP Server' })).toBeVisible(AGENT)
  await expect(market.getByText('Added')).toBeVisible()

  const added = savedServers().find((saved) => saved.id === 'wmt-accelerator-mcp')
  expect(added?.headers.Authorization).toBe('Bearer $PUPPY_MARKETPLACE_TOKEN') // the placeholder, filled in only in memory
  expect(readFileSync(serversFile, 'utf8')).not.toMatch(/eyJ[\w-]{10,}\./)
  await shot(page(), 'mcp-marketplace')
})

// Needs the user's marketplace sign-in: PUPPY_LIVE_MARKETPLACE=1 npx playwright test e2e/mcp.spec.ts
test('a real marketplace server answers in a chat, signed in with the user\'s token', async () => {
  test.skip(!process.env.PUPPY_LIVE_MARKETPLACE, 'needs a marketplace sign-in')
  await expect(walmartSignIn()).toContainText(/Connected|Expires soon/, AGENT)
  await page().getByRole('button', { name: 'New chat' }).click()
  await sendAndWait(page(), 'Call the list_available_templates tool from the Accelerator MCP server, then tell me how many templates it listed, as a number only.')
  const log = page().getByRole('log', { name: 'Conversation' })
  await expect(log.getByText(/list_available_templates/).first()).toBeVisible() // the tool card: it really ran
  await expect(log.getByText(/^\d+$/).last()).toBeVisible()
  await shot(page(), 'mcp-marketplace-in-chat')
})

test('a marketplace server can be removed', async () => {
  await page().getByRole('button', { name: 'MCP servers' }).click()
  const yours = page().getByRole('list', { name: 'Your servers' })
  await page().getByRole('button', { name: 'Remove Accelerator MCP Server' }).click()
  await expect(yours.getByRole('switch', { name: 'Accelerator MCP Server' })).toHaveCount(0)
})
