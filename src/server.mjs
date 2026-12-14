import { app } from './app.mjs'
import { connectMongooseDatabase } from './config/mongooseDatabase.mjs'
import { startServer } from './config/serverLifecycle.mjs'

const PORT = 3000
const HOST = process.env.HOST || '127.0.0.1'

const { server, shutdown } = await startServer({
  app,
  connect: connectMongooseDatabase,
  port: PORT,
  host: HOST
}).catch(() => {
  console.error('[SERVER] Startup failed: check database connection and HTTP port')
  process.exit(1)
})

console.log('[DATABASE] Mongoose connected')
console.log(`Server listening on http://${HOST}:${PORT}`)
console.log(`\nRoutes:
  GET                 /
  GET, POST           /users, /articles
  GET, POST           /articles/database
  GET                 /articles/database/search
  GET                 /articles/database/cursor
  GET                 /articles/database/paginated
  GET                 /articles/database/stats
  POST, PATCH, DELETE /articles/database/many
  PATCH, PUT, DELETE  /articles/database/:id
  GET, PUT, DELETE    /users/:userId, /articles/:articleId
  POST                /users/strict, /articles/strict
  GET, DELETE         /session
  GET                 /demo, /demo/icon
  GET, POST           /theme
  POST                /auth/register, /auth/login, /auth/logout
  GET                 /auth/me (Passport session)
  GET                 /protected (Passport-protected)
  GET                 /favicon.ico, /assets/...`)

async function handleShutdown() {
  try {
    await shutdown()
    console.log('[SERVER] Shutdown complete')
  } catch {
    console.error('[SERVER] Shutdown failed')
    process.exitCode = 1
  }
}

process.on('SIGINT', handleShutdown)
process.on('SIGTERM', handleShutdown)

export { server, app }
