import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { AGENT, expect, shot, test, useApp, useSmallModel } from './fixtures'

const { page } = useApp()
const TEMPLATE = join(homedir(), 'Desktop', 'Walmart_Default.pptx')
const OUT = join(homedir(), 'Documents', 'Office Pro')
const hadFolder = existsSync(OUT)
const before = new Set(hadFolder ? readdirSync(OUT) : [])
const home = () => new Set(readdirSync(homedir()))
const homeBefore = home()
const made = () => (existsSync(OUT) ? readdirSync(OUT).filter((name) => !before.has(name)) : [])

// A real deck gets made on this Mac: take away exactly what this run made, whatever failed.
test.afterAll(() => {
  if (process.env.PUPPY_E2E_KEEP) return // to look at what was made
  for (const name of made()) rmSync(join(OUT, name), { force: true, recursive: true })
  if (!hadFolder && existsSync(OUT) && !readdirSync(OUT).length) rmSync(OUT, { recursive: true })
})

/** What a deck really contains, read back from the file with python-pptx (the same way a user's PowerPoint would see it). */
const FACTS = `
import json, sys
from pptx import Presentation
def facts(path):
    prs = Presentation(path)
    slides = []
    for s in prs.slides:
        texts = [sh.text_frame.text for sh in s.shapes if sh.has_text_frame]
        charts = []
        for sh in s.shapes:
            if sh.has_chart:
                c = sh.chart
                title = c.chart_title.text_frame.text if c.has_title else ''
                axis = c.value_axis.axis_title.text_frame.text if c.value_axis.has_title else ''
                charts.append({'title': title, 'axis': axis, 'values': [list(p.values) for p in c.plots[0].series]})
        pictures = [[round(sh.left / 914400, 2), round(sh.top / 914400, 2)] for sh in s.shapes if sh.shape_type == 13]
        lowest = max([round((sh.top + sh.height) / 914400, 2) for sh in s.shapes if not sh.is_placeholder and sh.shape_type != 13] or [0])
        slides.append({'layout': s.slide_layout.name, 'texts': texts, 'charts': charts, 'pictures': pictures, 'lowest': lowest})
    return slides
print(json.dumps({'deck': facts(sys.argv[1]), 'template': facts(sys.argv[2])}))
`
const readDeck = (file: string) =>
  JSON.parse(
    execFileSync('uv', ['run', '--quiet', '--with', 'python-pptx', '--index-url', 'https://pypi.ci.artifacts.walmart.com/artifactory/api/pypi/external-pypi/simple', '--allow-insecure-host', 'pypi.ci.artifacts.walmart.com', 'python', '-c', FACTS, file, TEMPLATE], { encoding: 'utf8' }),
  ) as { deck: Deck; template: Deck }
type Deck = { layout: string; texts: string[]; charts: { title: string; axis: string; values: number[][] }[]; pictures: number[][]; lowest: number }[]

test.skip(!existsSync(TEMPLATE), 'needs the Walmart_Default template on the Desktop')

/** A new chat in the Office Pro pack on Full access (so the turn does not stop to ask), the shortcut sent, and the turn waited for. */
async function runShortcut(shortcut: string, expanded: RegExp, shotName: string): Promise<void> {
  await page().getByRole('button', { name: 'Packs' }).click()
  const card = page().getByRole('list', { name: 'Your packs' }).getByRole('listitem').filter({ hasText: 'Office Pro' })
  await card.getByRole('button', { name: 'Start a chat in Office Pro' }).click()
  await useSmallModel(page())
  await page().getByRole('button', { name: /^Permissions:/ }).click()
  await page().getByRole('option', { name: /Full access/ }).click()
  await page().getByLabel('Message Code Puppy').fill(shortcut)
  await page().keyboard.press('Enter')
  // The home screen shows the send button too, so first wait for the chat to start: the shortcut's expanded prompt in the log.
  await expect(page().getByRole('log', { name: 'Conversation' }).getByText(expanded)).toBeVisible(AGENT)
  await expect(page().getByRole('button', { name: 'Send message' })).toBeVisible({ timeout: 840_000 }) // back to "send" once the turn ends
  await shot(page(), shotName)
}

const leftInHome = () => [...home()].filter((name) => !homeBefore.has(name))

test('the Packs page lists Office Pro as one that comes with Puppy', async () => {
  await page().getByRole('button', { name: 'Packs' }).click()
  const card = page().getByRole('list', { name: 'Your packs' }).getByRole('listitem').filter({ hasText: 'Office Pro' })
  await expect(card).toContainText('Comes with Puppy')
  await expect(card).toContainText('/deck')
  await expect(card.getByRole('button', { name: 'Remove Office Pro' })).toHaveCount(0)
  await shot(page(), 'office-pro-card')
})

