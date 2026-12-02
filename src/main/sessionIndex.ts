import type { WorkspaceKind } from '@shared/api'
import type { PermissionLevel } from '@shared/permissions'
import { readJson, writeJsonAtomic } from './jsonFile'

export interface SessionMeta {
  kind: WorkspaceKind
  title: string | null
  updatedAt: string
  /** Set when the user renamed it: smart titles must never overwrite that. */
  customTitle?: boolean
  /** Estimated context window fill after the last turn, so reopening a chat still shows it. */
  contextTokens?: number
  /** Pinned conversations stay at the top of wherever they live. */
  pinned?: boolean
  /** The user's folder it is filed in (see folders.ts). Absent when it is not in one. */
  folderId?: string
  /** How much Code Puppy may do in it without asking; absent is standard. Kept so reopening a chat restores it. */
  permission?: PermissionLevel
  /** The model the user chose for this chat; absent, it follows the default. Kept so reopening the chat restores it. */
  model?: string
  /** The pack it was started in: reopening it runs it with the pack's rules and servers again. */
  packId?: string
  /** The agent whose card it was started from. Only says where it began (the sidebar's icon); the chat itself is not bound to it. */
  agent?: string
}

/**
 * What Code Puppy does not track over ACP: a session's display title, whether
 * it is a chat or a code session, and when it was last used. Also the list of
 * sessions this app owns: anything not in here is hidden from the sidebar.
 */
export class SessionIndex {
  private readonly entries: Record<string, SessionMeta>

  constructor(private readonly path: string) {
    // No prototype: ids arrive over IPC, and "__proto__" or "toString" must be plain (missing) keys, not Object's own.
    this.entries = Object.assign(Object.create(null) as Record<string, SessionMeta>, readJson<Record<string, SessionMeta>>(path, {}))
  }

  get(sessionId: string): SessionMeta | undefined {
    return this.entries[sessionId]
  }

  create(sessionId: string, kind: WorkspaceKind, packId?: string, agent?: string): SessionMeta {
    return this.save(sessionId, { kind, title: null, updatedAt: new Date().toISOString(), ...(packId && { packId }), ...(agent && { agent }) })
  }

  /** Patch an existing entry. Does not bump updatedAt: renaming is not "using". */
  update(sessionId: string, patch: Partial<Omit<SessionMeta, 'kind' | 'packId' | 'agent'>>): SessionMeta | undefined {
    const existing = this.entries[sessionId]
    return existing ? this.save(sessionId, { ...existing, ...patch }) : undefined
  }

  remove(sessionId: string): void {
    delete this.entries[sessionId]
    writeJsonAtomic(this.path, this.entries)
  }

  /** A folder was deleted: everything filed in it goes back to the main list. */
  clearFolder(folderId: string): void {
    const filed = Object.values(this.entries).filter((meta) => meta.folderId === folderId)
    if (!filed.length) return
    for (const meta of filed) delete meta.folderId
    writeJsonAtomic(this.path, this.entries)
  }

  private save(sessionId: string, meta: SessionMeta): SessionMeta {
    this.entries[sessionId] = meta
    writeJsonAtomic(this.path, this.entries)
    return meta
  }
}
