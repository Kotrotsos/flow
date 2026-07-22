import express from 'express'
import cors from 'cors'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { api } from './routes.js'
import { agentRouter } from './agent.js'
import { publicRouter } from './share.js'
import { mcpRouter } from './mcp.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Build the Express app (no listen) — imported by index.js and by tests.
export function createApp() {
  const app = express()

  // Railway terminates TLS at its proxy; without this req.protocol reads
  // "http" and generated share URLs get the wrong scheme.
  app.set('trust proxy', 1)

  app.use(cors())
  app.use(express.json({ limit: '10mb' }))

  app.get('/api/health', (req, res) => res.json({ ok: true }))
  app.use('/api', agentRouter)
  app.use('/api', api)
  app.use('/mcp', mcpRouter)
  app.use('/s', publicRouter)

  // Icon sets (public, cacheable): built by scripts/build-iconsets.mjs.
  app.use('/iconsets', express.static(path.join(__dirname, 'iconsets'), { maxAge: '1d' }))
  app.use('/iconsets', (req, res) => res.status(404).type('text/plain').send('Not found'))

  // Serve the built client in production.
  const dist = path.join(__dirname, '..', 'client', 'dist')
  app.use(express.static(dist))
  app.get(/^(?!\/api|\/mcp|\/s\/|\/iconsets\/).*/, (req, res) => {
    res.sendFile(path.join(dist, 'index.html'), (err) => {
      if (err) res.status(404).send('Client not built. Run: npm run build')
    })
  })

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err)
    if (!res.headersSent) res.status(500).json({ error: 'Internal server error' })
  })

  return app
}
