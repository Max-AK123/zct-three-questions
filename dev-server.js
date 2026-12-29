// Runs the page on this computer: node dev-server.js, then open http://localhost:4600
// Serves the page from public/, and answers /api/read and /api/binance the way the live site does.
// To read from Binance spot only: TQ_SOURCE=spot node dev-server.js
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import relay from './api/binance.js'
import read from './api/read.js'

const ROOT = fileURLToPath(new URL('./public/', import.meta.url))
const API = { '/api/binance': relay, '/api/read': read }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain', '.png': 'image/png' }
const PORT = process.env.PORT || 4600

createServer(async (req, res) => {
  let path = new URL(req.url, 'http://x').pathname
  // Same folder as the live site (app.koroushak.io/three-questions).
  if (path === '/three-questions' || path.startsWith('/three-questions/')) path = path.slice('/three-questions'.length) || '/'
  if (path === '/full') path = '/full.html'
  if (API[path]) {
    res.status = (n) => ((res.statusCode = n), res)
    res.json = (o) => (res.setHeader('Content-Type', 'application/json'), res.end(JSON.stringify(o)))
    res.send = (s) => res.end(s)
    return API[path](req, res)
  }
  const file = normalize(join(ROOT, path === '/' ? 'index.html' : path))
  if (!file.startsWith(ROOT)) return res.writeHead(403).end()
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(body)
  } catch {
    res.writeHead(404).end('Not found')
  }
}).listen(PORT, () => console.log(`ZCT Three Questions: http://localhost:${PORT}`))
