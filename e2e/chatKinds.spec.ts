import { AGENT, expect, sendAndWait, shot, test, useApp } from './fixtures'

// A plain chat, a chat started in a pack, and a chat started from an agent's card: each row in the sidebar has the icon of the page it
// came from, and the real list (not only the row shown the moment a message is sent) remembers where each began.
const { page } = useApp()
const rows = () => page().getByRole('navigation', { name: 'Recent conversations' }).getByRole('listitem')
const kindOf = (row: ReturnType<typeof rows>) => row.locator('.sr-only').first()

test('each kind of chat has its own icon in the sidebar, and it is the same icon as its page', async () => {
  await page().getByRole('button', { name: 'New chat' }).click()
  await sendAndWait(page(), 'Reply with just the word one.')

  await page().getByRole('button', { name: 'Packs' }).click()
  await page().getByRole('button', { name: 'Start a chat in Seller Insights' }).click()
  await sendAndWait(page(), 'Reply with just the word two.')

  // The agent's card only fills the box; the person is free to ask anything, so nothing here runs a real agent.
  await page().getByRole('button', { name: 'Agents' }).click()
  const card = page().getByRole('button', { name: /^Ask for / }).first()
  await expect(card).toBeVisible(AGENT)
  await card.click()
  await sendAndWait(page(), 'Reply with just the word three.')

  await expect(rows()).toHaveCount(3)
  await expect(kindOf(rows().nth(0))).toHaveText(/^Agent chat:/) // newest first
  await expect(kindOf(rows().nth(1))).toHaveText(/^Pack chat:/)
  await expect(kindOf(rows().nth(2))).toHaveText(/^Chat:/)
  await expect(rows().nth(0).getByTitle('Agent chat')).toBeVisible()
  await expect(rows().nth(1).getByTitle('Pack chat')).toBeVisible()
  await expect(rows().nth(2).getByTitle('Chat')).toBeVisible()
  await shot(page(), 'sidebar-chat-kinds')
})

test('the real saved list says where each chat began, not only the row shown when a message is sent', async () => {
  // Code Puppy gives a chat its own title once it has answered, so they are told apart by what they record, not by their words.
  const listed = await page().evaluate(() => window.puppy.listSessions())
  expect(listed).toHaveLength(3)
  const fromAgent = listed.filter((session) => session.agent)
  const inPack = listed.filter((session) => session.packId)
  const plain = listed.filter((session) => !session.agent && !session.packId)
  expect(fromAgent).toHaveLength(1)
  expect(fromAgent[0].packId).toBeNull() // began from an agent's card, not in a pack
  expect(inPack).toHaveLength(1)
  expect(inPack[0]).toMatchObject({ packId: 'seller-insights', agent: null })
  expect(plain).toHaveLength(1)
})

test('the Code tab keeps its own list: its sessions are not mixed in with the chats', async () => {
  await page().getByRole('button', { name: 'Code' }).click()
  await expect(page().getByText('No code sessions yet.')).toBeVisible()
  await expect(rows()).toHaveCount(0)
  await page().getByRole('button', { name: 'Chat', exact: true }).click()
  await expect(rows()).toHaveCount(3) // and the chats are back, each with the icon of its own kind
})
