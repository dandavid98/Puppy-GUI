import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, shot, test, useApp } from './fixtures'

const { app, page } = useApp()

/** Say what the main process says when its background check finds (or loses) an update. */
const announce = (available: boolean) =>
  app().evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].webContents.send('app:update-available-changed', value), available)

test('the update badge sits beside the theme toggle, only while an update is waiting', async () => {
  const badge = page().getByRole('button', { name: 'Update available: update Puppy' })
  await expect(badge).toBeHidden() // a dev build has nothing to update, so no badge by default

  await announce(true)
  await expect(badge).toBeVisible()
  await expect(badge).toHaveAttribute('title', 'Update ready. Click to update Puppy')
  await shot(page(), '10-update-badge')

  // It lives in the same row as the light/dark toggle.
  const toggle = page().getByRole('button', { name: /Switch to (light|dark) mode/ })
  const [badgeBox, toggleBox] = [await badge.boundingBox(), await toggle.boundingBox()]
  expect(Math.abs(badgeBox!.y - toggleBox!.y)).toBeLessThan(8)
  expect(badgeBox!.x).toBeLessThan(toggleBox!.x)

  await announce(false)
  await expect(badge).toBeHidden()
})

test('clicking the badge from a dev build explains why it cannot update here', async () => {
  await announce(true)
  await page().getByRole('button', { name: 'Update available: update Puppy' }).click()
  await expect(page().getByRole('alert').filter({ hasText: 'running Puppy from source' })).toBeVisible()
})

test('an update that failed after Puppy closed is told once, when it comes back: why, and that this is still the old one', async () => {
  const { dataPath } = await page().evaluate(() => window.puppy.getAppInfo())
  const note = join(dataPath, 'update-failed.txt')
  writeFileSync(note, 'The new version did not build.\n') // what scripts/update-app.sh leaves behind

  await page().reload() // Puppy opening again
  const alert = page().getByRole('alert').filter({ hasText: 'The new version did not build.' })
  await expect(alert).toBeVisible()
  await expect(alert).toContainText('still the old Puppy')
  await expect(alert).toContainText('update.log')
  await shot(page(), '10-update-failed')
  expect(existsSync(note), 'said once: the note is gone once read').toBe(false)

  await page().reload()
  await expect(page().getByRole('alert').filter({ hasText: 'did not build' })).toHaveCount(0)
})

test('an update that had to set your own changes aside says so once, and how to get them back', async () => {
  const { dataPath } = await page().evaluate(() => window.puppy.getAppInfo())
  const note = join(dataPath, 'update-note.txt')
  // what scripts/catch-up.sh leaves behind when a teammate's edits were in the way
  writeFileSync(note, 'Your uncommitted edits to scripts/make-app.sh were set aside. To see them: git stash show -p. To bring them back: git stash pop.\n')

  await page().reload() // Puppy opening again, updated
  const news = page().getByRole('alert').filter({ hasText: 'scripts/make-app.sh' })
  await expect(news).toBeVisible()
  await expect(news).toContainText('Puppy is updated.')
  await expect(news).toContainText('git stash pop')
  await expect(news).not.toContainText('old Puppy')
  await shot(page(), '11-update-set-aside')
  expect(existsSync(note), 'said once: the note is gone once read').toBe(false)
})
