import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, shot, test, useApp } from './fixtures'

// The mic button, end to end, except the microphone itself: nobody can speak in a test, and macOS asks its own permission
// question for a real one. So the Swift helper is given a recording (made here by macOS's own `say`) and, like a person who
// has said their piece and not yet clicked stop, waits to be stopped. Everything else is the real thing: the helper, Apple's
// speech engine, the main process, the page.
const HELPER = join(process.cwd(), 'out/native/puppy-dictate')
const CLIP = join(tmpdir(), 'puppy-e2e-dictation.aiff')
const SAID = 'Please summarize the quarterly revenue report and email it to Sam by Friday'

const canDictate = process.platform === 'darwin' && existsSync(HELPER)
if (canDictate) execFileSync('say', ['-o', CLIP, `${SAID}.`])
test.skip(!canDictate, 'needs macOS 26 and the Swift helper (any build makes it)')

const { page } = useApp({ PUPPY_DESKTOP_DICTATION_FILE: CLIP })

const box = () => page().getByLabel('Message Code Puppy')
const dictate = () => page().getByRole('button', { name: 'Dictate' })
const stopDictating = () => page().getByRole('button', { name: 'Stop dictating' })

test('dictating fills the box with what is said, as it is heard, and clicking again goes back to typing', async () => {
  await box().fill('Note:')
  await dictate().click()

  await expect(box()).toHaveValue(new RegExp(`^Note: ${SAID}`, 'i'), { timeout: 30_000 })
  await expect(page().getByText(/Listening/)).toBeVisible()
  await expect(box(), 'the box is for reading while it fills').not.toBeEditable()
  await expect(page().getByRole('button', { name: 'Send message' }), 'half a sentence is not sent by accident').toBeDisabled()
  await shot(page(), 'dictation-listening')

  await stopDictating().click()
  await expect(dictate()).toBeVisible()
  await expect(box()).toBeEditable()
  await expect(box()).toBeFocused()
  await expect(box()).toHaveValue(new RegExp(`^Note: ${SAID}\\.?$`, 'i')) // the same words, now final
  await expect(page().getByRole('alert')).toHaveCount(0)
})

test('the words go in where the caret is, not just at the end', async () => {
  await box().fill('Send to Sam please')
  await box().evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(4, 4)) // after "Send"
  await dictate().click()
  await expect(box()).toHaveValue(new RegExp(`^Send ${SAID}\\.? to Sam please$`, 'i'), { timeout: 30_000 })
  await stopDictating().click()
  await expect(dictate()).toBeVisible()
  await expect(box()).toHaveValue(new RegExp(`^Send ${SAID}\\.? to Sam please$`, 'i'))
})