test('Office Pro builds the deck from the real template: its cover, nothing left over, and only the numbers it was given', async () => {
  test.setTimeout(900_000)
  await runShortcut(
    '/deck the Pineapple Stand: a cover titled "Pineapple Stand update", one slide with exactly three bullets (fresh stock, new sign, longer hours), and one column chart of monthly sales in $M with Jan 4, Feb 5, Mar 6. This is an automated check: do not open the file and do not ask me anything.',
    /Build a PowerPoint deck on: the Pineapple Stand/,
    'office-pro-deck-chat',
  )

  expect(leftInHome(), 'nothing new is left in the home folder (scripts belong in /tmp/office-pro)').toEqual([])
  const decks = made().filter((name) => name.endsWith('.pptx'))
  expect(decks, `one deck saved in ${OUT}, and only one (found: ${made().join(', ') || 'nothing'})`).toHaveLength(1)
  const { deck, template } = readDeck(join(OUT, decks[0]))

  expect(deck.length).toBeGreaterThanOrEqual(3)
  expect(deck[0].layout, 'the first slide is the template cover').toBe('3_Title Slide')
  expect(deck[0].texts.join(' ')).toContain('Pineapple Stand update')
  const leftover = template.flatMap((slide) => slide.texts).map((text) => text.trim()).filter(Boolean)
  const everyText = deck.flatMap((slide) => slide.texts).join('\n')
  for (const old of leftover) expect(everyText, `the template's own sample text "${old.slice(0, 30)}" must not come along`).not.toContain(old)

  expect(deck[0].pictures, 'the cover has its logo from the layout already: no second one').toEqual([])
  for (const slide of deck.slice(1)) {
    expect(slide.pictures, `the Walmart logo, once, on "${slide.layout}"`).toHaveLength(1)
    expect(slide.pictures[0][0], 'where the cover has it: 0.37 in from the left').toBeCloseTo(0.37, 1)
    expect(slide.pictures[0][1], 'and 6.86 in down').toBeCloseTo(6.86, 1)
    expect(slide.lowest, 'nothing of its own reaches the logo').toBeLessThanOrEqual(6.8)
  }

  const charts = deck.flatMap((slide) => slide.charts)
  expect(charts, 'a native, editable chart').toHaveLength(1)
  expect(charts[0].values, 'only the numbers it was given').toEqual([[4, 5, 6]])
  expect(`${charts[0].title} ${charts[0].axis}`, 'the chart says its unit').toMatch(/\$\s?M/)
})

/** Every cell of a workbook, read twice: as written (formulas) and as stored (the results saved with them). */
const CELLS = `
import json, sys
import openpyxl
formulas = openpyxl.load_workbook(sys.argv[1])
values = openpyxl.load_workbook(sys.argv[1], data_only=True)
cells = []
for ws in formulas.worksheets:
    for row in ws.iter_rows():
        for cell in row:
            if cell.value is not None:
                text = cell.value.text if hasattr(cell.value, 'text') else cell.value
                cells.append({'sheet': ws.title, 'at': cell.coordinate, 'written': text if isinstance(text, (int, float, str)) else str(text), 'stored': values[ws.title][cell.coordinate].value})
print(json.dumps(cells))
`
const readCells = (file: string) =>
  JSON.parse(
    execFileSync('uv', ['run', '--quiet', '--with', 'openpyxl', '--index-url', 'https://pypi.ci.artifacts.walmart.com/artifactory/api/pypi/external-pypi/simple', '--allow-insecure-host', 'pypi.ci.artifacts.walmart.com', 'python', '-c', CELLS, file], { encoding: 'utf8' }),
  ) as { sheet: string; at: string; written: string | number; stored: string | number | null }[]

test('Office Pro builds a workbook whose totals are real formulas, with their results stored, from only the numbers it was given', async () => {
  test.setTimeout(900_000)
  await runShortcut(
    '/workbook the Pineapple Stand: one sheet called Sales with the months Jan, Feb and Mar and sales in $M of 4, 5 and 6, and a Total that adds them up. This is an automated check: do not open the file and do not ask me anything.',
    /Build an Excel workbook for: the Pineapple Stand/,
    'office-pro-workbook-chat',
  )
  expect(leftInHome(), 'nothing new is left in the home folder').toEqual([])
  const books = made().filter((name) => name.endsWith('.xlsx'))
  expect(books, `one workbook saved in ${OUT}, and only one (found: ${made().join(', ') || 'nothing'})`).toHaveLength(1)
  const cells = readCells(join(OUT, books[0]))

  const total = cells.find((cell) => typeof cell.written === 'string' && /^=.*(SUM|\+)/i.test(cell.written))
  expect(total, 'the total is a formula, not a pasted 15').toBeTruthy()
  expect(total!.stored, 'its result is stored in the file, so previews and other readers show it').toBe(15)
  const typed = cells.filter((cell) => typeof cell.written === 'number').map((cell) => cell.written)
  expect([...typed].sort(), 'only the numbers it was given, typed in once').toEqual([4, 5, 6])
})
