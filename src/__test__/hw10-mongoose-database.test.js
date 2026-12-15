// @vitest-environment node

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createConnection: vi.fn(),
  getArticleModel: vi.fn()
}))

vi.mock('mongoose', () => ({
  default: { createConnection: mocks.createConnection }
}))

vi.mock('../models/Article.mjs', () => ({
  getArticleModel: mocks.getArticleModel
}))

import { connectMongooseDatabase } from '../config/mongooseDatabase.mjs'

const URI = 'mongodb://127.0.0.1:27017'
const DB_NAME = 'express_studio_hw10'
let connection
let Article

describe('HW10 Mongoose connection', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('MONGODB_URI', URI)
    vi.stubEnv('MONGODB_DB_NAME', DB_NAME)

    connection = {
      name: DB_NAME,
      on: vi.fn(),
      openUri: vi.fn().mockResolvedValue(undefined),
      destroy: vi.fn().mockResolvedValue(undefined)
    }
    Article = { init: vi.fn().mockResolvedValue(undefined) }
    mocks.createConnection.mockReturnValue(connection)
    mocks.getArticleModel.mockReturnValue(Article)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  test.each(['MONGODB_URI', 'MONGODB_DB_NAME'])(
    'rejects missing or blank %s before allocating a connection',
    async name => {
      for (const value of ['', '   ']) {
        vi.stubEnv(name, value)
        await expect(connectMongooseDatabase()).rejects.toThrow(
          'MongoDB configuration is missing'
        )
      }
      expect(mocks.createConnection).not.toHaveBeenCalled()
    }
  )

  test('opens the configured database with explicit connection options', async () => {
    await connectMongooseDatabase()
    expect(mocks.createConnection).toHaveBeenCalledExactlyOnceWith()
    expect(connection.openUri).toHaveBeenCalledExactlyOnceWith(URI, {
      dbName: DB_NAME,
      serverSelectionTimeoutMS: 10000,
      bufferCommands: false,
      autoCreate: true,
      autoIndex: true
    })
  })

  test('accepts an Atlas URI and explicitly selects the configured database', async () => {
    const atlasUri = 'mongodb+srv://user:placeholder@example.invalid/other'
    vi.stubEnv('MONGODB_URI', atlasUri)
    await connectMongooseDatabase()
    expect(connection.openUri).toHaveBeenCalledWith(
      atlasUri, expect.objectContaining({ dbName: DB_NAME })
    )
  })

  test('waits for connection and model initialization before exposing resources', async () => {
    let finishInitialization
    Article.init.mockImplementation(() => new Promise(resolve => {
      finishInitialization = resolve
    }))

    const connected = vi.fn()
    const pending = connectMongooseDatabase().then(connected)
    await Promise.resolve()

    expect(mocks.getArticleModel).toHaveBeenCalledExactlyOnceWith(connection)
    expect(Article.init).toHaveBeenCalledTimes(1)
    expect(connection.openUri.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.getArticleModel.mock.invocationCallOrder[0])
    expect(connected).not.toHaveBeenCalled()
    finishInitialization()
    await pending
    expect(connected).toHaveBeenCalledWith({
      client: { close: expect.any(Function) },
      db: { databaseName: DB_NAME, Article }
    })
    expect(connection.destroy).not.toHaveBeenCalled()
  })

  test('destroys the owned connection when the server closes its resource', async () => {
    const { client } = await connectMongooseDatabase()
    await client.close()
    expect(connection.destroy).toHaveBeenCalledTimes(1)
  })

  test('cleans up after a failed connection without initializing the model', async () => {
    const error = new Error('Connection failed')
    connection.openUri.mockRejectedValueOnce(error)
    await expect(connectMongooseDatabase()).rejects.toBe(error)
    expect(connection.destroy).toHaveBeenCalledTimes(1)
    expect(mocks.getArticleModel).not.toHaveBeenCalled()
  })

  test('cleans up after model registration fails', async () => {
    const error = new Error('Model registration failed')
    mocks.getArticleModel.mockImplementationOnce(() => { throw error })
    await expect(connectMongooseDatabase()).rejects.toBe(error)
    expect(connection.destroy).toHaveBeenCalledTimes(1)
  })

  test('cleans up when index initialization fails', async () => {
    const error = new Error('Index initialization failed')
    Article.init.mockRejectedValueOnce(error)
    await expect(connectMongooseDatabase()).rejects.toBe(error)
    expect(connection.destroy).toHaveBeenCalledTimes(1)
  })

  test('preserves the startup error even when cleanup fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const error = new Error('Connection failed')
    connection.openUri.mockRejectedValueOnce(error)
    connection.destroy.mockRejectedValueOnce(new Error('Sensitive detail'))
    await expect(connectMongooseDatabase()).rejects.toBe(error)
    expect(log).toHaveBeenCalledExactlyOnceWith(
      '[DATABASE] Mongoose connection cleanup failed'
    )
  })

  test('logs a sanitized runtime connection error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await connectMongooseDatabase()
    const [event, listener] = connection.on.mock.calls[0]
    expect(event).toBe('error')
    listener(new Error('Sensitive URI detail'))
    expect(log).toHaveBeenCalledExactlyOnceWith('[DATABASE] Mongoose connection error')
  })
})
