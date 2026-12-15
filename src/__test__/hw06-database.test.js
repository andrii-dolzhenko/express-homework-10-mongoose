// @vitest-environment node

import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest'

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

const URI = 'mongodb://localhost:27017'
const DB_NAME = 'express_studio_hw10'
let connection
let Article

describe('HW06 connection regression with Mongoose', () => {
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
  })

  test('rejects missing MongoDB URI', async () => {
    vi.stubEnv('MONGODB_URI', '')
    await expect(connectMongooseDatabase()).rejects.toThrow(
      'MongoDB configuration is missing'
    )
    expect(mocks.createConnection).not.toHaveBeenCalled()
  })

  test('rejects missing database name', async () => {
    vi.stubEnv('MONGODB_DB_NAME', '')
    await expect(connectMongooseDatabase()).rejects.toThrow(
      'MongoDB configuration is missing'
    )
    expect(mocks.createConnection).not.toHaveBeenCalled()
  })

  test('initializes Mongoose with the configured URI and timeout', async () => {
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

  test('connects and returns the resource and selected database model', async () => {
    const result = await connectMongooseDatabase()
    expect(connection.openUri).toHaveBeenCalledTimes(1)
    expect(mocks.getArticleModel).toHaveBeenCalledExactlyOnceWith(connection)
    expect(Article.init).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      client: { close: expect.any(Function) },
      db: { databaseName: DB_NAME, Article }
    })
    expect(connection.destroy).not.toHaveBeenCalled()
    await result.client.close()
    expect(connection.destroy).toHaveBeenCalledTimes(1)
  })

  test('closes the connection when opening fails', async () => {
    const error = new Error('Connection failed')
    connection.openUri.mockRejectedValueOnce(error)
    await expect(connectMongooseDatabase()).rejects.toBe(error)
    expect(connection.destroy).toHaveBeenCalledTimes(1)
    expect(mocks.getArticleModel).not.toHaveBeenCalled()
  })

  test('closes the connection when model selection fails', async () => {
    const error = new Error('Model selection failed')
    mocks.getArticleModel.mockImplementationOnce(() => { throw error })
    await expect(connectMongooseDatabase()).rejects.toBe(error)
    expect(connection.openUri).toHaveBeenCalledTimes(1)
    expect(connection.destroy).toHaveBeenCalledTimes(1)
  })
})
