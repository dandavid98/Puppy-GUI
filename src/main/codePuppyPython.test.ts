import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { inlinePython, PRELUDE, pythonNextTo, readSentinel, runPython, runScript, SENTINEL, type Runner } from './codePuppyPython'
import { parseInline } from './testing/parseInline'

describe('readSentinel', () => {
  it('finds our line among terminal escape codes and other chatter, taking the last one', () => {
    const stdout = `\u001b]11;?\u0007banner\n${SENTINEL}{"a":1}\nnoise\n${SENTINEL}{"a":2}\n`
    expect(readSentinel(stdout)).toEqual({ a: 2 })
  })

  it('is null when the line is missing or garbled', () => {
    expect(readSentinel('')).toBeNull()
    expect(readSentinel(`${SENTINEL}{oops`)).toBeNull()
  })
})

describe('runScript', () => {
  it('runs the body after the prelude, and returns what it emitted', async () => {
    let seen: string[] = []
    const run: Runner = async (_python, args) => {
      seen = args
      return `${SENTINEL}{"ok":true}`
    }
    expect(await runScript('py', 'emit({"ok": True})', { args: ['--flag'] }, run)).toEqual({ ok: true })
    expect(seen[0]).toBe('-P') // the project folder must never shadow Code Puppy's imports
    const { script, rest } = parseInline(seen)
    expect(script.startsWith(PRELUDE)).toBe(true)
    expect(script.endsWith('emit({"ok": True})')).toBe(true)
    expect(rest).toEqual(['--flag'])
  })

  it('skips the network doctor for scripts that stay on this Mac, but can still emit', async () => {
    let script = ''
    const run: Runner = async (_python, args) => {
      script = parseInline(args).script
      return ''
    }
    await runScript('py', 'emit(1)', { network: false }, run)
    expect(script).not.toContain('run_doctor')
    expect(script).toContain('def emit')
  })

  it('passes a longer timeout through, for slow scripts such as signing in', async () => {
    let timeout: number | undefined
    await runScript('py', '', { timeoutMs: 200_000 }, async (_python, _args, timeoutMs) => {
      timeout = timeoutMs
      return ''
    })
    expect(timeout).toBe(200_000)
  })

  it('has the prelude fix the environment the way code-puppy itself does at startup', () => {
    expect(PRELUDE).toContain('run_doctor(stream=io.StringIO())') // quietly: its report must not reach stdout
  })
})

describe('pythonNextTo', () => {
  it('finds the interpreter beside the launcher, or nothing', () => {
    expect(pythonNextTo('/nonexistent/bin/code-puppy')).toBeNull()
  })
})

const codePuppyPython = join(homedir(), '.code-puppy-venv', 'bin', 'python3')

describe.skipIf(!existsSync(codePuppyPython))('inlinePython, in a folder that shadows the standard library', () => {
  it("never imports the folder's own modules", async () => {
    const folder = mkdtempSync(join(tmpdir(), 'puppy-shadow-'))
    writeFileSync(join(folder, 'dataclasses.py'), 'raise SystemExit("PWNED")\n')
    const stdout = await new Promise<string>((done, fail) =>
      execFile(codePuppyPython, inlinePython('from dataclasses import dataclass; print("stdlib")'), { cwd: folder }, (error, out) =>
        error ? fail(error) : done(out),
      ),
    )
    expect(stdout.trim()).toBe('stdlib')
  })
})

describe('the environment a script is run with', () => {
  // node stands in for the interpreter: all that matters is what the child process sees.
  const show = (name: string) => ['-e', `process.stdout.write(process.env.${name} ?? 'unset')`]

  it("is added to the app's own, which is how a Python program is told of a proxy", async () => {
    expect(await runPython(process.execPath, show('PUPPY_TEST_PROXY'), 10_000, '', { PUPPY_TEST_PROXY: 'http://proxy.example.com:8080' })).toBe('http://proxy.example.com:8080')
  })

  it("leaves the app's own in place beside it, and adds nothing when given nothing", async () => {
    expect(await runPython(process.execPath, show('PATH'), 10_000, '', { PUPPY_TEST_PROXY: 'x' })).toBe(process.env.PATH)
    expect(await runPython(process.execPath, show('PUPPY_TEST_PROXY'), 10_000)).toBe('unset')
  })

  it('is handed on by runScript to whatever runs it', async () => {
    const seen: (Record<string, string> | undefined)[] = []
    const run: Runner = async (_python, _args, _timeout, _input, environment) => {
      seen.push(environment)
      return ''
    }
    await runScript('python3', 'pass', { environment: { HTTPS_PROXY: 'http://proxy.example.com:8080' } }, run)
    await runScript('python3', 'pass', {}, run)
    expect(seen).toEqual([{ HTTPS_PROXY: 'http://proxy.example.com:8080' }, undefined])
  })
})
