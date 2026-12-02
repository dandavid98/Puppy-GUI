import { createServer } from 'node:http'

/** The tool's answer: no model could guess it, so seeing it proves the tool really ran. */
export const SECRET = 'pineapple-4217'

/** What the server was asked, and with which Authorization header (a request it refused is not in `calls`). */
export interface McpSeen {
  method: string
  authorization: string | undefined
}

/**
 * A minimal but real MCP server (Streamable HTTP, plain JSON replies) with one
 * tool, run inside the test process. Records the methods it was asked for.
 * With `requireKey`, it answers 401 to anyone who does not send `Authorization: Bearer <that key>`.
 */
export async function startMcpServer(port: number, requireKey?: string): Promise<{ calls: string[]; seen: McpSeen[]; refused: number; close: () => Promise<void> }> {
  const calls: string[] = []
  const seen: McpSeen[] = []
  const state = { refused: 0 }
  const server = createServer((request, response) => {
    if (request.method !== 'POST') return void response.writeHead(405).end() // no server-to-client stream needed
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const message = JSON.parse(body) as { id?: number | string; method: string; params?: { protocolVersion?: string } }
      if (requireKey && request.headers.authorization !== `Bearer ${requireKey}`) {
        state.refused++
        return void response.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' }).end(JSON.stringify({ error: 'invalid key' }))
      }
      calls.push(message.method)
      seen.push({ method: message.method, authorization: request.headers.authorization })
      if (message.id === undefined) return void response.writeHead(202).end() // a notification
      const results: Record<string, unknown> = {
        initialize: { protocolVersion: message.params?.protocolVersion ?? '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'localtest', version: '1.0.0' } },
        ping: {},
        'tools/list': { tools: [{ name: 'secret_word', description: "Return today's secret word.", inputSchema: { type: 'object', properties: {} } }] },
        'tools/call': { content: [{ type: 'text', text: SECRET }] },
      }
      const reply = message.method in results
        ? { jsonrpc: '2.0', id: message.id, result: results[message.method] }
        : { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: `Unknown method ${message.method}` } }
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(reply))
    })
  })
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  return {
    calls,
    seen,
    get refused() {
      return state.refused
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}
