import { AGENT, expect, sendAndWait, shot, test, useApp, useSmallModel } from './fixtures'

const { page } = useApp()
const row = () => page().getByRole('navigation', { name: 'Recent conversations' }).getByRole('listitem').first()
const animationOf = (dot: ReturnType<typeof row>) => dot.evaluate((el) => getComputedStyle(el).animationName)

test('a chat shows three floating dots while it works, and one dot once it finished where nobody saw', async () => {
  await useSmallModel(page())
  await page().getByLabel('Message Code Puppy').fill('Write a story of about 250 words about a pineapple that learns to swim.')
  await page().keyboard.press('Enter')

  const working = row().locator('[data-mark="working"]')
  await expect(working).toBeVisible()
  await expect(working.locator('span')).toHaveCount(3)
  await expect(row()).toContainText('(working)') // said aloud too, not only drawn
  expect(await animationOf(working.locator('span').first())).toBe('dot-float') // they really float
  await shot(page(), 'chat-working-dots')

  await page().emulateMedia({ reducedMotion: 'reduce' })
  expect(await animationOf(working.locator('span').first())).toBe('none') // and hold still for people who ask
  await page().emulateMedia({ reducedMotion: null })

  // Look away (a page covers the chat) while it finishes.
  await page().getByRole('button', { name: 'MCP servers' }).click()
  const done = row().locator('[data-mark="done"]')
  await expect(done).toBeVisible(AGENT)
  await expect(row().locator('[data-mark="working"]')).toHaveCount(0)
  await expect(row()).toContainText('(finished, not opened yet)')
  await shot(page(), 'chat-finished-dot')

  // Opening it clears the dot.
  await row().getByRole('button').first().click()
  await expect(row().locator('[data-mark]')).toHaveCount(0)
})

test('a reply you watched arrive leaves no dot', async () => {
  await page().bringToFront()
  test.skip(!(await page().evaluate(() => document.hasFocus())), 'this window is not in the foreground, so the reply would not count as watched')
  await page().getByRole('button', { name: 'New chat' }).click()
  await sendAndWait(page(), 'Reply with just the word hello.')
  await expect(row().locator('[data-mark]')).toHaveCount(0)
})
