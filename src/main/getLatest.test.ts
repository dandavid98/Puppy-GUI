import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sandbox } from './scriptTestKit'

/** scripts/get-latest.sh, run the way the README's one paste runs it: fetched from "GitHub" and run from the code folder. */
describe('scripts/get-latest.sh: the one paste that brings any teammate fully up to date', () => {
  it('brings an open, edited, out-of-date Puppy level with GitHub, losing nothing, and clears out the old copy it was showing', () => {
    const box = sandbox('works')
    box.openPuppy()
    box.commitHere() // a commit of their own
    box.editHere('notes.txt', 'my own edit\n') // an edit to a file the update changes
    box.pushFromElsewhere()
    const oldCopy = join(box.home, 'Desktop', 'Puppy.app') // the one in their Dock, which updates never reach
    const installed = join(box.home, 'Applications', 'Puppy.app')
    const someoneElses = join(box.home, 'Downloads', 'Puppy Tracker.app')
    box.plantCopy(oldCopy)
    box.plantCopy(installed)
    box.plantCopy(someoneElses, 'com.example.tracker')

    const said = box.getLatest()

    expect(box.puppyIsOpen()).toBe(false) // quit first: an open old copy is what kept "update ready" on screen
    expect(box.git('rev-parse', 'HEAD~1')).toBe(box.upstream()) // GitHub's code, their commit on top
    expect(box.git('stash', 'show', '-p')).toContain('my own edit') // their edit, set aside
    expect(said).toContain('git stash pop')
    expect(existsSync(oldCopy)).toBe(false)
    expect(readdirSync(join(box.home, '.Trash')).some((name) => name.startsWith('Puppy (old copy'))).toBe(true) // in the Trash, not deleted
    expect(said).toContain(`Moved to the Trash: ${oldCopy}`)
    expect(existsSync(installed)).toBe(true) // the copy updates install to stays
    expect(existsSync(someoneElses)).toBe(true) // another app, whatever it is called, is not Puppy
    expect(box.calls()).toContain('setup ran')
  })

  it('with nothing to do, touches nothing, and still installs', () => {
    const box = sandbox('works')
    const before = box.head(box.source)

    const said = box.getLatest()

    expect(box.head(box.source)).toBe(before)
    expect(box.calls()).not.toContain('osascript') // Puppy was not open: nothing to quit
    expect(said).toContain('None found.')
    expect(box.calls()).toContain('setup ran')
  })

  it('leaves build leftovers inside the code folder alone: nobody opens those', () => {
    const box = sandbox('works')
    const leftover = join(box.source, 'dist', 'Puppy.app')
    box.plantCopy(leftover)

    box.getLatest()

    expect(existsSync(leftover)).toBe(true)
  })
})
