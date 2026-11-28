import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentStatus } from '@shared/api'
import { PuppyAgent } from './puppyAgent'

interface Fake {
  /** Milliseconds before answering `initialize`; null never answers. */
  answerAfter?: number | null
  ignoreSigterm?: boolean
  exitCode?: number
}

/**
 * A stand-in `code-puppy` (no python3 beside it, so it is launched directly with
 * `--acp`). It logs its pid to stderr, which PuppyAgent copies into its log.
 */
function fakeCodePuppy({ answerAfter = 0, ignoreSigterm = false, exitCode }: Fake): { binary: string; log: string } {
  const dir = mkdtempSync(join(tmpdir(), 'puppy-agent-'))
  const binary = join(dir, 'code-puppy')
  const script = `
process.stderr.write('PID ' + process.pid + '\\n')
${ignoreSigterm ? "process.on('SIGTERM', () => {})" : ''}
${exitCode === undefined ? '' : `process.exit(${exitCode})`}
let buffered = ''
process.stdin.on('data', (chunk) => {
  buffered += chunk
  for (let end; (end = buffered.indexOf('\\n')) >= 0; buffered = buffered.slice(end + 1)) {
    const message = JSON.parse(buffered.slice(0, end))
    if (message.method !== 'initialize' || ${answerAfter === null}) continue
    const reply = { jsonrpc: '2.0', id: message.id, result: { protocolVersion: message.params.protocolVersion, agentCapabilities: {}, authMethods: [] } }
    setTimeout(() => process.stdout.write(JSON.stringify(reply) + '\\n'), ${answerAfter ?? 0})
  }
})
setInterval(() => {}, 1 << 30)
`
  writeFileSync(binary, `#!${process.execPath}\n${script}`)
  chmodSync(binary, 0o755)
  return { binary, log: join(dir, 'code-puppy.log') }
}

const agents: PuppyAgent[] = []

function agentFor(fake: Fake): { agent: PuppyAgent; log: string; statuses: AgentStatus[] } {
  const { binary, log } = fakeCodePuppy(fake)
  const agent = new PuppyAgent(() => binary, tmpdir(), log, 'test')
  const statuses: AgentStatus[] = []
  agent.on('status', (status) => statuses.push(status))
  agents.push(agent)
  return { agent, log, statuses }
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function pidIn(log: string): Promise<number> {
  for (let tries = 0; tries < 100; tries++) {
    const match = /PID (\d+)/.exec(readFileSync(log, { encoding: 'utf8', flag: 'a+' }))
    if (match) return Number(match[1])
    await sleep(20)
  }
  throw new Error('the fake never started')
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

afterEach(() => {
  for (const agent of agents.splice(0)) agent.stop()
})

describe('PuppyAgent', () => {
  it('starts, and reports ready once Code Puppy answers initialize', async () => {
    const { agent, statuses } = agentFor({})
    await agent.context()
    expect(statuses.map((status) => status.state)).toEqual(['starting', 'ready'])
  })

  it('survives Restart clicked while Code Puppy is still starting', async () => {
    const { agent } = agentFor({ answerAfter: 400 })
    const first = agent.context()
    first.catch(() => undefined) // the abandoned attempt rejects; that is expected
    await sleep(100)
    await agent.restart()
    expect(agent.status).toEqual({ state: 'ready' })
  })

  it('gives up with an error when Code Puppy never answers initialize', async () => {
    const { agent } = agentFor({ answerAfter: null })
    agent.startTimeoutMs = 200
    await expect(agent.context()).rejects.toThrow(/too long to start/)
    expect(agent.status.state).toBe('error')
  })

  it('kills a Code Puppy that ignores SIGTERM', async () => {
    const { agent, log } = agentFor({ answerAfter: null, ignoreSigterm: true })
    agent.stopGraceMs = 100
    agent.context().catch(() => undefined)
    const pid = await pidIn(log)
    await sleep(150) // let it install its SIGTERM handler
    agent.stop()
    await sleep(400)
    expect(alive(pid)).toBe(false)
  })

  it('forgets a crash once stopped, so Restart clears the error', async () => {
    const { agent } = agentFor({ exitCode: 1 })
    await expect(agent.context()).rejects.toThrow()
    expect(agent.status.state).toBe('error')
    agent.stop()
    expect(agent.status.state).not.toBe('error')
  })

  it('reports a missing Code Puppy as an error instead of hanging', async () => {
    const agent = new PuppyAgent(() => '/nonexistent/code-puppy', tmpdir(), join(mkdtempSync(join(tmpdir(), 'puppy-agent-')), 'log'), 'test')
    agents.push(agent)
    await expect(agent.context()).rejects.toThrow()
    expect(agent.status.state).toBe('error')
  })
})
