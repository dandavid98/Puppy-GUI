import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AGENT, expect, shot, test, useApp, useSmallModel } from './fixtures'

// Any file can be dropped in. One that cannot be sent as text or a picture (a workbook, a deck) stays where it is, and Code Puppy is
// told where, then opens it as it would in the terminal. Files are copied somewhere that is not the project, to show that anywhere will do.
const { page } = useApp()
const folder = mkdtempSync(join(tmpdir(), 'puppy-attach-'))
const fixture = (name: string) => {
  copyFileSync(join(process.cwd(), 'e2e/fixtures', name), join(folder, name))
  return join(folder, name)
}
const chips = () => page().getByLabel('Attachments')
const log = () => page().getByRole('log', { name: 'Conversation' })

test.afterAll(() => rmSync(folder, { recursive: true, force: true }))

test('a workbook and a deck can be dropped in, and Puppy opens both to answer', async () => {
  await useSmallModel(page())
  await page().locator('input[type=file]').setInputFiles([fixture('Q3 sales.xlsx'), fixture('launch plan.pptx')])

  await expect(chips().getByText('Q3 sales.xlsx')).toBeVisible()
  await expect(chips().getByText(/^Excel workbook · \d/)).toBeVisible()
  await expect(chips().getByText('launch plan.pptx')).toBeVisible()
  await expect(chips().getByText(/^PowerPoint presentation · \d/)).toBeVisible()
  await shot(page(), 'attach-two-files')

  // Neither fact is in the question: the code word is on the workbook's second sheet, the date is inside a slide.
  await page().getByLabel('Message Code Puppy').fill('Open both attached files. What is the code word on the Notes sheet of the workbook, and what is the launch date in the deck? Answer as: word; date')
  await page().keyboard.press('Enter')
  const reply = log().locator('.prose').last()
  await expect(reply).toContainText('ZEBRA-42', AGENT)
  await expect(reply).toContainText('March 14', AGENT)
  await expect(log().getByLabel('Attachments')).toHaveCount(1) // the files are shown with the message that was sent...
  await expect(chips()).toHaveCount(1) // ...and that is the only list: the box is clear again
  await expect(log().getByText('Excel workbook · ')).toBeVisible()
  await shot(page(), 'attach-two-files-answered')
})

test('a file that was moved or deleted before sending is named at once, not left for Code Puppy to fail on', async () => {
  await page().getByRole('button', { name: 'New chat' }).click()
  const path = fixture('Q3 sales.xlsx')
  await page().locator('input[type=file]').setInputFiles(path)
  await expect(chips().getByText('Q3 sales.xlsx')).toBeVisible()
  rmSync(path)
  await page().getByLabel('Message Code Puppy').fill('What is in it?')
  await page().keyboard.press('Enter')
  await expect(log().getByText("Q3 sales.xlsx can't be found any more: it was moved or deleted. Attach it again.")).toBeVisible(AGENT)
})

test('a file with no place on this Mac (one pasted in) is turned away in plain words, and the box keeps what was typed', async () => {
  await page().getByRole('button', { name: 'New chat' }).click()
  const box = page().getByLabel('Message Code Puppy')
  await box.fill('please read this')
  // A drop from Finder carries each file's place; one made in the page, like a pasted file, does not.
  await page().evaluate(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([new Uint8Array(100)], 'memo.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
    document.querySelector('textarea')!.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }))
  })
  await expect(page().getByText(/memo\.docx can't be attached from here/)).toBeVisible()
  await expect(chips()).toHaveCount(0)
  await expect(box).toHaveValue('please read this')
})
