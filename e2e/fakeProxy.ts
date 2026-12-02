import { createServer } from 'node:http'
import type { Socket } from 'node:net'

/**
 * A proxy on this Mac for a test, in place of a company's. It knows the addresses it is told of: a CONNECT to one of them it
 * agrees to (and then hangs up, which is all a test of who asked needs), a CONNECT to any other it refuses. It notes every address
 * it was asked for, so a test learns what a program told to use a proxy sent through it, and what it kept for itself.
 */
export async function startProxy(port: number, knows: string[]) {
  const asked: string[] = [] // every address it was asked to connect to, as "host:port", in order
  const refused: string[] = [] // the ones it did not know, and any plain request (nothing in a test sends one on purpose)
  const tunnels = new Set<Socket>() // a CONNECT socket is no longer the HTTP server's: closing the server does not close it

  const server = createServer((request, response) => {
    refused.push(request.url ?? '')
    response.writeHead(502).end()
  })
  server.on('connect', (request, socket) => {
    const authority = request.url ?? ''
    asked.push(authority)
    tunnels.add(socket)
    socket.on('close', () => tunnels.delete(socket))
    socket.on('error', () => undefined)
    if (knows.includes(authority)) return void socket.end('HTTP/1.1 200 Connection established\r\n\r\n')
    refused.push(authority)
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
  })

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  return {
    asked,
    refused,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        for (const socket of tunnels) socket.destroy() // or close() waits for a client that never hangs up
        server.close(() => resolve())
      }),
  }
}
