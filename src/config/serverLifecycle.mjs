import { createServer } from 'node:http'

export async function startServer({ app, connect, port = 3000, host }) {
  const { client, db } = await connect()

  app.locals.database = db

  let server

  try {
    server = createServer(app)

    await new Promise((resolve, reject) => {
      function onError(error) {
        server.off('listening', onListening)
        reject(error)
      }

      function onListening() {
        server.off('error', onError)
        resolve()
      }

      server.once('error', onError)
      server.once('listening', onListening)

      server.listen({ port, host })
    })
  } catch (error) {
    delete app.locals.database

    try {
      await client.close()
    } catch {
      console.error('[DATABASE] Client cleanup failed')
    }

    throw error
  }

  let shutdownPromise

  function shutdown() {
    if (!shutdownPromise) {
      shutdownPromise = (async () => {
        try {
          if (server.listening) {
            await new Promise((resolve, reject) => {
              server.close(error => {
                if (error) reject(error)
                else resolve()
              })
            })
          }
        } finally {
          delete app.locals.database
          await client.close()
        }
      })()
    }

    return shutdownPromise
  }

  return { server, shutdown }
}
