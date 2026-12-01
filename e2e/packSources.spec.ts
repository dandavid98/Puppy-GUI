import { expect, sendAndWait, shot, test, useApp } from './fixtures'

// What a pack's chat really has to work with. The data servers are real and so is this Mac's sign-in, so what is true today varies:
// these checks hold whichever way it is. (Nothing here presses "Sign in": that opens a real browser sign-in.)
const { page } = useApp()

const STANDINGS = ['Reachable', 'Runs on this Mac', 'Sign in needed', 'Needs setup', 'Address not found', 'Offline: nothing answers', "Doesn't answer"]
const USABLE = ['Reachable', 'Runs on this Mac']
const servers = () => page().getByRole('list', { name: 'Your servers' }).getByRole('listitem')
const banner = () => page().getByRole('alert').filter({ hasText: "can't use" })

/** Each saved server's name and how it says it stands, once every one has finished being checked. */
async function standings(): Promise<{ name: string; standing: string; text: string }[]> {
  await page().getByRole('button', { name: 'MCP servers' }).click()
  await expect(servers().first()).toBeVisible()
  await expect(servers().getByText('Checking...')).toHaveCount(0, { timeout: 60_000 })
  return Promise.all(
    (await servers().all()).map(async (row) => {
      const text = await row.innerText()
      return { name: text.split('\n')[0], standing: STANDINGS.find((label) => text.includes(label)) ?? '?', text }
    }),
  )
}

test('starting a pack chat saves its servers, and the servers page says what they are for and how each stands', async () => {
  await page().getByRole('button', { name: 'Packs' }).click()
  await page().getByRole('button', { name: 'Start a chat in Seller Insights' }).click()
  await sendAndWait(page(), 'Reply with just the word hi.')

  const rows = await standings()
  expect(rows.length).toBeGreaterThanOrEqual(8)
  for (const row of rows) {
    expect(row.standing, `${row.name} says how it stands`).not.toBe('?')
    expect(row.text, `${row.name} says what it is for`).toContain('Added for Seller Insights')
    expect(row.text).toContain('only Seller Insights chats get it') // off, as it is saved: and what that means
  }
  await expect(banner()).toHaveCount(0) // the warning is for the chat, not for this page
  await shot(page(), 'mcp-pack-servers')
})

test('the pack chat says so when it cannot use some of its servers, and says nothing when it can use them all', async () => {
  const rows = await standings()
  const out = rows.filter((row) => !USABLE.includes(row.standing))

  await page().getByRole('navigation', { name: 'Recent conversations' }).getByRole('listitem').first().getByRole('button').first().click()
  if (out.length) {
    await expect(banner()).toBeVisible({ timeout: 60_000 })
    await expect(banner()).toContainText(`Seller Insights can't use ${out.length === rows.length ? `any of its ${rows.length}` : `${out.length} of its ${rows.length}`} data sources`)
    for (const row of out) await expect(banner()).toContainText(row.name)
    if (out.some((row) => row.standing === 'Sign in needed')) await expect(banner().getByRole('button', { name: 'Sign in' })).toBeVisible()
    await expect(banner().getByRole('button', { name: 'Check servers again' })).toBeVisible()
  } else {
    await expect(page().getByRole('log', { name: 'Conversation' })).toBeVisible()
    await expect(page().getByRole('status').filter({ hasText: 'can be reached now' })).toHaveCount(0) // it began with everything, so nothing to start over for
  }
  await shot(page(), 'pack-chat-sources')

  // Only in that conversation: gone from the other pages, and back when the chat is.
  await page().getByRole('button', { name: 'MCP servers' }).click()
  await expect(banner()).toHaveCount(0)
  await page().getByRole('button', { name: 'Settings' }).click()
  await expect(banner()).toHaveCount(0)
  await page().keyboard.press('Escape') // out of Settings
})

test('a plain chat has no such warning', async () => {
  await page().getByRole('button', { name: 'New chat' }).click()
  await sendAndWait(page(), 'Reply with just the word hello.')
  await expect(banner()).toHaveCount(0)
})
