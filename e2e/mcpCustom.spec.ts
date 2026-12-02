import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { AGENT, expect, sendAndWait, shot, test, useApp } from './fixtures'
import { SECRET, startMcpServer } from './mcpServer'

// A server of the user's own, by its address and key: a real MCP server on this Mac that refuses anyone without the key,
// real Code Puppy checking it, a throwaway profile with its own Keychain item.
const PORT = 41_000 + Math.floor(Math.random() * 9_000)
const KEY = 'e2e-own-server-key-4217'
const WRONG = 'e2e-wrong-key-9999'
const profile = mkdtempSync(join(tmpdir(), 'puppy-e2e-custom-'))

let mcp: Awaited<ReturnType<typeof startMcpServer>>
test.beforeAll(async () => {
  mcp = await startMcpServer(PORT, KEY) // registered before useApp, so it is listening before Puppy starts
})
const { page } = useApp({ PUPPY_DESKTOP_USER_DATA: profile })
test.afterAll(async () => {
  await mcp?.close()
  try {
    execFileSync('/usr/bin/security', ['delete-generic-password', '-s', `Puppy MCP keys (${basename(profile)})`, '-a', 'mcp-keys'], { stdio: 'ignore' })
  } catch {
    // never created
  }
})

const onDisk = () => ['mcp-servers.json', 'mcp-secrets.json'].map((file) => join(profile, file)).filter(existsSync).map((file) => readFileSync(file, 'utf8')).join('\n')
const yours = () => page().getByRole('list', { name: 'Your servers' })
const form = () => page().getByRole('form', { name: 'Add your own server' })

test('a key the server refuses: nothing is added, the form stays to be fixed, and the key is never shown or saved', async () => {
  await page().getByRole('button', { name: 'MCP servers' }).click()
  await page().getByRole('button', { name: 'Add your own server' }).click()
  await expect(form().getByLabel('Name')).toBeFocused()
  await expect(form().getByLabel(/^Key/)).toHaveAttribute('type', 'password')
  await form().getByLabel('Name').fill('Keyed')
  await form().getByLabel('Address').fill(`http://127.0.0.1:${PORT}/mcp`)
  await form().getByLabel(/^Key/).fill(WRONG)
  await form().getByRole('button', { name: 'Add server' }).click()

  await expect(form().getByRole('alert')).toContainText('Keyed did not answer as an MCP server, so it was not added.', AGENT)
  await expect(form().getByRole('alert')).toContainText('HTTP 401') // what the server said, which the library alone would not tell
  await expect(form().getByRole('alert')).toContainText('invalid key') // in the server's own words
  await expect(form().getByRole('alert')).toContainText('The server refused the key') // and so what to look at
  await expect(form().getByRole('alert')).not.toContainText(WRONG)
  await expect(form().getByLabel('Name')).toHaveValue('Keyed') // still filled in, to correct
  await expect(yours()).toHaveCount(0)
  expect(mcp.refused).toBeGreaterThan(0)
  expect(onDisk()).not.toContain(WRONG)
  await shot(page(), 'mcp-own-refused')
})

test('the right key adds it, kept encrypted, and a chat uses its tool with that key', async () => {
  await form().getByLabel(/^Key/).fill(KEY)
  await form().getByRole('button', { name: 'Add server' }).click()

  await expect(yours().getByRole('switch', { name: 'Keyed' })).toHaveAttribute('aria-checked', 'true', AGENT)
  await expect(form()).toHaveCount(0) // the form is gone, and the key with it
  await expect(page().getByText(KEY)).toHaveCount(0)
  expect(onDisk()).toContain(`http://127.0.0.1:${PORT}/mcp`)
  expect(onDisk()).toContain('Bearer ${PUPPY_SERVER_KEY}')
  expect(onDisk()).not.toContain(KEY)
  await shot(page(), 'mcp-own-added')

  await page().getByRole('button', { name: 'New chat' }).click()
  await sendAndWait(page(), 'Call the secret_word tool from the keyed MCP server, then reply with exactly the word it returned and nothing else.')
  await expect(page().getByRole('log', { name: 'Conversation' }).getByText(SECRET).last()).toBeVisible()
  expect(mcp.seen.find(({ method }) => method === 'tools/call')?.authorization).toBe(`Bearer ${KEY}`) // the key really reached the server
})

test('it can be removed, and takes its key with it; the same name can then be added again', async () => {
  await page().getByRole('button', { name: 'MCP servers' }).click()
  await page().getByRole('button', { name: 'Remove Keyed' }).click()
  await expect(yours()).toHaveCount(0)
  expect(onDisk()).not.toContain('custom:keyed')

  await page().getByRole('button', { name: 'Add your own server' }).click()
  await form().getByLabel('Name').fill('Keyed')
  await form().getByLabel('Address').fill(`http://127.0.0.1:${PORT}/mcp`)
  await form().getByLabel(/^Key/).fill(KEY)
  await form().getByRole('button', { name: 'Add server' }).click()
  await expect(yours().getByRole('switch', { name: 'Keyed' })).toBeVisible(AGENT)
})
