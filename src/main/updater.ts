import { execFile, spawn } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { UpdateOutcome } from '@shared/api'
import { readJson } from './jsonFile'

/** Written into the installed app's package.json by scripts/make-app.sh. */
export interface BuildInfo {
  /** The folder the app was built from. */
  puppySource?: string
  /** The commit it was built at. */
  puppyCommit?: string
}

export type Git = (args: string[], cwd: string) => Promise<string>

export const git: Git = (args, cwd) =>
  new Promise((done, fail) => {
    execFile('git', args, { cwd, timeout: 30_000 }, (error, stdout) => (error ? fail(error) : done(stdout.trim())))
  })

export interface UpdateCheck {
  /** Commits on the remote that this copy of the source does not have yet (what a `git pull` would bring). */
  behind: number
  /** The source has moved on since this app was built, so a repackage alone would change it. */
  rebuild: boolean
  /** GitHub could not be reached, so `behind` may be out of date. */
  offline: boolean
}

export const isAvailable = (check: UpdateCheck): boolean => check.behind > 0 || check.rebuild

/** Ask git what is new. Never throws: no network just means "judge by the local source". */
export async function checkForUpdate(source: string, builtCommit: string | undefined, run: Git = git): Promise<UpdateCheck> {
  const offline = await run(['fetch', '--quiet'], source).then(() => false, () => true)
  // No upstream branch is not an error worth reporting: there is just nothing to pull.
  const behind = await run(['rev-list', '--count', 'HEAD..@{u}'], source).then((count) => Number(count) || 0, () => 0)
  const head = await run(['rev-parse', 'HEAD'], source).catch(() => undefined)
  return { behind, rebuild: head !== undefined && head !== builtCommit, offline }
}

/**
 * npm rewrites package-lock.json on some Macs (another npm version, same packages). That edit is npm's, not the person's: the update
 * script sets it aside before pulling and npm install makes it again, so it is not one of "your changes" that could block a pull.
 */
export const NPM_LOCK = 'package-lock.json'

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
const fileNames = (output: string) => output.split('\0').filter(Boolean)

/**
 * Why a pull would fail, in plain words, or null if it would not. Asked BEFORE Puppy closes: the update script only runs once the app
 * has quit, so a refusal found there leaves a Puppy that closed and came back unchanged. Two things stop a fast-forward pull: commits
 * of your own that GitHub lacks (the histories have split), and edits of yours to a file the update also changes. If git cannot say,
 * this says nothing: it only guards against a failure, and must not invent one.
 */
export async function pullBlocker(source: string, behind: number, run: Git = git): Promise<string | null> {
  const ahead = await run(['rev-list', '--count', '@{u}..HEAD'], source).then((count) => Number(count) || 0, () => 0)
  if (ahead > 0) {
    return `You have ${plural(ahead, 'change', 'changes')} in ${source} that ${ahead === 1 ? "isn't" : "aren't"} on GitHub, and GitHub has ${plural(behind, 'new one', 'new ones')}, so Puppy can't bring them together by itself. Run \`git pull --rebase\` there, then update again.`
  }
  const incoming = fileNames(await run(['diff', '--name-only', '-z', 'HEAD', '@{u}'], source).catch(() => ''))
  if (!incoming.length) return null
  const edited = fileNames(await run(['diff', '--name-only', '-z', 'HEAD'], source).catch(() => ''))
  const untracked = fileNames(await run(['ls-files', '--others', '--exclude-standard', '-z'], source).catch(() => ''))
  const yours = new Set([...edited, ...untracked].filter((file) => file !== NPM_LOCK))
  const clash = incoming.filter((file) => yours.has(file))
  if (!clash.length) return null
  const shown = clash.slice(0, 3).join(', ') + (clash.length > 3 ? ` and ${clash.length - 3} more` : '')
  return `${shown} ${clash.length === 1 ? 'has' : 'have'} changes of yours that aren't committed, and the update changes ${clash.length === 1 ? 'it' : 'them'} too. Commit or stash ${clash.length === 1 ? 'it' : 'them'} in ${source}, then update again.`
}

