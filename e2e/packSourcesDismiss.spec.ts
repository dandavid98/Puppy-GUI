import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { AGENT, expect, sendAndWait, shot, test, useApp, useSmallModel } from './fixtures'

// The warning on a pack's chat (some of its data servers cannot be used) can be closed. Real servers vary from day to day, so this
// pack has two saved servers at addresses no DNS knows: they are out whatever the network, and the warning is always there to close.
const PACK = 'E2E Dismiss Pack'
const DOWN = ['one', 'two'].map((word) => ({ id: `custom:down-${word}`, name: `down-${word}`, displayName: `Down ${word}`, host: `puppy-e2e-down-${word}.example.test` }))
const profile = mkdtempSync(join(tmpdir(), 'puppy-e2e-dismiss-'))
// A pack is saved among Code Puppy's own agents, in the real ~/.code_puppy, whatever the profile: take ours out again, and before,
// in case an earlier run was cut short.
const agentFile = join(homedir(), '.code_puppy', 'agents', 'e2e-dismiss-pack.json')

test.beforeAll(() => {
  rmSync(agentFile, { force: true })
  writeFileSync(
    join(profile, 'mcp-servers.json'),
    JSON.stringify(DOWN.map(({ id, name, displayName, host }) => ({ id, name, displayName, source: 'custom', type: 'http', url: `https://${host}/mcp`, headers: {}, variables: [], enabled: true }))),
  )
})
// Said to go direct, so that no proxy the system may have for such an address is involved.
const routes = JSON.stringify(Object.fromEntries(DOWN.map(({ host }) => [host, 'DIRECT'])))
const { page } = useApp({ PUPPY_DESKTOP_USER_DATA: profile, PUPPY_DESKTOP_PROXY_ROUTES: routes })
test.afterAll(() => rmSync(agentFile, { force: true }))

const banner = () => page().getByRole('alert').filter({ hasText: "can't use" })
const chats = () => page().getByRole('navigation', { name: 'Recent conversations' }).getByRole('listitem')
const startPackChat = async (message: string) => {
  await page().getByRole('button', { name: 'Packs' }).click()
  await page().getByRole('button', { name: `Start a chat in ${PACK}` }).click()
  await useSmallModel(page())
  await sendAndWait(page(), message)
}

test('the warning on a pack chat can be closed, and stays closed through another look at the servers', async () => {
  await page().getByRole('button', { name: 'Packs' }).click()
  await page().getByRole('button', { name: 'New pack' }).click()
  await page().getByLabel('Name', { exact: true }).fill(PACK)
  await page().getByLabel('What it is for').fill('A test pack whose servers are out.')
  await page().getByLabel('Instructions').fill('Answer briefly.')
  for (const { displayName } of DOWN) await page().getByRole('checkbox', { name: displayName }).check()
  await page().getByRole('button', { name: 'Save pack' }).click()
  await expect(page().getByRole('status').filter({ hasText: `Saved ${PACK}.` })).toBeVisible()

  await startPackChat('Reply with just the word hi.')
  await expect(banner()).toContainText(`${PACK} can't use any of its 2 data sources`, { timeout: 60_000 })
  await shot(page(), 'pack-banner-with-close')

  await banner().getByRole('button', { name: 'Dismiss' }).click()
  await expect(banner()).toHaveCount(0)

  // Another look at the servers (the page checks them) finds the same two out: nothing new, so it stays closed.
  await page().getByRole('button', { name: 'MCP servers' }).click()
  await expect(page().getByRole('list', { name: 'Your servers' }).getByText('Checking...')).toHaveCount(0, AGENT)
  await chats().first().getByRole('button').first().click()
  await expect(page().getByRole('log', { name: 'Conversation' })).toBeVisible()
  await expect(banner()).toHaveCount(0)
})

test('it is for that chat only: another chat in the pack shows it, and the first stays closed', async () => {
  await startPackChat('Reply with just the word hello.')
  await expect(banner()).toContainText(`${PACK} can't use any of its 2 data sources`, { timeout: 60_000 }) // not closed here: a different chat

  await chats().nth(1).getByRole('button').first().click() // the first chat again
  await expect(page().getByRole('log', { name: 'Conversation' }).getByText('Reply with just the word hi.')).toBeVisible()
  await expect(banner()).toHaveCount(0)
})
