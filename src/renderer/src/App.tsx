import { useCallback, useEffect, useMemo, useState } from 'react'
import { Banners, TopBar } from './components/TopBar'
import { Home } from './components/Home'
import { DEFAULT_CONTEXT_LENGTH } from '@shared/limits'
import { FilePathContext } from './components/filePathContext'
import { PreviewContext } from './components/previewContext'
import { PreviewPanel } from './components/PreviewPanel'
import { AgentsView } from './components/AgentsView'
import { CanvasPanel } from './components/CanvasPanel'
import { ContextMeter } from './components/ContextMeter'
import { McpView } from './components/McpView'
import { ModelPicker } from './components/ModelPicker'
import { PacksView } from './components/PacksView'
import { PackSourcesBanner } from './components/PackSourcesBanner'
import { PermissionPicker } from './components/PermissionPicker'
import { SettingsView } from './components/SettingsView'
import { Sidebar } from './components/Sidebar'
import { ThreadView } from './components/ThreadView'
import { packCommands } from './lib/commands'
import { recentFolders } from './lib/format'
import { tweakPrompt } from './lib/rewrite'
import { useCanvas } from './state/canvas'
import { chatMarks } from './state/chatMarks'
import { usePuppy } from './state/usePuppy'
import { shownModel } from './state/store'

