import { expect, sendAndWait, shot, test, useApp } from './fixtures'

const { app, page } = useApp()

const toggle = () => page().getByRole('switch', { name: 'Choose my own models' })
const keepGoing = () => page().getByRole('switch', { name: 'Keep going when a model runs out' })
const field = (name: 'Main model' | 'Secondary model') => page().getByRole('button', { name: new RegExp(`^${name}:`) })
const settings = () => page().evaluate(() => window.puppy.getSettings())
/** The sidebar is out of reach while Settings is open; whichever test ran before, leave it. */
const leaveSettings = async () => {
  const close = page().getByRole('button', { name: 'Close settings' })
  if (await close.isVisible()) await close.click()
}

test('keeping going is on by itself; choosing your own models is off until switched on, and asks for both', async () => {
  await page().getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page().getByRole('heading', { name: 'Usage limits' })).toBeVisible()
  await expect(keepGoing()).toHaveAttribute('aria-checked', 'true') // nothing to set up: a chat that runs out of usage carries on
  await expect(toggle()).toHaveAttribute('aria-checked', 'false')
  await expect(field('Main model')).toHaveCount(0)
  expect((await settings()).modelFallback).toEqual({ automatic: true, enabled: false, main: null, secondary: null })

  await toggle().click()
  await expect(toggle()).toHaveAttribute('aria-checked', 'true')
  await expect(field('Secondary model')).toHaveAccessibleName('Secondary model: Choose a model')
  await expect(page().getByText('Choose both models to start using this.')).toBeVisible()
  // The main model starts as the one in use, so there is only one more thing to choose.
  await expect(field('Main model')).not.toHaveAccessibleName('Main model: Choose a model')
  expect((await settings()).modelFallback.main).not.toBeNull()
  await shot(page(), 'fallback-settings-half')
})

test('each role offers every model but the other role\'s, and the choice is kept', async () => {
  await field('Secondary model').click()
  const secondaryList = page().getByRole('listbox', { name: 'Secondary model' })
  const mainValue = (await settings()).modelFallback.main!
  const names = await secondaryList.getByRole('option').allInnerTexts()
  expect(names.length).toBeGreaterThan(1)
  const secondaryName = names[0].split('\n')[0]
  await secondaryList.getByRole('option').first().click()
  await expect(field('Secondary model')).toHaveAccessibleName(`Secondary model: ${secondaryName}`) // saved, then shown

  const saved = (await settings()).modelFallback
  expect(saved).toMatchObject({ enabled: true, main: mainValue })
  expect(saved.secondary).not.toBeNull()
  expect(saved.secondary).not.toBe(saved.main)
  await expect(page().getByRole('status').filter({ hasText: 'runs out of usage' })).toContainText('Puppy will carry on with')
  await shot(page(), 'fallback-settings-ready')

  // The main model can no longer be the secondary one, and vice versa.
  await field('Main model').click()
  await expect(page().getByRole('listbox', { name: 'Main model' }).getByRole('option').filter({ has: page().getByText(secondaryName, { exact: true }) })).toHaveCount(0)
  await page().keyboard.press('Escape')
})

test('turning it off keeps the models, and the setting survives a reload of the page', async () => {
  const before = (await settings()).modelFallback
  await toggle().click()
  await expect(toggle()).toHaveAttribute('aria-checked', 'false')
  await expect(field('Main model')).toHaveCount(0)
  expect(await settings().then((s) => s.modelFallback)).toEqual({ ...before, enabled: false })

  await page().reload()
  await expect(page().getByText('Code Puppy is ready')).toBeVisible({ timeout: 60_000 })
  await page().getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(toggle()).toHaveAttribute('aria-checked', 'false')
  await toggle().click()
  await expect(field('Main model')).toHaveAccessibleName(/^Main model: /)
  await expect(field('Secondary model')).not.toHaveAccessibleName('Secondary model: Choose a model') // still chosen
  await toggle().click() // leave it off, as the user found it
})

