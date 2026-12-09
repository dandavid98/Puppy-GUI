import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const require = createRequire(import.meta.url)
const { puppyVersion } = require('./scripts/version.cjs') as { puppyVersion: () => string }
const { buildDictationHelper } = require('./scripts/build-dictation.cjs') as { buildDictationHelper: () => { built: boolean; reason: string } }

/**
 * The mic button's Swift helper goes into out/native/ with every build (dev, tests, Puppy.app: the app is made from out/). It needs macOS 26;
 * anywhere else, or if it will not compile, the build carries on without it and Puppy simply has no mic button.
 */
const dictationHelper = () => ({
  name: 'puppy-dictation-helper',
  closeBundle() {
    const { built, reason } = buildDictationHelper()
    if (!built && process.platform === 'darwin') console.warn(`Dictation helper not built, so there will be no mic button: ${reason}`)
  },
})

// Everything (incl. the ESM-only ACP SDK) is a devDependency, so it gets
// bundled into main/preload instead of being require()d at runtime.
const sharedAlias = { '@shared': resolve(import.meta.dirname, 'src/shared') }

export default defineConfig({
  // Baked in so a run from source shows the same version as Puppy.app, not package.json's literal "0.1.0".
  main: { resolve: { alias: sharedAlias }, define: { __PUPPY_VERSION__: JSON.stringify(puppyVersion()) }, plugins: [dictationHelper()] },
  preload: { resolve: { alias: sharedAlias } },
  renderer: {
    resolve: {
      alias: { ...sharedAlias, '@renderer': resolve(import.meta.dirname, 'src/renderer/src') },
    },
    plugins: [react(), tailwindcss()],
  },
})
