import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { read, sandbox, SCRIPTS } from './scriptTestKit'

describe('scripts/update-app.sh', () => {
  it('when GitHub cannot be reached, leaves the reason for the reopened app, and still reopens the old one', () => {
    const box = sandbox('works')
    box.goOffline()

    box.update('pull')

    expect(read(box.failure)).toMatch(/could not reach GitHub/i)
    expect(box.calls()).toContain('open ') // Puppy comes back, the old one
    expect(box.calls()).toContain('The update failed')
  })

  it('sets your uncommitted edits aside rather than stopping, keeps them in git stash, and says how to get them back', () => {
    const box = sandbox('works')
    box.editHere('notes.txt', 'my own edit\n') // seen on a teammate's Mac: edits to the very files updates change
    box.pushFromElsewhere()

    box.update('pull')

    expect(existsSync(box.failure)).toBe(false)
    expect(box.head(box.source)).toBe(box.upstream())
    expect(read(box.setAside)).toContain('Your uncommitted edits to notes.txt were set aside')
    expect(read(box.setAside)).toContain('git stash pop')
    expect(box.git('stash', 'show', '-p')).toContain('my own edit') // nothing lost
  })

  it('puts your own commits back on top of the new code', () => {
    const box = sandbox('works')
    box.commitHere() // a file GitHub does not touch
    box.pushFromElsewhere()

    box.update('pull')

    expect(existsSync(box.failure)).toBe(false)
    expect(box.git('rev-parse', 'HEAD~1')).toBe(box.upstream()) // GitHub's code, with yours on top
    expect(box.read('mine.txt')).toBe('mine\n')
    expect(read(box.setAside)).toContain('put back on top')
  })

  it('keeps clashing commits of yours on a branch of their own, and brings this copy level with GitHub', () => {
    const box = sandbox('works')
    box.commitHere('notes.txt') // the same file GitHub changes: cannot be replayed
    box.pushFromElsewhere()
    const mine = box.head(box.source)

    box.update('pull')

    expect(existsSync(box.failure)).toBe(false)
    expect(box.head(box.source)).toBe(box.upstream())
    const saved = read(box.setAside).match(/branch (puppy-saved-[\d-]+)/)?.[1]
    expect(saved).toBeDefined()
    expect(box.git('rev-parse', saved ?? '')).toBe(mine) // nothing lost
    expect(box.git('status', '--porcelain')).toBe('') // and no half-done replay left behind
  })

  it('says nothing was set aside when nothing had to be', () => {
    const box = sandbox('works')
    box.editHere('mine.txt', 'an edit the update does not touch\n')
    box.pushFromElsewhere()

    box.update('pull')

    expect(box.head(box.source)).toBe(box.upstream())
    expect(existsSync(box.setAside)).toBe(false)
    expect(box.read('mine.txt')).toContain('does not touch') // left exactly where it was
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

  it('on success, says nothing is wrong, and clears old news', () => {
    const box = sandbox('works')
    writeFileSync(box.failure, 'An old problem.\n')
    writeFileSync(box.setAside, 'An old note.\n')
    box.pushFromElsewhere()

    box.update('pull')

    expect(existsSync(box.failure)).toBe(false)
    expect(existsSync(box.setAside)).toBe(false)
    expect(box.head(box.source)).toBe(box.upstream()) // pulled
    expect(box.calls()).toContain('Puppy is up to date')
    expect(box.calls()).toContain('open ')
  })

  it('sets aside npm\'s own rewrite of package-lock.json, which would otherwise stop the pull, and installs what the new lock asks for', () => {
    const box = sandbox('works')
    box.editHere('package-lock.json', '{ "lockfileVersion": 3, "rewritten by": "another npm" }\n') // seen on a teammate\'s Mac
    box.pushFromElsewhere('package-lock.json') // and the update changes the lock too

    box.update('pull')

    expect(existsSync(box.failure)).toBe(false)
    expect(box.head(box.source)).toBe(box.upstream())
    expect(existsSync(box.setAside)).toBe(false) // npm's edit is npm's: nothing of yours was set aside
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
    for (const script of ['setup.sh', 'catch-up.sh', 'tool-path.sh', 'make-app.sh']) expect(() => execFileSync('bash', ['-n', join(SCRIPTS, script)])).not.toThrow()
  })
})

describe('scripts/tool-path.sh: where the scripts find node, even from an app opened in Finder', () => {
  const pathWith = (home: string) =>
    execFileSync('bash', ['-c', 'set -euo pipefail; source scripts/tool-path.sh; echo "$PATH"'], {
      cwd: process.cwd(),
      env: { HOME: home, PATH: '/usr/bin:/bin' }, // what Finder gives: nothing from your shell's startup files
      encoding: 'utf8',
    }).trim().split(':')

  it('finds nvm\'s newest node, by version and not by alphabet (v9 sorts after v24 as text)', () => {
    const home = mkdtempSync(join(tmpdir(), 'puppy-nvm-'))
    for (const version of ['v9.0.0', 'v24.22.3', 'v20.1.0']) mkdirSync(join(home, '.nvm', 'versions', 'node', version, 'bin'), { recursive: true })
    const path = pathWith(home)
    expect(path).toContain(join(home, '.nvm', 'versions', 'node', 'v24.22.3', 'bin'))
    expect(path.filter((dir) => dir.includes('.nvm'))).toHaveLength(1)
  })

  it('without nvm, is what was already there and then the usual folders, and does not fail under strict mode', () => {
    const home = mkdtempSync(join(tmpdir(), 'puppy-nonvm-'))
    expect(pathWith(home)).toEqual(['/usr/bin', '/bin', join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'])
  })

  it('puts nvm\'s node ahead of ~/.local/bin, where a nodejs-wheel wrapper may sit, and your own PATH ahead of both', () => {
    const home = mkdtempSync(join(tmpdir(), 'puppy-both-'))
    const nvm = join(home, '.nvm', 'versions', 'node', 'v24.22.3', 'bin')
    mkdirSync(nvm, { recursive: true })
    const path = pathWith(home)
    expect(path.indexOf('/usr/bin')).toBeLessThan(path.indexOf(nvm))
    expect(path.indexOf(nvm)).toBeLessThan(path.indexOf(join(home, '.local', 'bin')))
  })
})

