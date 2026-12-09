import { existsSync, mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { app, BrowserWindow, nativeTheme, powerMonitor, session, shell } from 'electron'
import { AgentPool } from './acp/agentPool'
import { PuppyAgent } from './acp/puppyAgent'
import { Push } from '@shared/api'
import { PermissionLevels } from './acp/permissionLevels'
import { ModelFallback } from './modelFallback'
import { AgentCatalog } from './agentCatalog'
import { ConnectionService } from './connections'
import { bounceDock } from './dockBounce'
import { Dictation, usableHelper } from './dictation'
import { openRenewalPage } from './renewalWindow'
import { FolderStore } from './folders'
import { KeychainCipher, keychainStore } from './keychainCipher'
import { applyTheme, registerIpc } from './ipc'
import { registerCatalogIpc } from './ipcCatalog'
import { registerDictationIpc } from './ipcDictation'
import { locateCodePuppy } from './locateCodePuppy'
import { CodePuppyCatalog } from './mcpCatalog'
import { CodePuppyMarketplace } from './mcpMarketplace'
import { McpService } from './mcpServers'
import { npmRegistry } from './mcpSpec'
import { McpVault } from './mcpVault'
import { readContextLengths } from './modelCatalog'
import { Organizer } from './organizer'
import { BUILTIN_PACKS } from './builtinPacks'
import { CodePuppyPackMarketplace } from './packMarketplace'
import { PackService } from './packService'
import { chatRulesMd } from '@shared/presentation'
import { PackStore, packPaths, writeRules } from './packs'
import { allowLocalFraming, handlePreviewProtocol, registerPreviewScheme } from './preview'
import { denyDevicePermissions } from './sitePermissions'
import { pythonNextTo } from './codePuppyPython'
import { QuotaService } from './quota'
import { resolveRedirects } from './redirects'
import { SessionIndex } from './sessionIndex'
import { SettingsStore } from './settings'
import { reachUrl } from './localServer'
import { AgentEnvironment } from './agentEnvironment'
import { routeOverrides, systemRoute } from './proxyRoutes'
import { loginShellPath } from './shellPath'
import { updateAvailable } from './updater'
import { UpdateWatch } from './updateWatch'
import { VpnWatch } from './vpn'
import { Workspace } from './workspace'

let mainWindow: BrowserWindow | null = null
// The mic button's engine. Not made in whenReady: closing or reloading the window has to be able to stop it, and a window is made before and after.
// PUPPY_DESKTOP_DICTATION_FILE is for tests: the helper reads that recording instead of listening, so nobody has to speak.
const dictation = new Dictation(usableHelper({ mainDir: __dirname, platform: process.platform, systemVersion: process.getSystemVersion() }), {
  audioFile: process.env.PUPPY_DESKTOP_DICTATION_FILE,
})
const ICON_PNG = join(__dirname, '../../build/icon.png')

// Lets E2E tests run against a throwaway profile instead of real chats.
if (process.env.PUPPY_DESKTOP_USER_DATA) app.setPath('userData', process.env.PUPPY_DESKTOP_USER_DATA)

/** The Keychain item holding the key to MCP servers' saved keys. A test profile gets its own, so it never touches the real one. */
const keychainService = () => (process.env.PUPPY_DESKTOP_USER_DATA ? `Puppy MCP keys (${basename(process.env.PUPPY_DESKTOP_USER_DATA)})` : 'Puppy MCP keys')
registerPreviewScheme() // must happen before the app is ready

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: 'Puppy',
    titleBarStyle: 'hiddenInset', // frameless look: traffic lights float over the sidebar
    trafficLightPosition: { x: 16, y: 18 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1d1b' : '#faf9f7',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  window.once('ready-to-show', () => window.show())

  // Links in answers open in the user's browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window.webContents.getURL()) {
      event.preventDefault()
      if (/^https?:/.test(url)) void shell.openExternal(url)
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void window.loadFile(join(__dirname, '../renderer/index.html'))
  return window
}

function openWindow(): void {
  mainWindow = createWindow()
  mainWindow.on('closed', () => {
    mainWindow = null
    dictation.stop() // nobody is left to read what it hears
  })
  mainWindow.webContents.on('did-start-loading', () => dictation.stop()) // a reload, likewise
  mainWindow.webContents.on('render-process-gone', () => dictation.stop())
}

// One Puppy per data folder: two copies would fight over sessions.json and one code-puppy.
const isFirstInstance = app.requestSingleInstanceLock()
if (!isFirstInstance) app.quit()
app.on('second-instance', () => {
  if (mainWindow?.isMinimized()) mainWindow.restore()
  mainWindow?.focus()
})

void app.whenReady().then(() => {
  if (!isFirstInstance) return
  // Before anything starts: Code Puppy, its shell commands and the MCP servers it runs need the Terminal's PATH, not Finder's.
  process.env.PATH = loginShellPath()
  const data = app.getPath('userData')
  const info = { version: __PUPPY_VERSION__, dataPath: data, logPath: join(data, 'code-puppy.log') }
  const settings = new SettingsStore(join(data, 'settings.json'))
  applyTheme(settings.get())
  /** code-puppy's own Python: quota, agents and the MCP marketplace all go through it. Null when Code Puppy is not installed. */
  const python = () => {
    try {
      return pythonNextTo(locateCodePuppy())
    } catch {
      return null // its users all promise to cope with null; a throw here was an unhandled rejection in each
    }
  }

  // The agent chosen in Puppy lasts only as long as Puppy's process, so it is chosen again before Code Puppy starts.
  const catalog = new AgentCatalog(python)
  const chosenAgent = settings.get().defaultAgent
  const agentChosen = chosenAgent ? catalog.use(chosenAgent) : Promise.resolve()
  const routeInTest = routeOverrides(process.env.PUPPY_DESKTOP_PROXY_ROUTES) // a test cannot change the system's rules
  const mcp = new McpService(join(data, 'mcp-servers.json'), {
    market: new CodePuppyMarketplace(python),
    catalog: new CodePuppyCatalog(python, npmRegistry()),
    vault: new McpVault(join(data, 'mcp-secrets.json'), new KeychainCipher(keychainStore(keychainService()))),
    resolveUrl: resolveRedirects,
    reach: (url, proxy) => reachUrl(url, 3_000, proxy ?? undefined),
    // Walmart's network sends some addresses through a proxy (its PAC file says which); Chromium's resolver reads it, as a browser does.
    route: (url) => systemRoute(async (asked) => routeInTest?.(asked) ?? session.defaultSession.resolveProxy(asked), url),
    env: process.env,
  })

  const connections = new ConnectionService(join(data, 'connections.json'), {
    walmart: () => mcp.signInDetails(),
    githubKey: () => mcp.savedKey('github', 'GITHUB_TOKEN'),
    renewalPage: openRenewalPage,
  })

  // One Code Puppy per project folder; chats and scratch sessions share the one started in the chat folder.
  const chatDir = join(data, 'chat-workspace')
  const levels = new PermissionLevels()
  // Code Puppy takes a proxy from its environment, once, as it starts: the servers of the person's own that the network sends through one need it.
  const agentEnvironment = new AgentEnvironment(() => mcp.proxyEnvironment(), () => agents.restart())
  const beforeAgentStarts = async () => {
    await agentEnvironment.refresh()
    await agentChosen
  }
  const agents: AgentPool = new AgentPool((folder) => new PuppyAgent(locateCodePuppy, folder, info.logPath, info.version, beforeAgentStarts, (sessionId) => levels.get(sessionId), () => agentEnvironment.get()), chatDir)
  const index = new SessionIndex(join(data, 'sessions.json'))
  // The user's real quota, read through code-puppy's own Python (never touching their token).
  const quota = new QuotaService(python)
  const fallback = new ModelFallback(
    () => settings.get().modelFallback,
    (sessionId) => workspace.modelOf(sessionId),
    (notification) => mainWindow?.webContents.send(Push.sessionUpdate, notification),
    () => ({ names: workspace.modelNames(), burnRates: quota.rates }),
  )
  const packs = new PackService(new PackStore(packPaths(data), BUILTIN_PACKS), new CodePuppyPackMarketplace(python), mcp)
  const workspace: Workspace = new Workspace(agents, index, settings, chatDir, () => readContextLengths(), (include) => mcp.sessionServers(include), levels, fallback, packs)
  const organizer = new Organizer(index, new FolderStore(join(data, 'folders.json')))

  workspace.on('turn', () => quota.refreshSoon())
  workspace.on('finished', bounceDock(app.dock, () => mainWindow?.isFocused() ?? false)) // a reply done while you are elsewhere: the Dock icon hops once

  const previewDir = join(data, 'previews')
  handlePreviewProtocol(() => [previewDir, ...workspace.roots])
  allowLocalFraming(session.defaultSession)
  denyDevicePermissions(session.defaultSession)
  const vpn = new VpnWatch()
  const updates = new UpdateWatch(() => updateAvailable({ appPath: app.getAppPath(), packaged: app.isPackaged }))
  registerIpc({ agents, fallback, workspace, organizer, settings, quota, vpn, updates, info, previewDir, window: () => mainWindow })
  registerCatalogIpc({ catalog, mcp, connections, packs, agents, settings, followServers: () => agentEnvironment.follow(), window: () => mainWindow, push: (channel, payload) => mainWindow?.webContents.send(channel, payload) })
  registerDictationIpc(dictation, (channel, payload) => mainWindow?.webContents.send(channel, payload))
  openWindow()
  mkdirSync(chatDir, { recursive: true }) // the home process starts in it
  writeRules(chatDir, chatRulesMd()) // a plain chat is told how to show data; a pack's chats are, through the pack's own rules
  void agents.home.context().catch(() => undefined) // warm up now; errors reach the UI via status events
  void mcp.sessionServers() // reads the marketplace sign-in now, so the first chat does not wait for it
  quota.start()
  void vpn.check() // so a launch off the VPN says so straight away
  updates.start() // and so a waiting update gets its badge
  // Tokens that renew themselves get a quiet try in their last day: a minute after launch (out of startup's way), then every quarter hour.
  const renewTokens = () => void connections.renewDue().catch(() => undefined)
  const firstRenewal = setTimeout(renewTokens, 60_000)
  const renewals = setInterval(renewTokens, 15 * 60_000)
  // Timers do not count the time a Mac spends asleep, so the reset-time refresh can wake up late: read again on wake.
  powerMonitor.on('resume', () => {
    quota.refreshSoon()
    void vpn.check() // a laptop lid closed at the office wakes up at home
    void updates.check()
    renewTokens() // a token can end over a weekend asleep
  })

  if (app.dock && existsSync(ICON_PNG)) app.dock.setIcon(ICON_PNG) // dev runs show the puppy, not Electron's atom
  app.on('activate', () => mainWindow ?? openWindow())
  app.on('before-quit', () => {
    clearTimeout(firstRenewal)
    clearInterval(renewals)
    quota.stop()
    vpn.stop()
    updates.stop()
    dictation.dispose()
    agents.stop()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
