import { mockQuery } from './helpers/mongooseQuery.js'
import { describe, it, expect, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import {
  streamDatabaseArticles,
  paginateDatabaseArticles
} from '../controllers/mongooseArticleReads.mjs'

function createContext(iterator) {
  const cursor = {
    close: vi.fn().mockResolvedValue(undefined),
    [Symbol.asyncIterator]: iterator
  }

  const query = mockQuery({ cursor, exec: vi.fn(async () => {
    const records = []
    for await (const record of iterator()) records.push(record)
    return records
  }) })
  const req = {
    app: {
      locals: {
        database: {
          Article: { find: vi.fn().mockReturnValue(query) }
        }
      }
    },
    validatedFilter: {},
    validatedProjection: { title: 1, _id: 0 },
    selectedFields: ['title'],
    validatedSort: { _id: 1 },
    validatedSkip: 0,
    validatedLimit: 100
  }

  const res = new EventEmitter()

  res.destroyed = false
  res.writableEnded = false
  res.headersSent = false

  res.status = vi.fn().mockReturnValue(res)
  res.set = vi.fn().mockReturnValue(res)
  res.removeHeader = vi.fn()

  res.json = vi.fn().mockImplementation(() => {
    res.headersSent = true
    res.writableEnded = true
    return res
  })

  res.write = vi.fn().mockImplementation(() => {
    res.headersSent = true
    return true
  })

  res.end = vi.fn().mockImplementation(() => {
    res.writableEnded = true
  })

  res.destroy = vi.fn().mockImplementation(() => {
    res.destroyed = true
    res.emit('close')
  })

  return { req, res, cursor, query }
}

describe('HW08 cursor lifecycle and backpressure', () => {
  it('waits for drain before reading the next document', async () => {
    const nextDocument = vi.fn()

    const { req, res, cursor } = createContext(
      async function* () {
        yield { title: 'First' }
        nextDocument()
        yield { title: 'Second' }
      }
    )

    res.write.mockImplementationOnce(() => {
      res.headersSent = true
      return false
    })

    const operation = streamDatabaseArticles(req, res)

    await vi.waitFor(() => {
      expect(res.listenerCount('drain')).toBe(1)
    })

    expect(nextDocument).not.toHaveBeenCalled()
    expect(res.write).toHaveBeenCalledTimes(1)

    res.emit('drain')

    await operation

    expect(nextDocument).toHaveBeenCalledTimes(1)
    expect(res.write).toHaveBeenCalledTimes(2)
    expect(res.end).toHaveBeenCalledTimes(1)
    expect(cursor.close).toHaveBeenCalledTimes(1)

    expect(res.listenerCount('drain')).toBe(0)
    expect(res.listenerCount('close')).toBe(0)
    expect(res.listenerCount('error')).toBe(0)
  })

  it.each(['close', 'error'])(
    'stops waiting for drain on %s',
    async event => {
      const nextDocument = vi.fn()

      const { req, res, cursor } = createContext(
        async function* () {
          yield { title: 'First' }
          nextDocument()
          yield { title: 'Second' }
        }
      )

      res.write.mockImplementationOnce(() => {
        res.headersSent = true
        return false
      })

      const operation = streamDatabaseArticles(req, res)

      await vi.waitFor(() => {
        expect(res.listenerCount('drain')).toBe(1)
      })

      res.destroyed = true
      res.emit(event)

      await operation

      expect(nextDocument).not.toHaveBeenCalled()
      expect(res.write).toHaveBeenCalledTimes(1)
      expect(res.end).not.toHaveBeenCalled()
      expect(cursor.close).toHaveBeenCalledTimes(1)

      expect(res.listenerCount('drain')).toBe(0)
      expect(res.listenerCount('close')).toBe(0)
      expect(res.listenerCount('error')).toBe(0)
    }
  )

  it('destroys the stream on a response error before destruction', async () => {
    const nextDocument = vi.fn()

    const { req, res, cursor } = createContext(
      async function* () {
        yield { title: 'First' }
        nextDocument()
        yield { title: 'Second' }
      }
    )

    res.write.mockImplementationOnce(() => {
      res.headersSent = true
      return false
    })

    const operation = streamDatabaseArticles(req, res)

    await vi.waitFor(() => {
      expect(res.listenerCount('error')).toBe(1)
    })

    res.emit('error', new Error('Response failed'))

    await operation

    expect(res.destroy).toHaveBeenCalledTimes(1)
    expect(nextDocument).not.toHaveBeenCalled()
    expect(res.write).toHaveBeenCalledTimes(1)
    expect(res.end).not.toHaveBeenCalled()
    expect(cursor.close).toHaveBeenCalledTimes(1)
    expect(res.listenerCount('drain')).toBe(0)
    expect(res.listenerCount('close')).toBe(0)
    expect(res.listenerCount('error')).toBe(0)
  })

  it('handles a response already destroyed during write', async () => {
    const { req, res, cursor } = createContext(
      async function* () {
        yield { title: 'First' }
      }
    )

    res.write.mockImplementationOnce(() => {
      res.headersSent = true
      res.destroyed = true
      return false
    })

    await streamDatabaseArticles(req, res)

    expect(res.end).not.toHaveBeenCalled()
    expect(cursor.close).toHaveBeenCalledTimes(1)
    expect(res.listenerCount('drain')).toBe(0)
    expect(res.listenerCount('close')).toBe(0)
    expect(res.listenerCount('error')).toBe(0)
  })

  it('stops streaming when the client disconnects', async () => {
    const { req, res, cursor } = createContext(
      async function* () {
        yield { title: 'First' }

        res.destroyed = true
        res.emit('close')

        yield { title: 'Second' }
      }
    )

    await streamDatabaseArticles(req, res)

    expect(res.write).toHaveBeenCalledTimes(1)
    expect(res.end).not.toHaveBeenCalled()
    expect(cursor.close).toHaveBeenCalledTimes(1)
  })

  it('destroys a partial stream when iteration fails', async () => {
    const { req, res, cursor } = createContext(
      async function* () {
        yield { title: 'First' }
        throw new Error('Private database failure')
      }
    )

    await streamDatabaseArticles(req, res)

    expect(res.write).toHaveBeenCalledTimes(1)
    expect(res.destroy).toHaveBeenCalledTimes(1)
    expect(res.json).not.toHaveBeenCalled()
    expect(res.end).not.toHaveBeenCalled()
    expect(cursor.close).toHaveBeenCalledTimes(1)
  })

  it('does not send an error after client disconnection', async () => {
    const { req, res, cursor } = createContext(
      async function* () {
        res.destroyed = true
        res.emit('close')

        throw new Error('Database operation interrupted')
      }
    )

    await streamDatabaseArticles(req, res)

    expect(res.json).not.toHaveBeenCalled()
    expect(res.write).not.toHaveBeenCalled()
    expect(res.end).not.toHaveBeenCalled()
    expect(cursor.close).toHaveBeenCalledTimes(1)
  })

  it('stops pagination when the response is destroyed', async () => {
    const { req, res, query } = createContext(
      async function* () {
        res.destroyed = true
        yield { title: 'First' }
      }
    )

    await paginateDatabaseArticles(req, res)

    expect(res.json).not.toHaveBeenCalled()
    expect(query.exec).toHaveBeenCalledTimes(1)
    expect(query.cursor).not.toHaveBeenCalled()
  })

  it('does not send pagination errors to a disconnected client', async () => {
    const { req, res, query } = createContext(
      async function* () {
        res.destroyed = true
        throw new Error('Private database failure')
      }
    )

    await paginateDatabaseArticles(req, res)

    expect(res.json).not.toHaveBeenCalled()
    expect(query.exec).toHaveBeenCalledTimes(1)
    expect(query.cursor).not.toHaveBeenCalled()
  })
})
