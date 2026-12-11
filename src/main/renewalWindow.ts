import { BrowserWindow, session } from 'electron'
import { denyDevicePermissions } from './sitePermissions'
import type { RenewalPage } from './tokenRenewal'

/**
 * Puppy's own window for renewing a token: a separate, saved browser profile
 * (so the Walmart sign-in is remembered between renewals and the main window's
 * session is never involved), sandboxed, with no preload, no device permissions,
 * and https pages only, pop-ups included. Hidden until `show()`.
 */
const PARTITION = 'persist:connection-renewal'

const isHttps = (url: string) => {
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

export function openRenewalPage(title: string): RenewalPage {
  const profile = session.fromPartition(PARTITION)
  denyDevicePermissions(profile)
  const window = new BrowserWindow({
    width: 1000,
    height: 760,
    show: false,
    title,
    webPreferences: { session: profile, sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  window.on('page-title-updated', (event) => event.preventDefault()) // keep saying what it is for, not the site's own title
  const httpsOnly = (contents: Electron.WebContents) =>
    contents.on('will-navigate', (event, url) => {
      if (!isHttps(url)) event.preventDefault()
    })
  httpsOnly(window.webContents)
  // A sign-in pop-up (Google's "Sign in with Google" is one) opens as a real pop-up of this window: it hands the sign-in
  // back to the page that opened it (window.opener.postMessage) and closes itself. Loaded in this window instead, as it
  // once was, the page that should receive it is gone: Google's page stays white, and no token ever comes.
  // It shares this window's profile and locks, and stays hidden while this window is (a quiet renewal).
  const popups = new Set<BrowserWindow>()
  window.webContents.setWindowOpenHandler(({ url }) =>
    isHttps(url)
      ? { action: 'allow', overrideBrowserWindowOptions: { parent: window, show: window.isVisible(), webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } }
      : { action: 'deny' },
  )
  window.webContents.on('did-create-window', (popup) => {
    popups.add(popup)
    popup.on('closed', () => popups.delete(popup))
    httpsOnly(popup.webContents)
    popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' })) // one pop-up deep is all a sign-in needs
  })
  window.on('closed', () => {
    for (const popup of popups) if (!popup.isDestroyed()) popup.destroy()
  })

  return {
    forgetSite: (url) => profile.clearStorageData({ origin: new URL(url).origin, storages: ['localstorage'] }),
    load: (url) => window.loadURL(url),
    currentUrl: () => (window.isDestroyed() ? '' : window.webContents.getURL()),
    readStorage: async (key) => {
      const value: unknown = await window.webContents.executeJavaScript(`window.localStorage.getItem(${JSON.stringify(key)})`)
      return typeof value === 'string' ? value : null
    },
    show: () => window.show(),
    get closed() {
      return window.isDestroyed()
    },
    close: () => window.destroy(),
  }
}
