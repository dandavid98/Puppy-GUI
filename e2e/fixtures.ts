import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'

export { expect, test }

/** For anything that waits on code-puppy itself (boot, a model turn). */
export const AGENT = { timeout: 180_000 }

export const shot = (page: Page, name: string) => page.screenshot({ path: join('test-results', `${name}.png`) })

/**
 * The installed app is tested with the environment Finder gives it: no shell profile, so no SSL_CERT_FILE,
 * proxies or PATH. (Inheriting ours once hid a bug where quota only worked when launched from a terminal.)
 */
const finderEnv = (): Record<string, string> => ({
  HOME: process.env.HOME ?? '',
  USER: process.env.USER ?? '',
  TMPDIR: process.env.TMPDIR ?? '/tmp',
  PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
})

/** A variable given as undefined is taken out of the environment, so a test is not decided by the shell it was started from. */
function withoutUnset(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined))
}

/**
 * Launch the built app against a fresh, throwaway profile (so tests never see
 * real chats) and wait until code-puppy is connected. One app per spec file:
 * booting code-puppy is the slow part.
 */
export function useApp(
  extraEnv: Record<string, string | undefined> = {},
  /** Chromium switches, before the app's own arguments. */
  { switches = [] }: { switches?: string[] } = {},
): { app: () => ElectronApplication; page: () => Page } {
  let app: ElectronApplication
  let page: Page

  test.describe.configure({ mode: 'serial' })
  test.beforeAll(async () => {
    // PUPPY_APP=/path/to/Puppy.app/Contents/MacOS/Puppy tests the installed app instead of the dev build.
    const target = process.env.PUPPY_APP ? { executablePath: process.env.PUPPY_APP, args: switches } : { args: [...switches, '.'] }
    app = await electron.launch({
      ...target,
      colorScheme: null, // Playwright pins "light" by default, which would mask the app's own theme switching
      env: withoutUnset({ ...(process.env.PUPPY_APP ? finderEnv() : process.env), PUPPY_DESKTOP_USER_DATA: mkdtempSync(join(tmpdir(), 'puppy-e2e-')), ...extraEnv }),
    })
    page = await app.firstWindow()
    await expect(page.getByText('Code Puppy is ready')).toBeVisible(AGENT)
    await page.getByLabel('Message Code Puppy').fill('') // the window may have caught stray keystrokes
  })
  test.afterAll(async () => {
    // Leave no test sessions behind in code-puppy's shared session store.
    await page
      ?.evaluate(async () => {
        for (const session of await window.puppy.listSessions()) await window.puppy.deleteSession(session.sessionId)
      })
      .catch(() => undefined)
    await app?.close()
  })
  return { app: () => app, page: () => page }
}

/**
 * Real prompts spend real model quota, and the default model (the user's own Code Puppy setting, shared with their terminal)
 * is often a large one whose quota is the first to run out. So a new chat starts on a small model, chosen for that chat only
 * through the home screen's picker: the default itself is never touched. The picker shows what each model costs; a "free"
 * one is chosen (Haiku if there is one, or PUPPY_E2E_MODEL: the exact name of any model). It then checks the picker really
 * changed: a chat that quietly ran on the big model failed with a quota error that looked like a bug in the feature under
 * test. Does nothing in a chat that exists already.
 */
export async function useSmallModel(page: Page): Promise<string | null> {
  if (await page.getByRole('log', { name: 'Conversation' }).count()) return null
  const picker = page.getByRole('button', { name: /^Model:/ })
  await expect(picker).toBeVisible(AGENT) // the model list arrives a moment after boot: skipping here ran chats on the big model
  await picker.click()
  const options = page.getByRole('listbox', { name: 'Model' }).getByRole('option')
  const wanted = process.env.PUPPY_E2E_MODEL
  const freeModels = async () =>
    (await options.allInnerTexts()).map((text) => text.split('\n').map((part) => part.trim())).filter(([, cost]) => cost === 'free').map(([name]) => name)
  // What each model costs is read a moment after boot, so the first spec to run may see the menu before it says which are free.
  if (!wanted) await expect.poll(async () => (await freeModels()).length, AGENT).toBeGreaterThan(0)
  const free = await freeModels()
  const name = wanted ?? free.find((candidate) => /haiku/i.test(candidate)) ?? free[0]
  if (!name) throw new Error('No free model in the model menu; set PUPPY_E2E_MODEL to the model these tests may use.')
  await options.filter({ has: page.getByText(name, { exact: true }) }).first().click()
  await expect(picker).toHaveAccessibleName(`Model: ${name}`)
  return name
}

/**
 * Send a message from whichever composer is on screen and wait for the turn to end. A new chat starts on a small
 * model (see useSmallModel); `keepModel` is for specs that choose a chat's model themselves.
 */
export async function sendAndWait(page: Page, text: string, { keepModel = false } = {}): Promise<void> {
  if (!keepModel) await useSmallModel(page)
  await page.getByLabel('Message Code Puppy').fill(text)
  await page.keyboard.press('Enter')
  const log = page.getByRole('log', { name: 'Conversation' })
  await expect(log.getByText(text)).toBeVisible(AGENT)
  await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible(AGENT)
}

export const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Recent conversations' })
