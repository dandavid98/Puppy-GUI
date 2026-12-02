import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { McpServer } from '@agentclientprotocol/sdk'
import type { McpCatalogEntry } from '@shared/api'
import type { Catalog, CatalogTemplate } from './mcpCatalog'
import type { Marketplace, MarketplaceToken, McpServerConfig } from './mcpMarketplace'
import { McpService, type McpSources } from './mcpServers'
import { McpVault, type Cipher } from './mcpVault'

/** Shared by the tests of the MCP server list: fakes for the marketplace, the catalog and the Keychain, and a service built on them in a temp folder. */

export const TOKEN = 'eyJhbGciOiJSUzI1NiJ9.eyJleHAiOjk5OTk5OTk5OTl9.signature-part'
export const KEY = 'ghp_super-secret-key-123'

export const config = (id: string, overrides: Partial<McpServerConfig> = {}): McpServerConfig => ({
  id,
  name: id,
  displayName: id.toUpperCase(),
  type: 'http',
  url: `https://${id}.walmart.com/mcp`,
  headers: { 'WM_SVC.NAME': id, Authorization: 'Bearer $PUPPY_MARKETPLACE_TOKEN' },
  ...overrides,
})

export function fakeMarket(token: MarketplaceToken = { token: TOKEN, expiresAt: null }) {
  const calls = { token: 0, list: 0, signIn: 0 }
  const market: Marketplace = {
    list: async () => {
      calls.list++
      return [{ id: 'a', displayName: 'A', description: '', tags: [], author: '', verified: true }]
    },
    config: async (id) => (id === 'gone' ? null : config(id)),
    token: async () => {
      calls.token++
      return token
    },
    signIn: async () => {
      calls.signIn++
      return { token: TOKEN, expiresAt: null }
    },
  }
  return { market, calls }
}

export const entry = (id: string, overrides: Partial<McpCatalogEntry> = {}): McpCatalogEntry => ({
  id,
  displayName: id.toUpperCase(),
  description: '',
  category: 'Development',
  tags: [],
  verified: true,
  fields: [],
  unavailable: null,
  deprecated: false,
  ...overrides,
})

export const github: CatalogTemplate = {
  entry: entry('github', {
    fields: [
      { name: 'repo_dir', label: 'Repository folder', default: '/tmp', required: false, secret: false },
      { name: 'GITHUB_TOKEN', label: 'GITHUB_TOKEN', default: '', required: true, secret: true },
    ],
  }),
  name: 'github',
  spec: { type: 'stdio', command: 'npx', args: ['-y', 'server-github', '${repo_dir}'], env: { GITHUB_PERSONAL_ACCESS_TOKEN: '$GITHUB_TOKEN' } },
}
export const files: CatalogTemplate = { entry: entry('filesystem'), name: 'filesystem', spec: { type: 'stdio', command: 'npx', args: ['-y', 'server-filesystem', '/tmp'], env: {} } }
export const docker: CatalogTemplate = { entry: entry('docker', { unavailable: 'Needs docker' }), name: 'docker', spec: { type: 'stdio', command: 'npx', args: [], env: {} } }

export function fakeCatalog(fail: string | null = null) {
  const checked: McpServer[] = []
  /** What each check was given to run with, beside the server: undefined when it was given nothing extra. */
  const environments: (Record<string, string> | undefined)[] = []
  const catalog: Catalog = {
    list: async () => [github, files, docker],
    check: async (server, environment) => {
      checked.push(server)
      environments.push(environment)
      if (fail) throw new Error(fail)
      return 3
    },
  }
  return { catalog, checked, environments }
}

/** Reversible and obviously not plain text: enough to show nothing is written in the clear. */
export const cipher: Cipher = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from([...plain].reverse().join('')),
  decryptString: (sealed) => [...sealed.toString()].reverse().join(''),
}

export function setup({
  market = fakeMarket().market,
  catalog = fakeCatalog().catalog,
  now = Date.now,
  reach = (async () => 'answers') as McpSources['reach'],
  route = (async () => 'DIRECT') as McpSources['route'],
  env = {} as NodeJS.ProcessEnv, // not this machine's own, which would make a test depend on where it runs
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'puppy-mcp-'))
  const paths = { servers: join(dir, 'mcp-servers.json'), secrets: join(dir, 'mcp-secrets.json') }
  const make = () => new McpService(paths.servers, { market, catalog, reach, route, env, vault: new McpVault(paths.secrets, cipher) }, now)
  return { service: make(), make, paths, onDisk: () => safeRead(paths.servers) + safeRead(paths.secrets) }
}

export const safeRead = (path: string) => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}
