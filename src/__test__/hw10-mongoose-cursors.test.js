// @vitest-environment node
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { streamDatabaseArticles, getDatabaseArticleStats } from '../controllers/mongooseArticleReads.mjs'

let req, res, cursor, query, Article, aggregation

beforeEach(() => {
  cursor = {
    close: vi.fn().mockResolvedValue(undefined),
    async *[Symbol.asyncIterator]() { yield { title: 'First', author: 'Hidden' } }
  }
  query = Object.fromEntries(['sort', 'skip', 'limit', 'maxTimeMS', 'lean'].map(name => [name, vi.fn().mockReturnThis()]))
  query.cursor = vi.fn().mockReturnValue(cursor)
  aggregation = { option: vi.fn().mockReturnThis(), exec: vi.fn().mockResolvedValue([]) }
  Article = { find: vi.fn().mockReturnValue(query), aggregate: vi.fn().mockReturnValue(aggregation) }
  req = {
    app: { locals: { database: { Article } } },
    validatedFilter: { category: 'Database' },
    validatedProjection: { title: 1, _id: 0 },
    selectedFields: ['title'],
    validatedSort: { title: 1, _id: 1 },
    validatedSkip: 0, validatedLimit: 10
  }
  res = new EventEmitter()
  Object.assign(res, {
    destroyed: false, headersSent: false, writableEnded: false,
    status: vi.fn().mockReturnValue(res), set: vi.fn().mockReturnValue(res),
    json: vi.fn(), removeHeader: vi.fn(), end: vi.fn(),
    write: vi.fn(() => { res.headersSent = true; return true }),
    destroy: vi.fn(() => { res.destroyed = true; res.emit('close') })
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('HW10 Mongoose cursor and aggregation', () => {
  test('streams projected lean documents using bounded QueryCursor', async () => {
    await streamDatabaseArticles(req, res)
    expect(Article.find).toHaveBeenCalledExactlyOnceWith(req.validatedFilter, req.validatedProjection)
    expect(query.sort).toHaveBeenCalledWith(req.validatedSort)
    expect(query.skip).toHaveBeenCalledWith(0)
    expect(query.limit).toHaveBeenCalledWith(10)
    expect(query.maxTimeMS).toHaveBeenCalledWith(10000)
    expect(query.lean).toHaveBeenCalledTimes(1)
    expect(query.cursor).toHaveBeenCalledWith({ batchSize: 100 })
    expect(res.set).toHaveBeenCalledWith('Content-Type', 'application/x-ndjson; charset=utf-8')
    expect(res.write).toHaveBeenCalledExactlyOnceWith('{"title":"First"}\n')
    expect(res.end).toHaveBeenCalledTimes(1)
    expect(cursor.close).toHaveBeenCalledTimes(1)
  })

  test.each(['drain', 'close'])('handles backpressure followed by %s', async event => {
    const next = vi.fn()
    cursor[Symbol.asyncIterator] = async function* () { yield { title: 'First' }; next(); yield { title: 'Second' } }
    res.write.mockImplementationOnce(() => { res.headersSent = true; return false })
    const operation = streamDatabaseArticles(req, res)
    await vi.waitFor(() => expect(res.listenerCount('drain')).toBe(1))
    expect(next).not.toHaveBeenCalled()
    res.emit(event)
    await operation
    expect(next).toHaveBeenCalledTimes(event === 'drain' ? 1 : 0)
    expect(res.end).toHaveBeenCalledTimes(event === 'drain' ? 1 : 0)
    expect(cursor.close).toHaveBeenCalledTimes(1)
    for (const name of ['close', 'drain', 'error']) expect(res.listenerCount(name)).toBe(0)
  })

  test.each([false, true])('handles cursor failure after headers sent: %s', async sent => {
    cursor[Symbol.asyncIterator] = async function* () {
      if (sent) yield { title: 'First' }
      throw new Error('private details')
    }
    await streamDatabaseArticles(req, res)
    if (sent) expect(res.destroy).toHaveBeenCalledTimes(1)
    else {
      expect(res.status).toHaveBeenCalledWith(503)
      expect(res.json).toHaveBeenCalledWith({ error: 'Database unavailable' })
    }
    expect(cursor.close).toHaveBeenCalledTimes(1)
  })

  test('runs the bounded aggregation pipeline and preserves statistics', async () => {
    aggregation.exec.mockResolvedValue([{ totals: [{ count: 20 }], authors: [{ count: 6 }], categorySummary: [{ count: 5, average: 4 }], categories: [{ category: 'Docker', count: 6 }] }])
    await getDatabaseArticleStats(req, res)
    const pipeline = Article.aggregate.mock.calls[0][0]
    expect(pipeline[0]).toEqual({ $match: req.validatedFilter })
    expect(pipeline[2].$facet.categories).toContainEqual({ $limit: 20 })
    expect(aggregation.option).toHaveBeenCalledWith({ maxTimeMS: 10000, allowDiskUse: true })
    expect(res.json).toHaveBeenCalledWith({ totalArticles: 20, uniqueAuthors: 6, uniqueCategories: 5, averageArticlesPerCategory: 4, categories: [{ category: 'Docker', count: 6 }] })
  })

  test('returns zero statistics for an empty result', async () => {
    await getDatabaseArticleStats(req, res)
    expect(res.json).toHaveBeenCalledWith({ totalArticles: 0, uniqueAuthors: 0, uniqueCategories: 0, averageArticlesPerCategory: 0, categories: [] })
  })

  test('sanitizes aggregation errors', async () => {
    aggregation.exec.mockRejectedValue(new Error('private details'))
    await getDatabaseArticleStats(req, res)
    expect(res.status).toHaveBeenCalledWith(503)
    expect(res.json).toHaveBeenCalledWith({ error: 'Database unavailable' })
  })

  test('does not send statistics to a disconnected client', async () => {
    res.destroyed = true
    await getDatabaseArticleStats(req, res)
    expect(res.json).not.toHaveBeenCalled()
  })

  test.each([['stream', streamDatabaseArticles], ['stats', getDatabaseArticleStats]])('rejects missing model: %s', async (_name, handler) => {
    req.app.locals.database = {}
    await handler(req, res)
    expect(res.status).toHaveBeenCalledWith(503)
    expect(res.json).toHaveBeenCalledWith({ error: 'Database unavailable' })
  })
})
