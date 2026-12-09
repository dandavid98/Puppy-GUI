import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Puppy's real shell scripts, run against throwaway repos: a bare "GitHub", the clone the app was built from, and a pretend
 * home folder whose macOS tools only write down that they were called. Nothing real is touched. Shared by the script tests.
 */
export const SCRIPTS = join(process.cwd(), 'scripts')
const NO_IDENTITY = ['-c', 'user.name=test', '-c', 'user.email=test@example.com']

export const git = (cwd: string, ...args: string[]) => execFileSync('git', [...NO_IDENTITY, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
export const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '')

/** `open`, `osascript` and `npm` are stand-ins that only write down that they were called. `makeApp`: the real script (it fails fast here: there is no Electron to copy), or one that just says it built. */
export function sandbox(makeApp: 'real' | 'works') {
  const root = mkdtempSync(join(tmpdir(), 'puppy-script-'))
  const remote = join(root, 'remote.git')
  const seed = join(root, 'seed')
  const source = join(root, 'source')
  const home = join(root, 'home')
  const data = join(root, 'data')
  const calls = join(root, 'calls.log')
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  mkdirSync(join(home, '.Trash')) // every Mac has one
  mkdirSync(data)
  const running = join(root, 'puppy-running')
  const copies = join(root, 'spotlight.txt')
  const stubs: Record<string, string> = {
    open: '',
    npm: '',
    osascript: `rm -f "${running}"`, // asked to quit Puppy (or to notify: harmless)
    pkill: `rm -f "${running}"`,
    pgrep: `[ -e "${running}" ]`,
    mdfind: `cat "${copies}" 2>/dev/null || true`,
  }
  for (const [tool, behaviour] of Object.entries(stubs)) {
    const stub = join(home, '.local', 'bin', tool)
    writeFileSync(stub, `#!/bin/bash\necho "${tool} $*" >> "${calls}"\n${behaviour}\n`)
    chmodSync(stub, 0o755)
  }

  git(root, 'init', '--bare', '-b', 'main', remote)
  git(root, 'clone', '-q', remote, seed)
  mkdirSync(join(seed, 'scripts'))
  for (const script of ['update-app.sh', 'catch-up.sh', 'tool-path.sh', 'get-latest.sh']) copyFileSync(join(SCRIPTS, script), join(seed, 'scripts', script))
  writeFileSync(join(seed, 'scripts', 'setup.sh'), `echo "setup ran at $(git rev-parse --short HEAD)" >> "${calls}"\n`)
  if (makeApp === 'real') copyFileSync(join(SCRIPTS, 'make-app.sh'), join(seed, 'scripts', 'make-app.sh'))
  else writeFileSync(join(seed, 'scripts', 'make-app.sh'), 'echo "built (pretend)"\n')
  writeFileSync(join(seed, 'notes.txt'), 'first\n')
  writeFileSync(join(seed, 'package-lock.json'), '{ "lockfileVersion": 3 }\n')
  git(seed, 'add', '.')
  git(seed, 'commit', '-q', '-m', 'first')
  git(seed, 'push', '-q', 'origin', 'main')
  git(root, 'clone', '-q', remote, source)
  mkdirSync(join(source, 'node_modules')) // there, so no install is attempted; empty, so a real build has no Electron to copy

  return {
    source,
    data,
    log: join(data, 'update.log'),
    failure: join(data, 'update-failed.txt'),
    setAside: join(data, 'update-note.txt'),
    /** What the pretend `open` and `osascript` were asked to do. */
    calls: () => read(calls),
    /** Somebody else pushes a change to GitHub (to `file`). */
    pushFromElsewhere: (file = 'notes.txt') => {
      writeFileSync(join(seed, file), `${read(join(seed, file))}elsewhere\n`)
      git(seed, 'commit', '-q', '-am', 'elsewhere')
      git(seed, 'push', '-q', 'origin', 'main')
      git(source, 'fetch', '-q')
    },
    /** A file here is changed but not committed. */
    editHere: (file: string, text: string) => writeFileSync(join(source, file), text),
    read: (file: string) => read(join(source, file)),
    /** You commit here without pushing (to `file`: notes.txt is one GitHub changes too). */
    commitHere: (file = 'mine.txt') => {
      writeFileSync(join(source, file), 'mine\n')
      git(source, 'add', file)
      git(source, 'commit', '-q', '-m', 'mine')
    },
    /** What the app does after quitting. A pid that is not running, so there is nothing to wait for. */
    update: (mode: 'pull' | 'rebuild') =>
      execFileSync('bash', [join(source, 'scripts', 'update-app.sh'), '999999', join(data, 'update.log'), mode], {
        cwd: source,
        // The stand-ins first, as a user's own PATH comes first in the scripts: never the real open, osascript or npm.
        env: { ...process.env, HOME: home, PATH: `${join(home, '.local', 'bin')}:${process.env.PATH}` },
        stdio: 'ignore',
      }),
    head: (where: string) => git(where, 'rev-parse', 'HEAD'),
    home,
    /** Puppy is open (until something asks it to quit). */
    openPuppy: () => writeFileSync(running, ''),
    puppyIsOpen: () => existsSync(running),
    /** A copy of Puppy.app at `path` (an app ID of `bundleId`), which Spotlight knows about. */
    plantCopy: (path: string, bundleId = 'com.puppy.desktop') => {
      mkdirSync(join(path, 'Contents'), { recursive: true })
      writeFileSync(join(path, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${bundleId}</string></dict></plist>\n`)
      writeFileSync(copies, `${read(copies)}${path}\n`)
    },
    /** The teammate's paste (README), minus the cd: run from the code folder, straight from GitHub. */
    getLatest: () =>
      execFileSync('bash', ['-c', 'git fetch -q origin && bash -c "$(git show origin/main:scripts/get-latest.sh)"'], {
        cwd: source,
        env: { HOME: home, PATH: `${join(home, '.local', 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin`, PUPPY_SYSTEM_APPS: join(root, 'Applications') },
        encoding: 'utf8',
      }),
    upstream: () => git(source, 'rev-parse', '@{u}'),
    git: (...args: string[]) => git(source, ...args),
    /** GitHub cannot be reached. */
    goOffline: () => git(source, 'remote', 'set-url', 'origin', join(root, 'nowhere.git')),
  }
}

