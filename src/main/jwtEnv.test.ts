import { describe, expect, it } from 'vitest'
import { parseEnv, setEnvValues } from './envFile'
import { readToken } from './jwt'

const jwt = (claims: object) => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`

describe('readToken', () => {
  it('reads the expiry and whose it is', () => {
    expect(readToken(jwt({ exp: 1_800_000_000, email: 'a@walmart.com', sub: 'x' }))).toEqual({ expiresAtMs: 1_800_000_000_000, account: 'a@walmart.com' })
    expect(readToken(jwt({ sub: 'b@walmart.com' }))).toEqual({ expiresAtMs: null, account: 'b@walmart.com' }) // an email-shaped subject
    expect(readToken(jwt({ exp: 'soon', sub: 'a-guid' }))).toEqual({ expiresAtMs: null, account: null })
  })

  it('is null for anything that is not a JWT', () => {
    for (const text of ['ghp_abcdefghijklmnopqrstuvwxyz0123456789', '', 'a.b.c', 'only.two']) expect(readToken(text)).toBeNull()
  })
})

describe('parseEnv', () => {
  it('reads plain, exported and quoted values, skips comments, and lets the last repeat win', () => {
    const text = ['# a comment', 'PW_BASE_URL="https://pw.example.com"', "export PW_EMAIL='me@walmart.com'", 'PLAIN=value # note', 'EMPTY=', 'not a line', 'PLAIN=final', 'WIN=\r'].join('\r\n')
    expect(parseEnv(text)).toEqual({ PW_BASE_URL: 'https://pw.example.com', PW_EMAIL: 'me@walmart.com', PLAIN: 'final', EMPTY: '', WIN: '' })
  })

  it('keeps a # inside quotes and an = inside a value', () => {
    expect(parseEnv('A="x # y"\nB=k=v==')).toEqual({ A: 'x # y', B: 'k=v==' })
  })
})

describe('setEnvValues', () => {
  it('replaces every assignment of a name, keeps export, comments and other lines, and adds what is missing', () => {
    const text = ['# PW_TOKEN="an old example"', 'export PW_TOKEN="old"', 'PW_BASE_URL="https://pw.example.com"', 'PW_TOKEN=older', ''].join('\n')
    const written = setEnvValues(text, { PW_TOKEN: 'new.jwt.value', PW_EMAIL: 'me@walmart.com' })
    expect(written).toBe(['# PW_TOKEN="an old example"', 'export PW_TOKEN="new.jwt.value"', 'PW_BASE_URL="https://pw.example.com"', 'PW_TOKEN="new.jwt.value"', 'PW_EMAIL="me@walmart.com"', ''].join('\n'))
    expect(parseEnv(written)).toMatchObject({ PW_TOKEN: 'new.jwt.value', PW_EMAIL: 'me@walmart.com' })
  })

  it('writes an empty file as just the new lines, and refuses a value it could not write back safely', () => {
    expect(setEnvValues('', { A: '1' })).toBe('A="1"\n')
    for (const bad of ['has"quote', 'two\nlines', 'back\\slash']) expect(() => setEnvValues('A=1', { A: bad })).toThrow(/will not write/)
    expect(() => setEnvValues('', { 'NOT A NAME': 'x' })).toThrow(/not a NAME/)
  })
})
