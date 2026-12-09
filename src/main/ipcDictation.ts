import { ipcMain } from 'electron'
import { Invoke, Push } from '@shared/api'
import type { Dictation } from './dictation'

/** The mic button's calls into the main process, and what it hears on the way back. */
export function registerDictationIpc(dictation: Dictation, push: (channel: string, payload?: unknown) => void): void {
  dictation.on('event', (event) => push(Push.dictation, event))
  ipcMain.handle(Invoke.isDictationAvailable, () => dictation.available)
  ipcMain.handle(Invoke.startDictation, () => dictation.start())
  ipcMain.handle(Invoke.stopDictation, () => dictation.stop())
}
