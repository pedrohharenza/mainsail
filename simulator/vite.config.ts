import { mergeConfig, type Plugin } from 'vite'
import { WebSocketServer, WebSocket } from 'ws'
import base from '../vite.config.ts'
import { files, Moonraker, type Subscription } from './moonraker.ts'

const host = '127.0.0.1'
const port = 8081
const address = host + ':' + port

function simulator(): Plugin {
    return {
        name: 'moonraker-simulator',
        apply: 'serve',
        configureServer(server) {
            const http = server.httpServer!
            const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 })
            let nextId = 0
            const clients = new Map<WebSocket, { objects: Subscription; previous: Map<string, string> }>()
            function notify(method: string, data?: unknown) {
                for (const client of sockets.clients) {
                    if (client.readyState === WebSocket.OPEN)
                        client.send(
                            JSON.stringify({ jsonrpc: '2.0', method, params: data === undefined ? [] : [data] })
                        )
                }
            }
            const api = new Moonraker(notify)
            http.on('upgrade', (req, socket, head) => {
                if (req.url !== '/websocket') return
                if (req.headers.host !== address || (req.headers.origin && req.headers.origin !== 'http://' + address))
                    return socket.destroy()
                sockets.handleUpgrade(req, socket, head, (client) => {
                    const id = ++nextId
                    client.on('error', () => client.terminate())
                    client.on('close', () => clients.delete(client))
                    client.on('message', (raw) => {
                        const reply = (request: {
                            id?: number
                            method: string
                            params?: { objects?: Subscription }
                        }) => {
                            try {
                                const result = api.request(request.method, request.params, id)
                                if (request.method === 'printer.objects.subscribe') {
                                    clients.set(client, { objects: request.params?.objects ?? {}, previous: new Map() })
                                }
                                return { jsonrpc: '2.0', id: request.id, result }
                            } catch (error) {
                                return {
                                    jsonrpc: '2.0',
                                    id: request?.id ?? null,
                                    error: { code: -32602, message: (error as Error).message },
                                }
                            }
                        }
                        try {
                            const data = JSON.parse(raw.toString())
                            client.send(JSON.stringify(Array.isArray(data) ? data.map(reply) : reply(data)))
                        } catch {
                            client.send(
                                JSON.stringify({
                                    jsonrpc: '2.0',
                                    id: null,
                                    error: { code: -32700, message: 'Invalid JSON' },
                                })
                            )
                        }
                    })
                })
            })
            const timer = setInterval(() => {
                api.tick(0.1)
                for (const [client, { objects, previous }] of clients) {
                    if (client.readyState !== WebSocket.OPEN) continue
                    const { status, eventtime } = api.snapshot(objects)
                    for (const [name, data] of Object.entries(status)) {
                        const encoded = JSON.stringify(data)
                        if (previous.get(name) === encoded) delete status[name]
                        else previous.set(name, encoded)
                    }
                    if (Object.keys(status).length)
                        client.send(
                            JSON.stringify({
                                jsonrpc: '2.0',
                                method: 'notify_status_update',
                                params: [status, eventtime],
                            })
                        )
                }
            }, 100)
            http.on('close', () => {
                clearInterval(timer)
                sockets.close()
            })
            server.middlewares.use((req, res, next) => {
                const path = req.url?.split('?')[0] ?? ''
                if (path === '/config.json') {
                    res.setHeader('Content-Type', 'application/json')
                    return res.end(JSON.stringify({ instancesDB: 'moonraker' }))
                }
                if (!path.startsWith('/server/files/')) return next()
                const body = files.get(path.slice('/server/files/gcodes/'.length))
                if (req.method !== 'GET' || !path.startsWith('/server/files/gcodes/') || !body) {
                    res.statusCode = 404
                    return res.end('Only built-in sample files are available.')
                }
                res.setHeader('Content-Type', 'text/plain')
                res.end(body)
            })
        },
    }
}

export default mergeConfig(base, {
    cacheDir: 'node_modules/.vite-simulator',
    plugins: [simulator()],
    server: {
        host,
        port,
        strictPort: true,
        headers: { 'Content-Security-Policy': "connect-src 'self' ws://" + address },
    },
    define: {
        'import.meta.env.SIMULATOR': true,
        'import.meta.env.VUE_APP_INSTANCES_DB': JSON.stringify('moonraker'),
        'import.meta.env.VUE_APP_HOSTNAME': JSON.stringify(host),
        'import.meta.env.VUE_APP_PORT': JSON.stringify(String(port)),
        'import.meta.env.VUE_APP_PATH': JSON.stringify(''),
    },
})
