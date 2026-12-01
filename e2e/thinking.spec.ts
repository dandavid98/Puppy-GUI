import { expect, sendAndWait, shot, test, useApp } from './fixtures'

const { page } = useApp()
const log = () => page().getByRole('log', { name: 'Conversation' })
const TASK = 'Use your tools: run the shell command `echo hello from puppy`, then tell me in one sentence what happened.'
const shellCard = () => log().locator('details', { has: page().locator('summary', { hasText: 'agent_run_shell_command' }) })

test('thinking mode is off by default: the work is there, folded away', async () => {
  await sendAndWait(page(), TASK)
  await expect(shellCard(), 'the command Code Puppy ran is shown as a card').toHaveCount(1)
  await expect(shellCard()).not.toHaveAttribute('open', '')
  const ran = shellCard().getByText('$ echo hello from puppy')
  await expect(ran, 'what it ran is in the card').toHaveCount(1)
  await expect(ran, 'but folded away until opened').toBeHidden()
  await shot(page(), 'thinking-off')
})

test('switched on in Settings, new chats show each step opened up: what it ran, and what came back', async () => {
  await page().getByRole('button', { name: 'Settings', exact: true }).click()
  await page().getByRole('switch', { name: "Show Code Puppy's work" }).click()
  await page().keyboard.press('Escape')
  await page().getByRole('button', { name: 'New chat' }).click()
  await sendAndWait(page(), TASK)

  await expect(shellCard(), 'the command is a card again').toHaveCount(1)
  await expect(shellCard()).toHaveAttribute('open', '')
  await expect(shellCard().getByText('$ echo hello from puppy'), 'what it ran').toBeVisible()
  await expect(shellCard().getByText(/^output$/i), 'the result has its own heading').toBeVisible() // shown in capitals by styling only
  await expect(shellCard().getByText(/stdout='hello from puppy'/), 'what came back').toBeVisible()
  await shot(page(), 'thinking-on')

  // And it can be turned off again: the next chat folds them away.
  await page().getByRole('button', { name: 'Settings', exact: true }).click()
  await page().getByRole('switch', { name: "Show Code Puppy's work" }).click()
  await page().keyboard.press('Escape')
})
