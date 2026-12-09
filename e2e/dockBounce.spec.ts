import { expect, sendAndWait, test, useApp } from './fixtures'

// The Dock icon hops once when Code Puppy finishes a prompt while you are somewhere else. A bounce cannot be seen from a test, so
// Electron's `dock.bounce` is swapped for one that writes down what it was asked, and the window is put in front of, or behind, the rest.
const { app, page } = useApp()

const bounces = () => app().evaluate(() => (globalThis as unknown as { __bounces: string[] }).__bounces)
const isFocused = () => app().evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused())
const inFront = () => app().evaluate(({ app: electron, BrowserWindow }) => { electron.show(); electron.focus({ steal: true }); BrowserWindow.getAllWindows()[0].focus() })
const behind = () => app().evaluate(({ app: electron }) => electron.hide())

test.beforeAll(async () => {
  await app().evaluate(({ app: electron }) => {
    const record: string[] = ((globalThis as unknown as { __bounces: string[] }).__bounces = [])
    ;(electron.dock as unknown as { bounce: (type: string) => number }).bounce = (type) => (record.push(type), 0)
  })
})

test('a prompt that finishes while Puppy is in the background bounces the Dock icon once, however many requests it took', async () => {
  await behind()
  await expect.poll(isFocused).toBe(false)

  await sendAndWait(page(), 'Reply with exactly one word: woof') // smart titles then ask for a title in a turn of its own: that must not bounce again
  await page().waitForTimeout(4000)

  expect(await bounces()).toEqual(['informational'])
})

test('a prompt that finishes while you are looking at Puppy does not', async () => {
  await inFront()
  await expect.poll(isFocused).toBe(true)

  await sendAndWait(page(), 'Reply with exactly one word: pong', { keepModel: true })
  await page().waitForTimeout(1500)

  expect(await bounces()).toEqual(['informational']) // still just the one, from before
})
