import type { Page } from '@playwright/test'
import { AGENT, expect, shot, test, useApp, useSmallModel } from './fixtures'

// What Code Puppy writes (a table, a chart block) is drawn in the chat, not left as text. The model is asked to repeat a message word for
// word, so what is checked is the app's drawing, not what a model chooses to write; that is a matter for its rules (presentation.ts).
const { page } = useApp()
const FENCE = '`'.repeat(3)
const log = () => page().getByRole('log', { name: 'Conversation' })
const chart = (spec: object) => `${FENCE}chart\n${JSON.stringify(spec)}\n${FENCE}`

async function echo(page: Page, markdown: string, figures: number): Promise<void> {
  await page.getByLabel('Message Code Puppy').fill(`Reply with exactly the text between the markers and nothing else.\n<<<\n${markdown}\n>>>`)
  await page.keyboard.press('Enter')
  await expect(log().getByRole('figure')).toHaveCount(figures, AGENT)
  await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible(AGENT)
}

const FIRST = [
  'Here is the summary.',
  '',
  '| Seller | GMV ($) | Return rate |',
  '| --- | --- | --- |',
  '| Acme Co | $1,234,000 | 4.2% |',
  '| Bolt Ltd | $856,000 | 3.1% |',
  '| Cog Inc | $412,000 | 6.8% |',
  '',
  chart({ type: 'bar', title: 'GMV by seller', unit: '$', labels: ['Acme Co', 'Bolt Ltd', 'Cog Inc'], series: [{ name: 'GMV', values: [1234000, 856000, 412000] }] }),
].join('\n')

test('a table and a chart in a reply are drawn, with the figures lined up and the data a click away', async () => {
  await useSmallModel(page())
  await echo(page(), FIRST, 1)

  const picture = log().getByRole('img', { name: /^Bar chart: GMV by seller\. GMV: Acme Co \$1\.2M/ })
  await expect(picture).toBeVisible()
  await expect(log().locator('pre code.language-chart')).toHaveCount(0) // the reply's JSON is not left lying about as code (my own message above it is plain text)

  const table = log().getByRole('region', { name: 'Table' })
  await expect(table.getByRole('row')).toHaveCount(4)
  await expect(table.getByRole('columnheader', { name: 'GMV ($)' })).toHaveCSS('text-align', 'right')
  await expect(table.getByRole('cell', { name: '$1,234,000' })).toHaveCSS('text-align', 'right')
  await expect(table.getByRole('columnheader', { name: 'Seller' })).not.toHaveCSS('text-align', 'right')

  const data = log().getByRole('figure').getByText('Show data')
  await data.click()
  await expect(log().getByRole('figure').getByRole('cell', { name: '$1,234,000' })).toBeVisible() // in full, not $1.2M

  await page().emulateMedia({ colorScheme: 'dark' })
  await shot(page(), 'chart-bar-table-dark')
  await page().emulateMedia({ colorScheme: 'light' })
  await shot(page(), 'chart-bar-table-light')
})

test('line, horizontal bar and pie charts are drawn too, and a chart that is not valid stays visible as code', async () => {
  await page().emulateMedia({ colorScheme: 'dark' })
  const more = [
    chart({ type: 'line', title: 'Orders per week', labels: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'], series: [{ name: 'Online', values: [120, 135, 128, 150, 162, 171] }, { name: 'WFS', values: [80, 82, 95, 91, 110, 118] }] }),
    chart({ type: 'hbar', title: 'Top sellers by GMV', unit: '$', labels: ['Acme Co', 'Bolt Ltd', 'Cog Inc', 'Dyno Corp'], series: [{ name: 'GMV', values: [1234000, 856000, 412000, 233000] }] }),
    chart({ type: 'pie', title: 'Share of orders', labels: ['WFS', 'Seller fulfilled', 'Other'], series: [{ name: 'Orders', values: [58, 36, 6] }] }),
    chart({ labels: ['a', 'b'], series: [{ name: 'Broken', values: [1, 2, 3] }] }),
  ].join('\n\n')
  await echo(page(), more, 4)
  await expect(log().getByRole('img', { name: /^Line chart: Orders per week/ })).toBeVisible()
  await expect(log().getByRole('img', { name: /^Bar chart: Top sellers by GMV/ })).toBeVisible()
  await expect(log().getByRole('img', { name: /^Pie chart: Share of orders/ })).toBeVisible()
  await expect(log().getByText('Could not draw this as a chart')).toBeVisible()
  await expect(log().getByText('"Broken" has 3 values for 2 labels')).toBeVisible()

  await log().getByRole('img', { name: /^Line chart/ }).scrollIntoViewIfNeeded()
  await shot(page(), 'chart-line-dark')
  await log().getByRole('img', { name: /^Pie chart/ }).scrollIntoViewIfNeeded()
  await shot(page(), 'chart-pie-dark')
  await page().emulateMedia({ colorScheme: 'light' })
  await shot(page(), 'chart-pie-light')
})