export function App() {
  const { state, actions } = usePuppy()
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const inSettings = state.view === 'settings'
  const thread = state.view === 'conversation' && state.activeId ? state.threads[state.activeId] : null
  const summary = state.sessions.find((session) => session.sessionId === state.activeId)
  const firstMessage = thread?.items.find((item) => item.type === 'user')
  const title = summary?.title ?? (firstMessage && 'text' in firstMessage ? firstMessage.text : null)
  const marks = useMemo(() => chatMarks(state.threads, state.unread), [state.threads, state.unread])
  const pack = state.packs.find((candidate) => candidate.id === (thread ? thread.packId : state.newChatPack))
  const commands = useMemo(() => [...packCommands(pack?.shortcuts ?? []), ...state.commands], [pack, state.commands])
  const { canvas, open: openCanvas } = useCanvas(thread ?? undefined, (text) => void actions.send(text), actions.editReply)
  // Chats only (in a code session, forgetting would not undo what was done to files), and never mid-reply.
  const edits =
    thread?.kind === 'chat' && !thread.running && !thread.replaying
      ? {
          editReply: (reply: Parameters<typeof actions.editReply>[1], text: string) => actions.editReply(thread, reply, text),
          resend: (message: Parameters<typeof actions.resend>[1], text: string) => actions.resend(thread, message, text),
          openCanvas: (reply: Parameters<typeof openCanvas>[0]) => {
            actions.closePreview()
            openCanvas(reply)
          },
          tweak: (tweak: Parameters<typeof tweakPrompt>[0]) => void actions.send(tweakPrompt(tweak)),
        }
      : undefined

  // Cmd+N: new conversation. Cmd+,: settings. Esc: close Settings, or stop the running turn.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        actions.newConversation(state.mode)
      } else if (event.metaKey && event.key === ',') {
        event.preventDefault()
        actions.openSettings()
      } else if (event.key === 'Escape' && inSettings && !document.querySelector('dialog[open]')) {
        // (an open menu takes its own Escape first.) Blur first: a field being edited saves when it loses focus.
        ;(document.activeElement as HTMLElement | null)?.blur()
        actions.closeSettings()
      } else if (event.key === 'Escape' && thread?.running) {
        actions.cancel(thread.sessionId)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [actions, state.mode, thread, inSettings])

  const previewActions = useMemo(
    () => ({ cwd: thread?.cwd ?? null, showFile: actions.showFile, showUrl: actions.showUrl, showHtml: (html: string) => void actions.showHtml(html) }),
    [thread?.cwd, actions.showFile, actions.showUrl, actions.showHtml],
  )

  const modelPicker = (
    <ModelPicker
      model={state.model}
      value={shownModel(state) ?? undefined}
      onChange={(value) => void actions.setChatModel(value)}
      quota={state.quota}
      onOpen={() => void actions.refreshQuota()}
    />
  )
  const checkVpn = useCallback(() => void actions.checkVpn(), [actions]) // one function for as long as the actions last: a waiting indicator keeps its timer
  const permissionPicker = <PermissionPicker value={thread ? thread.permission : state.newChatPermission} onChange={actions.setPermission} />
  const chatModel = shownModel(state)
  const contextLength = state.modelContexts[chatModel ?? ''] ?? DEFAULT_CONTEXT_LENGTH
  const contextMeter = <ContextMeter used={thread?.contextTokens ?? null} total={contextLength} model={chatModel ?? undefined} />

  const main = () => {
    if (state.view === 'agents') {
      return (
        <AgentsView
          listAgents={actions.listAgents}
          setDefaultAgent={actions.setDefaultAgent}
          onAsk={actions.ask}
          busy={Object.values(state.threads).some((open) => open.running)}
        />
      )
    }
    if (state.view === 'packs') {
      return (
        <PacksView
          packs={state.packs}
          mcp={state.mcp}
          actions={{ startChat: actions.startPackChat, save: actions.savePack, remove: actions.removePack, install: actions.installPack, publish: actions.publishPack, signIn: actions.signInToMcp, search: actions.searchPacks }}
        />
      )
    }
    if (state.view === 'mcp') {
      return (
        <McpView
          mcp={state.mcp}
          packs={state.packs}
          checkServers={actions.checkMcpServers}
          listMarketplace={actions.listMcpMarketplace}
          listCatalog={actions.listMcpCatalog}
          addServer={actions.addMcpServer}
          addCatalogServer={actions.addMcpCatalogServer}
          addCustomServer={actions.addCustomMcpServer}
          removeServer={actions.removeMcpServer}
          setServerEnabled={actions.setMcpServerEnabled}
          signIn={actions.signInToMcp}
          connections={actions}
        />
      )
    }
    if (inSettings && state.settings) {
      return (
        <SettingsView
          settings={state.settings}
          model={state.model}
          quota={state.quota}
          onRefreshQuota={actions.refreshQuota}
          modelError={state.modelError}
          onRetryModels={actions.retryModels}
          loadAppInfo={actions.loadAppInfo}
          onUpdate={(patch) => void actions.updateSettings(patch)}
          onModel={(value) => void actions.setDefaultModel(value)}
          onRevealLog={actions.revealLog}
          onRestartAgent={actions.restartAgent}
          onUpdateApp={actions.updateApp}
          onClose={actions.closeSettings}
        />
      )
    }
    if (thread) {
      return (
        <ThreadView
          key={thread.sessionId} // a fresh view per conversation: no scroll position, draft or attachments carried over
          thread={thread}
          showWork={state.settings?.thinkingMode === true}
          vpn={state.vpn}
          onCheckVpn={checkVpn}
          permissions={state.permissions.filter((prompt) => prompt.sessionId === thread.sessionId)}
          permissionPicker={permissionPicker}
          modelPicker={modelPicker}
          contextMeter={contextMeter}
          commands={commands}
          edits={edits}
          onSend={(text, attachments) => void actions.send(text, attachments)}
          onStop={() => actions.cancel(thread.sessionId)}
          onChooseFolder={() => void actions.chooseFolder()}
          onAnswer={actions.answerPermission}
        />
      )
    }
    return (
      <Home
        key={`${state.mode}-${state.draft?.id ?? 0}-${state.newChatPack ?? ''}`} // each mode has its own box (and kept text); a new "Ask for this agent" fills it afresh
        initialDraft={state.draft?.text}
        vpn={state.vpn}
        onCheckVpn={checkVpn}
        mode={state.mode}
        name={state.settings?.displayName ?? ''}
        folder={state.folder}
        recentFolders={recentFolders(state.sessions)}
        permissionPicker={permissionPicker}
        modelPicker={modelPicker}
        contextMeter={contextMeter}
        commands={commands}
        pack={pack}
        onLeavePack={() => actions.newConversation('chat')}
        onSend={actions.send}
        onChooseFolder={() => void actions.chooseFolder()}
        onSelectFolder={actions.selectFolder}
      />
    )
  }

  return (
    <PreviewContext.Provider value={previewActions}>
    <FilePathContext.Provider value={actions.pathOf}>
    <div className="flex h-full">
      {sidebarOpen && (
        <div className="relative flex shrink-0">
          {/* Behind frosted glass while Settings is open: out of reach (inert), and a click on it closes Settings. */}
          <div inert={inSettings} className="flex">
            <Sidebar
              sessions={state.sessions}
              folders={state.folders}
              activeId={state.activeId}
              marks={marks}
              mode={state.mode}
              status={state.status}
              view={state.view}
              updateAvailable={state.updateAvailable}
              onUpdate={() => void actions.updateNow()}
              onNew={actions.newConversation}
              actions={actions}
              onTheme={(theme) => void actions.updateSettings({ theme })}
              onSettings={actions.openSettings}
              onAgents={actions.openAgents}
              onPacks={actions.openPacks}
              onMcp={actions.openMcp}
              onCollapse={() => setSidebarOpen(false)}
            />
          </div>
          {inSettings && (
            <div
              aria-hidden
              data-testid="settings-backdrop"
              title="Close settings"
              onClick={actions.closeSettings}
              className="absolute inset-0 z-30 cursor-pointer bg-canvas/45 backdrop-blur-[6px] motion-safe:animate-frost-in"
            />
          )}
        </div>
      )}
      <main className="flex min-w-0 flex-1 flex-col">
        <TopBar
          sidebarOpen={sidebarOpen}
          onShowSidebar={() => setSidebarOpen(true)}
          onNew={() => actions.newConversation(state.mode)}
          title={thread ? title : null}
          folder={thread?.kind === 'code' ? thread.cwd : null}
        />
        <Banners status={state.status} notice={state.notice} vpn={state.vpn} onRetry={actions.restartAgent} onCheckVpn={checkVpn} onDismiss={actions.dismissNotice} />
        <PackSourcesBanner
          pack={thread ? pack : undefined} // a pack chat that has started (its servers are saved when it does); not on the other pages
          chatId={thread?.sessionId}
          checkServers={actions.checkMcpServers}
          signedIn={state.mcp?.signedIn}
          signIn={actions.signInToMcp}
          onNewChat={actions.startPackChat}
        />
        {main()}
      </main>
      {state.preview && thread ? (
        <PreviewPanel
          target={state.preview}
          revision={state.previewRevision}
          onClose={actions.closePreview}
          onOpenExternal={() => void actions.openInBrowser(state.preview!.location)}
        />
      ) : (
        canvas && (
          <CanvasPanel
            text={canvas.text}
            waiting={canvas.waiting}
            canSave={canvas.canSave}
            onChange={canvas.setText}
            onSave={canvas.save}
            onAsk={canvas.ask}
            onClose={canvas.close}
          />
        )
      )}
    </div>
    </FilePathContext.Provider>
    </PreviewContext.Provider>
  )
}
