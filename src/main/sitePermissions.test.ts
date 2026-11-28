import { describe, expect, it } from 'vitest'
import { isAllowedPermission } from './sitePermissions'

describe('isAllowedPermission', () => {
  it('lets Copy write to the clipboard', () => {
    expect(isAllowedPermission('clipboard-sanitized-write')).toBe(true)
  })

  it('refuses devices, location, notifications and reading the clipboard', () => {
    for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal', 'midiSysex', 'hid', 'serial', 'usb']) {
      expect(isAllowedPermission(permission)).toBe(false)
    }
  })
})
