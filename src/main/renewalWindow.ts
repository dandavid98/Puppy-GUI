import { BrowserWindow, session } from 'electron'
import { denyDevicePermissions } from './sitePermissions'
import type { RenewalPage } from './tokenRenewal'

/**
 * Puppy's own window for renewing a token: a separate, saved browser profile
 * (so the Walmart sign-in is remembered between renewals and the main window's
 * session is never involved), sandboxed, with no preload, no device permissions,
 * and https pages only. Hidden until `show()`.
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
  window.webContents.on('will-navigate', (event, url) => {
    if (!isHttps(url)) event.preventDefault()
  })
  // A sign-in that opens a new window happens in this one instead.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isHttps(url)) void window.loadURL(url).catch(() => undefined)
    return { action: 'deny' }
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
