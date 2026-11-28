import type { Session } from 'electron'

/**
 * What web content may ask Electron for: only the clipboard write behind "Copy"
 * on code blocks. Electron grants everything by default, which would let a
 * preview (agent-written HTML, or a local dev server) turn on the camera,
 * microphone, location or notifications. See Electron's security checklist, item 5.
 */
const ALLOWED = new Set(['clipboard-sanitized-write'])

export function isAllowedPermission(permission: string): boolean {
  return ALLOWED.has(permission)
}

export function denyDevicePermissions(session: Session): void {
  session.setPermissionRequestHandler((_webContents, permission, callback) => callback(isAllowedPermission(permission)))
  session.setPermissionCheckHandler((_webContents, permission) => isAllowedPermission(permission))
}
