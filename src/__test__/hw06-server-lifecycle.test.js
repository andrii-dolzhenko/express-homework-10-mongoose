// @vitest-environment node

import { createServer } from 'node:http'
import request from 'supertest'
import { describe, expect, test, vi, afterEach } from 'vitest'
import express from 'express'
import { startServer } from '../config/serverLifecycle.mjs'

const resources = []

function createDependencies() {
  const app = express()
  const database = { databaseName: 'test_database' }

  const client = {
    close: vi.fn().mockResolvedValue(undefined)
  }

  const connect = vi.fn().mockResolvedValue({
    client,
    db: database
  })

  app.get('/', (req, res) => res.send('OK'))

  return { app, database, client, connect }
}

async function start(dependencies, port = 0) {
  const result = await startServer({
    app: dependencies.app,
    connect: dependencies.connect,
    port,
    host: '127.0.0.1'
  })

  resources.push(result)

  return result
}

async function closeServer(server) {
  if (!server.listening) return

  await new Promise((resolve, reject) => {
    server.close(error => {
      if (error) reject(error)
      else resolve()
    })
  })
}

describe('HW06 server lifecycle', () => {
  afterEach(async () => {
    for (const resource of resources.splice(0)) {
      try {
        await resource.shutdown()
      } catch {
        await closeServer(resource.server)
      }
    }
  })

  test('connects to MongoDB before accepting HTTP requests', async () => {
    const dependencies = createDependencies()
    const { server } = await start(dependencies)

    expect(dependencies.connect).toHaveBeenCalledTimes(1)
    expect(dependencies.app.locals.database)
      .toBe(dependencies.database)
    expect(server.listening).toBe(true)

    const response = await request(server).get('/')

    expect(response.status).toBe(200)
    expect(response.text).toBe('OK')
  })

  test('does not start HTTP when MongoDB connection fails', async () => {
    const dependencies = createDependencies()
    const listen = vi.spyOn(dependencies.app, 'listen')

    dependencies.connect.mockRejectedValueOnce(
      new Error('Connection failed')
    )

    await expect(start(dependencies))
      .rejects.toThrow('Connection failed')

    expect(listen).not.toHaveBeenCalled()
    expect(dependencies.app.locals.database).toBeUndefined()
  })

  test('closes database resource when the HTTP port is already occupied', async () => {
    const blocker = createServer()

    await new Promise((resolve, reject) => {
      blocker.once('error', reject)
      blocker.listen(0, '127.0.0.1', resolve)
    })

    const dependencies = createDependencies()

    try {
      const port = blocker.address().port

      await expect(start(dependencies, port))
        .rejects.toMatchObject({ code: 'EADDRINUSE' })

      expect(dependencies.client.close)
        .toHaveBeenCalledTimes(1)

      expect(dependencies.app.locals.database)
        .toBeUndefined()
    } finally {
      await closeServer(blocker)
    }
  })

  test('closes the HTTP server and database resource during shutdown', async () => {
    const dependencies = createDependencies()
    const { server, shutdown } = await start(dependencies)

    await shutdown()

    expect(server.listening).toBe(false)

    expect(dependencies.client.close)
      .toHaveBeenCalledTimes(1)

    expect(dependencies.app.locals.database)
      .toBeUndefined()
  })

  test('does not close resources twice during repeated shutdown', async () => {
    const dependencies = createDependencies()
    const { shutdown } = await start(dependencies)

    await Promise.all([
      shutdown(),
      shutdown(),
      shutdown()
    ])

    expect(dependencies.client.close)
      .toHaveBeenCalledTimes(1)
  })

  test('propagates a controlled database resource shutdown failure', async () => {
    const dependencies = createDependencies()
    const { server, shutdown } = await start(dependencies)

    dependencies.client.close.mockRejectedValueOnce(
      new Error('Database close failed')
    )

    await expect(shutdown())
      .rejects.toThrow('Database close failed')

    expect(server.listening).toBe(false)

    expect(dependencies.client.close)
      .toHaveBeenCalledTimes(1)

    expect(dependencies.app.locals.database)
      .toBeUndefined()
  })
})
