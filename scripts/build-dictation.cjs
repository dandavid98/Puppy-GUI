'use strict'
// Builds Puppy's dictation helper (native/dictate, Swift) into out/native/puppy-dictate, so every way of making the app
// (dev, tests, Puppy.app) has it: the build copies out/ whole. It needs macOS 26's speech engine, so on anything else the
// build must not fail: it just says why, and Puppy hides the mic button.
const { spawnSync } = require('node:child_process')
const { existsSync, mkdirSync, rmSync, statSync } = require('node:fs')
const { release } = require('node:os')
const { join, resolve } = require('node:path')

const ROOT = resolve(__dirname, '..')
/** macOS 26 is Darwin 25. Older Macs have no SpeechAnalyzer: compiling there only fails, after half a minute, on every build. */
const FIRST_DARWIN_WITH_SPEECH_ANALYZER = 25
/** A first compile (no Swift module cache yet) took 35 s here. Past this it is stuck, and an update must never wait on it. */
const COMPILE_TIMEOUT_MS = 5 * 60_000
const SOURCES = ['main.swift', 'Info.plist'].map((name) => join(ROOT, 'native', 'dictate', name))

/** @returns {{ built: boolean, reason: string }} */
function buildDictationHelper(outDir = join(ROOT, 'out', 'native')) {
  if (process.platform !== 'darwin') return { built: false, reason: 'dictation is a macOS feature' }
  if (Number.parseInt(release(), 10) < FIRST_DARWIN_WITH_SPEECH_ANALYZER) return { built: false, reason: 'dictation needs macOS 26 or later' }
  const output = join(outDir, 'puppy-dictate')
  const newest = Math.max(...[...SOURCES, __filename].map((file) => statSync(file).mtimeMs))
  if (existsSync(output) && statSync(output).mtimeMs >= newest) return { built: true, reason: 'up to date' }

  mkdirSync(outDir, { recursive: true })
  // Said out loud: the first compile is long and silent, and in an update's log that looks exactly like a hang.
  console.log('Building the dictation helper (Swift). The first time on a Mac can take a minute...')
  const compile = spawnSync(
    'xcrun',
    [
      'swiftc', '-O', '-swift-version', '5', SOURCES[0], '-o', output,
      // The plist goes inside the program, so macOS has a reason to show when it asks for the microphone.
      '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', SOURCES[1],
    ],
    { encoding: 'utf8', timeout: COMPILE_TIMEOUT_MS },
  )
  if (compile.status === 0) return { built: true, reason: 'built' }
  rmSync(output, { force: true }) // never leave a helper from an older build next to source that no longer compiles
  if (compile.error?.code === 'ETIMEDOUT') return { built: false, reason: `the Swift build took over ${COMPILE_TIMEOUT_MS / 60_000} minutes, so it was stopped` }
  const why = compile.error ? compile.error.message : (compile.stderr || '').trim().split('\n').slice(-3).join(' | ')
  return { built: false, reason: `the Swift build failed (is this macOS 26 with the command line tools?): ${why}` }
}

module.exports = { buildDictationHelper }

if (require.main === module) {
  const { built, reason } = buildDictationHelper()
  console.log(`${built ? 'ok' : 'skipped'}: ${reason}`)
}
