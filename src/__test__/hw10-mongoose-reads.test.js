// @vitest-environment node
import mongoose from 'mongoose'
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import { searchDatabaseArticles, paginateDatabaseArticles } from '../controllers/mongooseArticleReads.mjs'

const id = new mongoose.Types.ObjectId()
let query, Article, req, res

beforeEach(() => {
  query = {
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maxTimeMS: vi.fn().mockReturnThis(),
    lean: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([{ _id: id, title: 'Mongoose', author: 'Hidden', __v: 0 }])
  }
  Article = { find: vi.fn().mockReturnValue(query) }
  req = {
    app: { locals: { database: { Article } } },
    validatedFilter: { category: 'Database' },
    validatedProjection: { _id: 1, title: 1 },
    selectedFields: ['_id', 'title'],
    validatedSort: { title: -1, _id: -1 },
    validatedSkip: 5,
    validatedLimit: 10
  }
  res = { status: vi.fn().mockReturnThis(), json: vi.fn(), destroyed: false }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

describe('HW10 Mongoose reads', () => {
  test('searches with validated filters and projection, bounded lean query and safe serialization', async () => {
    await searchDatabaseArticles(req, res)
    expect(Article.find).toHaveBeenCalledExactlyOnceWith(req.validatedFilter, req.validatedProjection)
    expect(query.sort).toHaveBeenCalledExactlyOnceWith({ _id: 1 })
    expect(query.limit).toHaveBeenCalledExactlyOnceWith(100)
    expect(query.maxTimeMS).toHaveBeenCalledExactlyOnceWith(10000)
    expect(query.lean).toHaveBeenCalledTimes(1)
    expect(query.exec).toHaveBeenCalledTimes(1)
    expect(res.status).toHaveBeenCalledWith(200)
    expect(res.json).toHaveBeenCalledWith({ count: 1, documents: [{ _id: id.toHexString(), title: 'Mongoose' }] })
  })

  test('paginates with validated sorting, skip and limit', async () => {
    await paginateDatabaseArticles(req, res)
    expect(Article.find).toHaveBeenCalledExactlyOnceWith(req.validatedFilter, req.validatedProjection)
    expect(query.sort).toHaveBeenCalledExactlyOnceWith(req.validatedSort)
    expect(query.skip).toHaveBeenCalledExactlyOnceWith(5)
    expect(query.limit).toHaveBeenCalledExactlyOnceWith(10)
    expect(query.maxTimeMS).toHaveBeenCalledExactlyOnceWith(10000)
    expect(query.lean).toHaveBeenCalledTimes(1)
    expect(query.exec).toHaveBeenCalledTimes(1)
    expect(res.status).toHaveBeenCalledWith(200)
    expect(res.json).toHaveBeenCalledWith({ count: 1, skip: 5, limit: 10, documents: [{ _id: id.toHexString(), title: 'Mongoose' }] })
  })

  test.each([['search', searchDatabaseArticles], ['pagination', paginateDatabaseArticles]])('returns 503 without an Article model: %s', async (_name, handler) => {
    req.app.locals.database = {}
    await handler(req, res)
    expect(Article.find).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(503)
    expect(res.json).toHaveBeenCalledWith({ error: 'Database unavailable' })
  })

  test.each([['search', searchDatabaseArticles], ['pagination', paginateDatabaseArticles]])('sanitizes database failures: %s', async (_name, handler) => {
    query.exec.mockRejectedValue(new Error('private connection details'))
    await handler(req, res)
    expect(res.status).toHaveBeenCalledWith(503)
    expect(res.json).toHaveBeenCalledWith({ error: 'Database unavailable' })
    expect(console.error).toHaveBeenCalledTimes(1)
  })

  test('returns an empty page without changing metadata', async () => {
    query.exec.mockResolvedValue([])
    await paginateDatabaseArticles(req, res)
    expect(res.json).toHaveBeenCalledWith({ count: 0, skip: 5, limit: 10, documents: [] })
  })

  test('omits invalid scalar values and unselected fields', async () => {
    query.exec.mockResolvedValue([{ _id: 'invalid', title: 123, author: 'Hidden' }])
    await searchDatabaseArticles(req, res)
    expect(res.json).toHaveBeenCalledWith({ count: 1, documents: [{}] })
  })

  test.each([['search', searchDatabaseArticles], ['pagination', paginateDatabaseArticles]])('does not send a response after disconnect: %s', async (_name, handler) => {
    res.destroyed = true
    await handler(req, res)
    expect(res.json).not.toHaveBeenCalled()
  })
})