/** The script leaves the reason an update failed here, because by then Puppy has closed and can only say it on the next launch. */
const FAILURE_FILE = 'update-failed.txt'

/** Why the last update did not go through, once: the note is deleted as it is read. Null when the last update was fine. */
export function takeUpdateFailure(dataPath: string): string | null {
  const file = join(dataPath, FAILURE_FILE)
  let reason: string
  try {
    reason = readFileSync(file, 'utf8').trim()
    rmSync(file, { force: true })
  } catch {
    return null
  }
  return reason ? `The last update didn't go through, so this is still the old Puppy. ${reason} Details are in update.log in Puppy's data folder.` : null
}

export function describeUpdate({ behind, rebuild }: UpdateCheck): string {
  const parts: string[] = []
  if (behind > 0) parts.push(`${behind} new change${behind === 1 ? '' : 's'} on GitHub, which will be pulled`)
  if (rebuild && behind === 0) parts.push('Your source code is newer than the installed app')
  return `${parts.join('. ')}.\n\nPuppy will close, update itself and reopen. That takes about a minute.`
}

interface Deps {
  /** Folder holding the installed app's package.json (app.getAppPath()). */
  appPath: string
  /** Updating means replacing ~/Applications/Puppy.app, so it only makes sense when that is what is running. */
  packaged: boolean
  dataPath: string
  pid: number
  confirm: (message: string) => Promise<boolean>
  quit: () => void
  run?: Git
  /** Starts the hand-off script; separate so tests never launch one. */
  launch?: (script: string, args: string[], cwd: string) => void
}

const launchDetached = (script: string, args: string[], cwd: string) =>
  spawn('bash', [script, ...args], { cwd, detached: true, stdio: 'ignore' }).unref()

type Located = { source: string; commit: string | undefined } | { reason: string }

/** Where the installed app's code lives and which commit it was built at, or why we cannot tell. */
function locate(appPath: string, packaged: boolean): Located {
  if (!packaged) return { reason: 'You are running Puppy from source. Updating is for the installed Puppy.app.' }
  const { puppySource: source, puppyCommit: commit } = readJson<BuildInfo>(join(appPath, 'package.json'), {})
  if (!source) return { reason: 'This copy of Puppy does not know where its code is. Run `npm run package:mac` once from the source folder, then try again.' }
  return { source, commit }
}

/** Is there something to update to? Quietly false when updating is not possible at all (e.g. running from source). */
export async function updateAvailable({ appPath, packaged, run = git }: Pick<Deps, 'appPath' | 'packaged' | 'run'>): Promise<boolean> {
  const found = locate(appPath, packaged)
  return 'reason' in found ? false : isAvailable(await checkForUpdate(found.source, found.commit, run))
}

/**
 * "Update Puppy": pull what is new (if anything), reinstall dependencies if they
 * changed, repackage, and reopen. The work is done by scripts/update-app.sh,
 * detached, because an app cannot replace itself while it is running.
 */
export async function updatePuppy({ appPath, packaged, dataPath, pid, confirm, quit, run = git, launch = launchDetached }: Deps): Promise<UpdateOutcome> {
  const found = locate(appPath, packaged)
  if ('reason' in found) return { state: 'unavailable', reason: found.reason }
  const { source, commit: puppyCommit } = found

  const check = await checkForUpdate(source, puppyCommit, run)
  if (!isAvailable(check)) {
    return check.offline
      ? { state: 'unavailable', reason: "Could not reach GitHub to look for updates. Are you on the VPN? (Nothing new in your local code.)" }
      : { state: 'current' }
  }
  if (check.behind > 0) {
    const blocked = await pullBlocker(source, check.behind, run)
    if (blocked) return { state: 'unavailable', reason: blocked }
  }
  if (!(await confirm(describeUpdate(check)))) return { state: 'declined' }

  launch(join(source, 'scripts', 'update-app.sh'), [String(pid), join(dataPath, 'update.log'), check.behind > 0 ? 'pull' : 'rebuild'], source)
  quit()
  return { state: 'started' }
}
