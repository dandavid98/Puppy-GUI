import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { acpSessionDir, safeName } from '../src/main/acp/sessionStore'
import { AGENT, expect, sendAndWait, shot, test, useApp } from './fixtures'

const { page } = useApp()

const log = () => page().getByRole('log', { name: 'Conversation' })
const idle = () => expect(page().getByRole('button', { name: 'Send message' })).toBeVisible(AGENT)

/** What Code Puppy itself remembers of the (only) chat: its saved history, as text. */
async function memory(): Promise<string> {
  const [chat] = await page().evaluate(() => window.puppy.listSessions())
  return readFileSync(join(acpSessionDir(), `${safeName(chat.sessionId)}.json`), 'utf8')
}

test('a reply can be reworded, and Code Puppy remembers the new wording', async () => {
  await sendAndWait(page(), 'Reply with exactly this sentence and nothing else: The meeting is on Tuesday.')
  const reply = log().getByText('The meeting is on Tuesday.', { exact: true })
  await expect(reply).toBeVisible(AGENT)

  await reply.hover()
  await log().getByRole('button', { name: 'Edit reply' }).click()
  await page().getByRole('textbox', { name: 'Edit reply' }).fill('The meeting is on Thursday.')
  await shot(page(), 'edit-reply')
  await page().getByRole('button', { name: 'Save', exact: true }).click()

  await expect(log().getByText('The meeting is on Thursday.', { exact: true })).toBeVisible(AGENT)
  await expect(log().getByText('The meeting is on Tuesday.', { exact: true })).toHaveCount(0)
  expect(await memory()).toContain('The meeting is on Thursday.')

  await sendAndWait(page(), 'Which day did your previous reply say the meeting is on? Answer with just the day.')
  await expect(log().getByText(/^Thursday\b/i).last()).toBeVisible(AGENT) // it may add that the prompt said Tuesday: it believes it wrote the edit
})

test('a sent message can be changed: the old question and its answer are forgotten', async () => {
  const asked = log().getByText('Which day did your previous reply say the meeting is on? Answer with just the day.')
  await asked.hover()
  await log().getByRole('button', { name: 'Edit message' }).last().click()
  await expect(page().getByText('Code Puppy forgets this message and everything after it')).toBeVisible()
  await page().getByRole('textbox', { name: 'Edit message' }).fill('Reply with exactly the word banana and nothing else.')
  await page().getByRole('button', { name: 'Send', exact: true }).click()

  await expect(log().getByText('Reply with exactly the word banana and nothing else.')).toBeVisible(AGENT)
  await expect(asked).toHaveCount(0)
  await expect(log().getByText(/^banana\.?$/i).last()).toBeVisible(AGENT)
  await idle()
  const remembered = await memory()
  expect(remembered).not.toContain('Which day did your previous reply')
  expect(remembered).toContain('The meeting is on Thursday.') // what came before is kept
})

test('quick tweaks sit under the latest reply and ask for a new version', async () => {
  const tweaks = log().getByRole('group', { name: 'Change this reply' })
  await expect(tweaks).toHaveCount(1)
  await tweaks.getByRole('button', { name: 'Shorter' }).click()
  await expect(log().getByText('Make it shorter, keeping what matters. Reply with only the new version.')).toBeVisible(AGENT)
  await idle()
  await expect(tweaks).toHaveCount(1) // moved down to the new reply
})

test('the canvas: type in the draft, save it to the chat, and change just a selected part', async () => {
  await sendAndWait(page(), 'Write a two-sentence email to Sam saying the meeting moved to Thursday. Reply with only the email, no subject line.')
  await log().getByRole('button', { name: 'Open in canvas' }).last().click()
  const canvas = page().getByRole('complementary', { name: 'Canvas' })
  const draft = canvas.getByRole('textbox', { name: 'Draft', exact: true }) // (not "Ask Puppy to change the draft")
  await expect(draft).not.toHaveValue('')

  // Typed changes, saved: the chat (and Code Puppy) have the user's version.
  const original = await draft.inputValue()
  await draft.fill(`${original.trim()}\n\nP.S. Bring the slides.`)
  await canvas.getByRole('button', { name: 'Save to chat' }).click()
  await expect(log().getByText('P.S. Bring the slides.')).toBeVisible(AGENT)
  await expect(canvas.getByRole('button', { name: 'Save to chat' })).toBeHidden()
  expect(await memory()).toContain('P.S. Bring the slides.')

  // A part selected (as a person would: from the end, Shift+Left), and a change asked for just that part.
  await draft.click()
  await draft.press('Meta+ArrowDown')
  for (const _letter of 'Bring the slides.') await draft.press('Shift+ArrowLeft')
  await expect(canvas.getByText('Selected: “Bring the slides.”')).toBeVisible()
  await canvas.getByRole('textbox', { name: 'Ask Puppy to change the draft' }).fill('Ask him to bring the budget sheet too')
  await canvas.getByRole('button', { name: 'Ask Puppy' }).click()
  await expect(canvas.getByRole('status')).toHaveText(/rewriting/)
  await expect(draft).toHaveValue(/budget/i, AGENT)
  await expect(canvas.getByRole('status')).toBeHidden()

  // The chat shows the request compactly: what was asked, the part, and the draft folded away. No raw tags.
  await expect(log().getByText('Ask him to bring the budget sheet too')).toBeVisible()
  await expect(log().getByText(/^Canvas draft · \d+ words$/)).toBeVisible()
  await expect(log().getByText('<draft>')).toHaveCount(0)
  await shot(page(), 'canvas')
})
