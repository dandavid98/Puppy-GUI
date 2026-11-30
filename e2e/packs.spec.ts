import { existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { AGENT, expect, shot, test, useApp, useSmallModel } from './fixtures'

const { page } = useApp()
const ID = 'e2e-pineapple-pack'
const agentFile = join(homedir(), '.code_puppy', 'agents', `${ID}.json`)
const log = () => page().getByRole('log', { name: 'Conversation' })

// This spec makes a real Code Puppy agent file; never leave it behind, whatever failed.
test.afterAll(() => rmSync(agentFile, { force: true }))

test('the Seller Insights pack comes with Puppy, and starts a chat in the pack', async () => {
  await page().getByRole('button', { name: 'Packs' }).click()
  const card = page().getByRole('list', { name: 'Your packs' }).getByRole('listitem').filter({ hasText: 'Seller Insights' })
  await expect(card).toContainText('Comes with Puppy')
  await expect(card).toContainText('/seller-snapshot')
  await expect(card.getByRole('button', { name: 'Remove Seller Insights' })).toHaveCount(0) // a built-in one cannot be removed
  await shot(page(), 'packs-page')

  await card.getByRole('button', { name: 'Start a chat in Seller Insights' }).click()
  await expect(page().getByText('What does GMV mean here, and where does it come from?')).toBeVisible() // the pack's own starters
  await page().getByLabel('Message Code Puppy').fill('/seller')
  await expect(page().getByRole('listbox', { name: 'Commands' }).getByText('/seller-snapshot')).toBeVisible()
  await shot(page(), 'pack-home')
  await page().getByLabel('Message Code Puppy').fill('')
})

test('a pack made here shapes its chats: its rules are followed, and its shortcut sends its prompt', async () => {
  await page().getByRole('button', { name: 'Packs' }).click()
  await page().getByRole('button', { name: 'New pack' }).click()
  await page().getByLabel('Name', { exact: true }).fill('E2E Pineapple Pack')
  await expect(page().getByText(ID)).toBeVisible() // the id it will have
  await page().getByLabel('What it is for').fill('A test pack.')
  await page().getByLabel('Instructions').fill('Rule: end every single reply with the word PINEAPPLE in capital letters, on its own line.')
  await page().getByRole('button', { name: 'Add a shortcut' }).click()
  await page().getByLabel('Shortcut 1 name').fill('echo')
  await page().getByLabel('Shortcut 1 prompt').fill('Say the word {input}.')
  await page().getByRole('button', { name: 'Save pack' }).click()
  await expect(page().getByRole('status').filter({ hasText: 'Saved E2E Pineapple Pack.' })).toBeVisible()

  // It is a real Code Puppy agent file now, so it works in the terminal and can be shared as it is.
  expect(existsSync(agentFile)).toBe(true)
  expect(readFileSync(agentFile, 'utf8')).toContain('puppy-pack')

  await page().getByRole('button', { name: 'Start a chat in E2E Pineapple Pack' }).click()
  await useSmallModel(page()) // the big model's quota is shared with real work
  await page().getByLabel('Message Code Puppy').fill('/echo kiwi')
  await page().keyboard.press('Enter')
  // The shortcut was expanded into its prompt before it was sent.
  await expect(log().getByText('Say the word kiwi.')).toBeVisible(AGENT)
  await expect(page().getByRole('button', { name: 'Send message' })).toBeVisible(AGENT)
  await expect(log().getByText(/PINEAPPLE/)).toBeVisible() // the pack's rule reached Code Puppy
  await shot(page(), 'pack-chat')
})

test('a pack chat reopens in its pack, and removing the pack keeps its chats', async () => {
  const [chat] = await page().evaluate(() => window.puppy.listSessions())
  expect(chat.packId).toBe(ID)
  await page().getByRole('button', { name: 'Packs' }).click()
  await page().getByRole('button', { name: 'Remove E2E Pineapple Pack' }).click()
  await page().getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page().getByRole('listitem').filter({ hasText: 'E2E Pineapple Pack' })).toHaveCount(0)
  expect(existsSync(agentFile)).toBe(false)
  expect(await page().evaluate(() => window.puppy.listSessions())).toHaveLength(1)
})

// Nothing below may publish anything: the marketplace is real, and a signed-in test run would share a pack with real people.
test('sharing asks who it is for, and will not go ahead until that is clear', async () => {
  await page().getByRole('button', { name: 'Packs' }).click()
  await page().getByRole('button', { name: 'Share Seller Insights' }).click()
  const dialog = page().getByRole('dialog', { name: 'Share Seller Insights' })
  const share = dialog.getByRole('button', { name: 'Share', exact: true })
  await expect(dialog.getByRole('radio', { name: /^My team/ })).toBeChecked() // the narrowest way to share that still reaches teammates
  await expect(share).toBeDisabled() // a team needs its AD group named
  await dialog.getByLabel('AD group', { exact: true }).fill('bad;group')
  await expect(dialog.getByRole('alert')).toContainText('letters, numbers, spaces and these marks')
  await expect(dialog.getByRole('radio', { name: /^My team/ })).not.toHaveCSS('accent-color', 'auto') // the app's amber, not the browser's blue
  await expect(share).toBeDisabled()
  await shot(page(), 'pack-share')
  await dialog.getByRole('radio', { name: /^Only me\b/ }).check()
  await expect(dialog.getByLabel('AD group', { exact: true })).toHaveCount(0)
  await expect(share).toBeEnabled()
  await dialog.getByRole('radio', { name: /Everyone at Walmart/ }).check()
  await expect(share).toBeEnabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click() // never press Share here
  await expect(dialog).toBeHidden()
})

test('finding packs asks for the marketplace sign-in when there is none, in place', async () => {
  await page().getByRole('button', { name: 'Packs' }).click()
  await page().getByRole('button', { name: 'Search', exact: true }).click()
  // Signed in, the search answers (with packs, or none); not signed in, it offers the sign-in right here.
  await expect(page().getByRole('button', { name: 'Sign in' }).or(page().getByRole('list', { name: 'Shared packs' })).or(page().getByText('No shared packs found.'))).toBeVisible(AGENT)
})