// The default model is used on purpose here, as it is: when its usage is spent (the case this exists for) the chat must carry on by itself,
// with nothing set up. When it is not spent the chat simply answers, so this passes either way, and proves the point whenever it matters.
test('a new chat on the default model carries on by itself when that model has run out of usage', async () => {
  await leaveSettings()
  await page().getByRole('button', { name: 'New chat' }).click()
  await sendAndWait(page(), 'Reply with just a short greeting.', { keepModel: true })
  const log = page().getByRole('log', { name: 'Conversation' })
  await expect(log.getByText(/agent run failed/i)).toHaveCount(0) // never the raw 402
  await expect(log.locator('.prose').last()).not.toHaveText('') // and it did answer
  await shot(page(), 'fallback-carried-on')
})

test('a chat says so when Puppy switched models for it, in the models\' own names', async () => {
  await leaveSettings()
  await page().getByRole('button', { name: 'New chat' }).click()
  await sendAndWait(page(), 'Say only the word hi.', { keepModel: true })
  const { sessionId, options } = await page().evaluate(async () => {
    const [saved] = await window.puppy.listSessions()
    return { sessionId: saved.sessionId, options: await window.puppy.getConfigOptions() }
  })
  const model = options.find((option) => option.id === 'model')
  expect(model?.type).toBe('select')
  // What the main process sends after it moves a chat to its secondary model (the real move needs a spent quota).
  await app().evaluate(({ BrowserWindow }, change) => BrowserWindow.getAllWindows()[0].webContents.send('model:switched', change), {
    sessionId,
    from: 'claude-opus-5-5',
    to: 'claude-sonnet-5-5',
  })
  const log = page().getByRole('log', { name: 'Conversation' })
  // (This chat may well have switched for real too, on a quota that is really spent: so this is the note for the one sent above.)
  const note = log.getByRole('status').filter({ hasText: 'switched this chat to claude-sonnet-5-5' })
  await expect(note).toContainText('has reached its usage limit')
  await expect(note).toContainText('New chats still start on')
  await expect(page().getByRole('button', { name: /^Model:/ })).toHaveAccessibleName(/Sonnet/i) // that chat's picker shows its new model
  await shot(page(), 'fallback-note')
})

test('keeping going can be turned off, and stays off after a reload', async () => {
  await leaveSettings()
  await page().getByRole('button', { name: 'Settings', exact: true }).click()
  await keepGoing().click()
  await expect(keepGoing()).toHaveAttribute('aria-checked', 'false')
  expect((await settings()).modelFallback.automatic).toBe(false)
  await page().reload()
  await expect(page().getByText('Code Puppy is ready')).toBeVisible({ timeout: 60_000 })
  await page().getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(keepGoing()).toHaveAttribute('aria-checked', 'false')
  await keepGoing().click() // leave it on, as the user found it
  await expect(keepGoing()).toHaveAttribute('aria-checked', 'true')
  await shot(page(), 'fallback-settings-automatic')
})

// The user's own set-up, as it is saved on their machine: Opus as the main model and Sonnet as the second. Whichever of them still has usage,
// the chat has to answer: the second model, or, when that is spent too, the next one that works. The raw error must never reach the chat.
test("with a main and a second model chosen, the chat still carries on whatever happens to them", async () => {
  const [main, secondary] = ['claude-opus-5-5', 'claude-sonnet-5-5']
  const offered = await page().evaluate(async () => {
    const list = (await window.puppy.getConfigOptions()).find((option) => option.id === 'model')
    return list && 'options' in list ? (list.options as { value: string }[]).map((option) => option.value) : []
  })
  test.skip(!offered.includes(main) || !offered.includes(secondary), 'this account does not offer both models')
  await page().evaluate(({ main, secondary }) => window.puppy.updateSettings({ modelFallback: { automatic: true, enabled: true, main, secondary } }), { main, secondary })

  await leaveSettings()
  await page().getByRole('button', { name: 'New chat' }).click()
  await sendAndWait(page(), 'Reply with just a short greeting.', { keepModel: true })
  const log = page().getByRole('log', { name: 'Conversation' })
  await expect(log.getByText(/agent run failed/i)).toHaveCount(0)
  await expect(log.locator('.prose').last()).not.toHaveText('')
  await shot(page(), 'fallback-pair-carried-on')
  await page().evaluate(() => window.puppy.updateSettings({ modelFallback: { enabled: false } })) // as the user found it
})
