import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, shot, test, useApp } from './fixtures'

// When dictation cannot go ahead, the person is told in plain words and gets their box back: no mic button stuck "on", no silence.
// Here the helper is pointed at a recording that is not there, which is the one failure a test can make happen on demand.
const canDictate = process.platform === 'darwin' && existsSync(join(process.cwd(), 'out/native/puppy-dictate'))
test.skip(!canDictate, 'needs macOS 26 and the Swift helper (any build makes it)')

const { page } = useApp({ PUPPY_DESKTOP_DICTATION_FILE: '/nonexistent/puppy-clip.aiff' })

test('a failed go says why, and leaves the box ready for typing', async () => {
  const box = page().getByLabel('Message Code Puppy')
  await box.fill('Keep this draft')
  await page().getByRole('button', { name: 'Dictate' }).click()

  const problem = page().getByRole('alert')
  await expect(problem).toContainText("couldn't read that audio file", { timeout: 30_000 })
  await shot(page(), 'dictation-error')
  await expect(page().getByRole('button', { name: 'Dictate' }), 'the button is back, not stuck on').toBeVisible()
  await expect(box).toBeEditable()
  await expect(box, 'what was typed is untouched').toHaveValue('Keep this draft')

  await page().getByRole('button', { name: 'Dictate' }).click() // and it can be tried again
  await expect(problem).toContainText("couldn't read that audio file")
})
