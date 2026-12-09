import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The real scripts/update-app.sh, run against throwaway repos: a bare "GitHub", the clone the app was built from, and a
 * pretend home folder whose `open` and `osascript` only write down that they were called. Nothing real is touched.
 */
const SCRIPTS = join(process.cwd(), 'scripts')
const NO_IDENTITY = ['-c', 'user.name=test', '-c', 'user.email=test@example.com']

const git = (cwd: string, ...args: string[]) => execFileSync('git', [...NO_IDENTITY, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '')

/** `open`, `osascript` and `npm` are stand-ins that only write down that they were called. `makeApp`: the real script (it fails fast here: there is no Electron to copy), or one that just says it built. */
function sandbox(makeApp: 'real' | 'works') {
  const root = mkdtempSync(join(tmpdir(), 'puppy-script-'))
  const remote = join(root, 'remote.git')
  const seed = join(root, 'seed')
  const source = join(root, 'source')
  const home = join(root, 'home')
  const data = join(root, 'data')
  const calls = join(root, 'calls.log')
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  mkdirSync(data)
  for (const tool of ['open', 'osascript', 'npm']) {
    const stub = join(home, '.local', 'bin', tool)
    writeFileSync(stub, `#!/bin/bash\necho "${tool} $*" >> "${calls}"\n`)
    chmodSync(stub, 0o755)
  }

  git(root, 'init', '--bare', '-b', 'main', remote)
  git(root, 'clone', '-q', remote, seed)
  mkdirSync(join(seed, 'scripts'))
  copyFileSync(join(SCRIPTS, 'update-app.sh'), join(seed, 'scripts', 'update-app.sh'))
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
    /** You commit here without pushing. */
    commitHere: () => {
      writeFileSync(join(source, 'mine.txt'), 'mine\n')
      git(source, 'add', 'mine.txt')
      git(source, 'commit', '-q', '-m', 'mine')
    },
    /** What the app does after quitting. A pid that is not running, so there is nothing to wait for. */
    update: (mode: 'pull' | 'rebuild') =>
      execFileSync('bash', [join(source, 'scripts', 'update-app.sh'), '999999', join(data, 'update.log'), mode], {
        cwd: source,
        env: { ...process.env, HOME: home },
        stdio: 'ignore',
      }),
    head: (where: string) => git(where, 'rev-parse', 'HEAD'),
  }
}

describe('scripts/update-app.sh', () => {
  it('when the pull cannot happen, leaves the reason for the reopened app, and still reopens the old one', () => {
    const box = sandbox('works')
    box.commitHere()
    box.pushFromElsewhere() // your commit and theirs: history has split, and a fast-forward pull cannot join it

    box.update('pull')

    expect(read(box.failure)).toMatch(/could not pull the new code from GitHub/i)
    expect(read(box.log)).toContain('Not possible to fast-forward')
    expect(box.calls()).toContain('open ') // Puppy comes back, the old one
    expect(box.calls()).toContain('The update failed')
  })

  it('when the new version will not build, says so, and the code it pulled stays pulled', () => {
    const box = sandbox('real')
    box.pushFromElsewhere()
    const before = box.head(box.source)

    box.update('pull')

    expect(read(box.failure)).toMatch(/did not build/i)
    expect(box.head(box.source)).not.toBe(before) // the pull itself went fine
    expect(read(box.log)).toContain('Electron is missing')
    expect(box.calls()).toContain('open ')
  })

  it('on success, says nothing is wrong, and clears an old complaint', () => {
    const box = sandbox('works')
    writeFileSync(box.failure, 'An old problem.\n')
    box.pushFromElsewhere()

    box.update('pull')

    expect(existsSync(box.failure)).toBe(false)
    expect(box.head(box.source)).toBe(git(box.source, 'rev-parse', '@{u}')) // pulled
    expect(box.calls()).toContain('Puppy is up to date')
    expect(box.calls()).toContain('open ')
  })

  it('sets aside npm\'s own rewrite of package-lock.json, which would otherwise stop the pull, and installs what the new lock asks for', () => {
    const box = sandbox('works')
    box.editHere('package-lock.json', '{ "lockfileVersion": 3, "rewritten by": "another npm" }\n') // seen on a teammate\'s Mac
    box.pushFromElsewhere('package-lock.json') // and the update changes the lock too

    box.update('pull')

    expect(existsSync(box.failure)).toBe(false)
    expect(box.head(box.source)).toBe(git(box.source, 'rev-parse', '@{u}'))
    expect(box.read('package-lock.json')).toContain('elsewhere') // GitHub's lock, not npm's rewrite
    expect(box.calls()).toContain('npm install')
    expect(box.calls()).toContain('Puppy is up to date')
  })

  it('a rebuild alone pulls nothing, and works', () => {
    const box = sandbox('works')
    box.pushFromElsewhere() // GitHub is ahead, but a rebuild is only about the code already here
    const before = box.head(box.source)

    box.update('rebuild')

    expect(box.head(box.source)).toBe(before)
    expect(existsSync(box.failure)).toBe(false)
  })

  it('is a script that still parses (a typo here would only show up as an update that silently does nothing)', () => {
    expect(() => execFileSync('bash', ['-n', join(SCRIPTS, 'update-app.sh')])).not.toThrow()
    expect(() => execFileSync('bash', ['-n', join(SCRIPTS, 'setup.sh')])).not.toThrow()
  })
})
