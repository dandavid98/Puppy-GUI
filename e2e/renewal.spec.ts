import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, useApp } from './fixtures'

/**
 * Renewing a token from a page that signs in through a pop-up, as ProductWatch does with Google's "Sign in with Google":
 * the pop-up (another site) hands the sign-in back to the page that opened it with window.opener.postMessage and closes,
 * and only then does the page store its new token. A local https stand-in plays both: ProductWatch on localhost, Google on
 * 127.0.0.1. The certificate is a throwaway, so this app alone runs with --ignore-certificate-errors.
 */
const HOUR = 3_600_000
const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
const tokenEnding = (inMs: number) => `${base64url({ alg: 'HS256' })}.${base64url({ exp: Math.floor((Date.now() + inMs) / 1000), email: 'daniel@walmart.com' })}.not-a-real-signature`
const fresh = tokenEnding(7 * 24 * HOUR)

const profile = mkdtempSync(join(tmpdir(), 'puppy-e2e-renewal-'))
const work = mkdtempSync(join(tmpdir(), 'puppy-e2e-renewal-work-'))
const envFile = join(work, '.env.local')
let server: Server

const productWatch = (google: string) => `<!doctype html><title>ProductWatch</title>
<button id="signin">Sign in with Google</button>
<script>
  signin.onclick = () => window.open('${google}/gsi/select', 'google-auth-popup', 'width=500,height=600,popup=yes')
  addEventListener('message', (event) => {
    if (event.origin === '${google}' && event.data?.credential) localStorage.setItem('auth-storage', JSON.stringify({ state: { token: '${fresh}' } }))
  })
</script>`
const googleSignIn = `<!doctype html><title>Sign in - Google Accounts</title>
<button id="go">Continue as Daniel</button>
<script>
  go.onclick = () => { window.opener.postMessage({ credential: 'signed-in' }, '*'); window.close() }
</script>`

// Before useApp's own beforeAll (hooks run in order): the app reads connections.json, which needs the server's port.
test.beforeAll(async () => {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', join(work, 'key.pem'), '-out', join(work, 'cert.pem')], { stdio: 'ignore' })
  server = createServer({ key: readFileSync(join(work, 'key.pem')), cert: readFileSync(join(work, 'cert.pem')) }, (request, response) => {
    const port = (server.address() as AddressInfo).port
    response.setHeader('content-type', 'text/html')
    response.end(request.url?.startsWith('/gsi/') ? googleSignIn : productWatch(`https://127.0.0.1:${port}`))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  writeFileSync(envFile, `PW_EMAIL="daniel@walmart.com"\nPW_TOKEN="${tokenEnding(-HOUR)}"\n`)
  writeFileSync(
    join(profile, 'connections.json'),
    JSON.stringify([
      {
        id: 'custom:pw',
        name: 'ProductWatch',
        file: envFile,
        tokenVariable: 'PW_TOKEN',
        accountVariable: 'PW_EMAIL',
        expiry: { kind: 'token' },
        renewUrl: `https://localhost:${port}/scans`,
        renewSteps: '',
        capture: { storageKey: 'auth-storage', tokenPath: 'state.token' },
      },
    ]),
  )
})
test.afterAll(() => server?.close())

const { app, page } = useApp({ PUPPY_DESKTOP_USER_DATA: profile }, { switches: ['--ignore-certificate-errors'] })

/** Whichever of Puppy's windows is showing `text`, wherever the app put it. */
async function windowShowing(text: string) {
  let found: ReturnType<ReturnType<typeof app>['windows']>[number] | undefined
  await expect
    .poll(async () => {
      for (const candidate of app().windows()) {
        if (await candidate.getByText(text).count().catch(() => 0)) found = candidate
      }
      return !!found
    }, { timeout: 15_000 })
    .toBe(true)
  return found!
}

test('Renew signs in through a pop-up, as Google\'s sign-in does, and saves the new token', async () => {
  await page().getByRole('button', { name: 'MCP servers' }).click()
  const row = page().getByRole('list', { name: 'Connections' }).getByRole('listitem').filter({ has: page().getByRole('heading', { name: 'ProductWatch', exact: true }) })
  await expect(row).toContainText('Expired')

  await page().getByRole('button', { name: 'Renew ProductWatch' }).click()
  await (await windowShowing('Sign in with Google')).getByRole('button', { name: 'Sign in with Google' }).click()
  const signIn = await windowShowing('Continue as Daniel')
  expect(signIn.url()).toContain('127.0.0.1')
  expect(app().windows()).toHaveLength(3) // Puppy, ProductWatch, and Google's pop-up: ProductWatch is still there to hand the sign-in to
  await signIn.getByRole('button', { name: 'Continue as Daniel' }).click()

  await expect.poll(() => readFileSync(envFile, 'utf8'), { timeout: 15_000 }).toContain(fresh)
  await expect(row).toContainText(/Connected · expires .* \(in (6d 2\dh|7d)\)/)
  await expect.poll(() => app().windows().length).toBe(1) // the renewal window and its pop-up are gone
})
