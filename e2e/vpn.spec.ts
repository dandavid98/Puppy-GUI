import { expect, sendAndWait, shot, test, useApp } from './fixtures'

// Nothing listens on port 443 of the loopback address, so Puppy believes it is off the VPN, wherever the test runs.
const { page } = useApp({ PUPPY_DESKTOP_VPN_HOST: '127.0.0.1' })

test('off the VPN, a banner says so instead of leaving Puppy sniffing forever', async () => {
  const banner = page().getByRole('alert').filter({ hasText: "You're not connected to the VPN" })
  await expect(banner).toBeVisible()
  await shot(page(), '09-off-vpn')

  // Still off: asking again keeps the warning up.
  await banner.getByRole('button', { name: 'Check again' }).click()
  await expect(banner).toBeVisible()
  expect(await page().evaluate(() => window.puppy.getVpnStatus())).toBe('disconnected')
})

// The banner is at the top of the window; "Sniffing around..." is where the user is looking while the message hangs.
// Off the VPN that line has to say why. The real Code Puppy answers here (this machine is on the network), so the line is only up briefly:
// an observer records whether it ever said it, rather than a test that has to catch it at the right moment.
test('a message sent off the VPN says why it is waiting, right where the user is looking', async () => {
  await page().getByRole('button', { name: 'New chat' }).click()
  await page().evaluate(() => {
    const seen: string[] = []
    ;(window as unknown as { __waiting: string[] }).__waiting = seen
    new MutationObserver(() => {
      for (const status of document.querySelectorAll('[role="status"]')) if (status.textContent) seen.push(status.textContent)
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
  })

  await sendAndWait(page(), 'Reply with just a short greeting.')

  const said = await page().evaluate(() => (window as unknown as { __waiting: string[] }).__waiting)
  expect(said.some((text) => text.includes('Not connected to the VPN') && text.includes('Walmart VPN'))).toBe(true)
  expect(said.some((text) => text.includes('Sniffing around'))).toBe(false) // never the cheerful line, off the network
})
