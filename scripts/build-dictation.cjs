'use strict'
// Builds Puppy's dictation helper (native/dictate, Swift) into out/native/puppy-dictate, so every way of making the app
// (dev, tests, Puppy.app) has it: the build copies out/ whole. It needs macOS 26's speech engine, so on anything else the
// build must not fail: it just says why, and Puppy hides the mic button.
const { spawnSync } = require('node:child_process')
const { existsSync, mkdirSync, rmSync, statSync } = require('node:fs')
const { join, resolve } = require('node:path')

const ROOT = resolve(__dirname, '..')
const SOURCES = ['main.swift', 'Info.plist'].map((name) => join(ROOT, 'native', 'dictate', name))

/** @returns {{ built: boolean, reason: string }} */
function buildDictationHelper(outDir = join(ROOT, 'out', 'native')) {
  if (process.platform !== 'darwin') return { built: false, reason: 'dictation is a macOS feature' }
  const output = join(outDir, 'puppy-dictate')
  const newest = Math.max(...[...SOURCES, __filename].map((file) => statSync(file).mtimeMs))
  if (existsSync(output) && statSync(output).mtimeMs >= newest) return { built: true, reason: 'up to date' }

  mkdirSync(outDir, { recursive: true })
  const compile = spawnSync(
    'xcrun',
    [
      'swiftc', '-O', '-swift-version', '5', SOURCES[0], '-o', output,
      // The plist goes inside the program, so macOS has a reason to show when it asks for the microphone.
      '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', SOURCES[1],
    ],
    { encoding: 'utf8' },
  )
  if (compile.status === 0) return { built: true, reason: 'built' }
  rmSync(output, { force: true }) // never leave a helper from an older build next to source that no longer compiles
  const why = compile.error ? compile.error.message : (compile.stderr || '').trim().split('\n').slice(-3).join(' | ')
  return { built: false, reason: `the Swift build failed (is this macOS 26 with the command line tools?): ${why}` }
}

module.exports = { buildDictationHelper }

if (require.main === module) {
  const { built, reason } = buildDictationHelper()
  console.log(`${built ? 'ok' : 'skipped'}: ${reason}`)
}
