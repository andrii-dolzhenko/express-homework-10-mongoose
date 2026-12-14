import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  MongoClient: vi.fn(),
  connect: vi.fn(),
  db: vi.fn(),
  close: vi.fn()
}))

vi.mock('mongodb', () => ({
  MongoClient: mocks.MongoClient
}))

import { connectToDatabase } from '../config/database.mjs'

const URI = 'mongodb://localhost:27017'
const DB_NAME = 'express_studio_hw07'
const database = { collection: vi.fn() }

const client = {
  connect: mocks.connect,
  db: mocks.db,
  close: mocks.close
}

describe('HW06 MongoDB connection configuration', () => {
  beforeEach(() => {
    vi.resetAllMocks()

    vi.stubEnv('MONGODB_URI', URI)
    vi.stubEnv('MONGODB_DB_NAME', DB_NAME)

    mocks.MongoClient.mockImplementation(function () {
      return client
    })

    mocks.connect.mockResolvedValue(client)
    mocks.db.mockReturnValue(database)
    mocks.close.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  test('rejects missing MongoDB URI', async () => {
    vi.stubEnv('MONGODB_URI', '')

    await expect(connectToDatabase()).rejects.toThrow(
      'MongoDB configuration is missing'
    )

    expect(mocks.MongoClient).not.toHaveBeenCalled()
  })

  test('rejects missing database name', async () => {
    vi.stubEnv('MONGODB_DB_NAME', '')

    await expect(connectToDatabase()).rejects.toThrow(
      'MongoDB configuration is missing'
    )

    expect(mocks.MongoClient).not.toHaveBeenCalled()
  })

  test('initializes MongoClient with the configured URI and timeout', async () => {
    await connectToDatabase()

    expect(mocks.MongoClient).toHaveBeenCalledExactlyOnceWith(
      URI,
      { serverSelectionTimeoutMS: 10000 }
    )
  })

  test('connects and returns the client and selected database', async () => {
    const result = await connectToDatabase()

    expect(mocks.connect).toHaveBeenCalledTimes(1)
    expect(mocks.db).toHaveBeenCalledExactlyOnceWith(DB_NAME)
    expect(result).toEqual({ client, db: database })
    expect(mocks.close).not.toHaveBeenCalled()
  })

  test('closes the client when the connection fails', async () => {
    const error = new Error('Connection failed')

    mocks.connect.mockRejectedValueOnce(error)

    await expect(connectToDatabase()).rejects.toBe(error)

    expect(mocks.close).toHaveBeenCalledTimes(1)
    expect(mocks.db).not.toHaveBeenCalled()
  })

  test('closes the client when database selection fails', async () => {
    const error = new Error('Database selection failed')

    mocks.db.mockImplementationOnce(() => {
      throw error
    })

    await expect(connectToDatabase()).rejects.toBe(error)

    expect(mocks.connect).toHaveBeenCalledTimes(1)
    expect(mocks.close).toHaveBeenCalledTimes(1)
  })
})
