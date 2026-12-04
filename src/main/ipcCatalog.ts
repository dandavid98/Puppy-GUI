import { homedir } from 'node:os'
import { dialog, ipcMain, type BrowserWindow } from 'electron'
import { Invoke, Push, type AgentList, type ConnectionDraft, type CustomMcpDraft } from '@shared/api'
import { toPack } from '@shared/packs'
import type { AgentPool } from './acp/agentPool'
import type { AgentCatalog } from './agentCatalog'
import type { ConnectionService } from './connections'
import { findTokenFiles } from './envFiles'
import type { McpService } from './mcpServers'
import type { PackService } from './packService'
import { openWebPage } from './preview'
import type { SettingsStore } from './settings'

interface Deps {
  catalog: AgentCatalog
  mcp: McpService
  connections: ConnectionService
  packs: PackService
  agents: AgentPool
  settings: SettingsStore
  /** Called after a server is added or removed: starts Code Puppy again if its environment (a proxy) should now be different. */
  followServers: () => Promise<void>
  window: () => BrowserWindow | null
  push: (channel: string, payload?: unknown) => void
}

/** Where to look for a person's token files. Their home folder; a test can point it somewhere harmless. */
const searchHome = () => process.env.PUPPY_DESKTOP_SEARCH_HOME || homedir()

/** The Agents and MCP servers pages. */
export function registerCatalogIpc({ catalog, mcp, connections, packs, agents, settings, followServers, window, push }: Deps): void {
  mcp.on('changed', (state) => push(Push.mcpState, state))
  // In the background: what was asked is done, and Code Puppy starting again is not something to wait for (its status shows it).
  const follow = () => void followServers().catch(() => undefined)

  ipcMain.handle(Invoke.listAgents, () => catalog.list())
  ipcMain.handle(Invoke.setDefaultAgent, async (_event, name): Promise<AgentList> => {
    const { agents: available } = await catalog.list()
    if (!available.some((agent) => agent.name === name)) throw new Error('Code Puppy has no agent by that name.')
    const current = await catalog.use(String(name))
    settings.update({ defaultAgent: current }) // applied again at every launch: Code Puppy forgets it when Puppy quits
    await agents.restart() // each Code Puppy process reads the agent once, as it starts
    return { agents: available, current }
  })

  ipcMain.handle(Invoke.getMcpState, () => {
    void mcp.checkSignIn().catch(() => undefined) // arrives as a push
    return mcp.state
  })
  ipcMain.handle(Invoke.checkMcpServers, () => mcp.check())
  ipcMain.handle(Invoke.listMcpMarketplace, () => mcp.marketplace())
  ipcMain.handle(Invoke.addMcpServer, (_event, id) => mcp.add(String(id)))
  ipcMain.handle(Invoke.removeMcpServer, (_event, id) => {
    const state = mcp.remove(String(id))
    follow()
    return state
  })
  ipcMain.handle(Invoke.setMcpServerEnabled, (_event, id, enabled) => mcp.setEnabled(String(id), enabled === true))
  ipcMain.handle(Invoke.signInToMcp, () => mcp.signIn())
  ipcMain.handle(Invoke.listMcpCatalog, () => mcp.catalog())

  ipcMain.handle(Invoke.listPacks, () => packs.list())
  ipcMain.handle(Invoke.savePack, (_event, pack) => {
    const checked = toPack(pack)
    if (!checked) throw new Error('That is not a usable pack: check its id, name, description and instructions.')
    packs.save(checked)
    return packs.list()
  })
  ipcMain.handle(Invoke.removePack, (_event, id) => packs.remove(String(id)))
  ipcMain.handle(Invoke.searchPacks, (_event, query) => packs.search(String(query ?? '')))
  ipcMain.handle(Invoke.installPack, async (_event, id) => (await packs.install(String(id)), packs.list()))
  ipcMain.handle(Invoke.publishPack, async (_event, id, access) => (await packs.publish(String(id), access), packs.list()))

  ipcMain.handle(Invoke.listConnections, () => connections.list())
  ipcMain.handle(Invoke.findConnectionFiles, () => findTokenFiles(searchHome()))
  ipcMain.handle(Invoke.inspectConnectionFile, (_event, file) => connections.inspectFile(String(file)))
  ipcMain.handle(Invoke.previewConnection, (_event, draft) => connections.preview((draft ?? {}) as ConnectionDraft))
  ipcMain.handle(Invoke.addConnection, (_event, draft) => connections.add((draft ?? {}) as ConnectionDraft))
  ipcMain.handle(Invoke.removeConnection, (_event, id) => connections.remove(String(id)))
  ipcMain.handle(Invoke.openConnectionRenewal, async (_event, id) => {
    const url = connections.renewalUrl(String(id))
    if (!url) throw new Error('That connection has no renewal page.')
    await openWebPage(url)
  })
  ipcMain.handle(Invoke.renewConnection, (_event, id) => connections.renew(String(id)))
  ipcMain.handle(Invoke.chooseConnectionFile, async () => {
    const parent = window()
    // Hidden files shown: tokens live in files like .env.local. Starts in the home folder, and says what to look for.
    const options = {
      title: 'Choose the file that holds the token',
      message: 'Look for a file named .env or .env.local, usually inside your project\'s folder.',
      defaultPath: searchHome(),
      properties: ['openFile' as const, 'showHiddenFiles' as const],
    }
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    return result.canceled ? null : result.filePaths[0]
  })
  ipcMain.handle(Invoke.addMcpCatalogServer, (_event, id, values) =>
    mcp.addFromCatalog(String(id), values && typeof values === 'object' ? (values as Record<string, unknown>) : {}),
  )
  ipcMain.handle(Invoke.addCustomMcpServer, async (_event, draft) => {
    const state = await mcp.addCustom((draft && typeof draft === 'object' ? draft : {}) as CustomMcpDraft)
    follow()
    return state
  })
}
