// @vitest-environment node
import mongoose from 'mongoose'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import * as writes from '../controllers/mongooseArticleWrites.mjs'

const article = {
  title: 'Mongoose',
  description: 'Model-based writes.',
  category: 'Database',
  author: 'Express Studio'
}
const id = new mongoose.Types.ObjectId()
let req
let res
let Article

beforeEach(() => {
  Article = {
    insertOne: vi.fn().mockResolvedValue({ _id: id }),
    insertMany: vi.fn().mockResolvedValue({
      acknowledged: true, insertedCount: 1, insertedIds: { 0: id }
    }),
    updateOne: vi.fn().mockResolvedValue({
      acknowledged: true, matchedCount: 1, modifiedCount: 1
    }),
    updateMany: vi.fn().mockResolvedValue({
      acknowledged: true, matchedCount: 2, modifiedCount: 2
    }),
    replaceOne: vi.fn().mockResolvedValue({
      acknowledged: true, matchedCount: 1, modifiedCount: 1
    }),
    deleteOne: vi.fn().mockResolvedValue({ acknowledged: true, deletedCount: 1 }),
    deleteMany: vi.fn().mockResolvedValue({ acknowledged: true, deletedCount: 2 })
  }
  req = {
    app: { locals: { database: { Article } } },
    validatedArticle: article,
    validatedArticles: [article],
    validatedUpdate: { title: 'Updated' },
    validatedFilter: { category: 'Database' },
    databaseId: id
  }
  res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() }
})

function expectResponse(status, body) {
  expect(res.status).toHaveBeenCalledExactlyOnceWith(status)
  expect(res.json).toHaveBeenCalledExactlyOnceWith(body)
}

const updateOptions = { upsert: false, runValidators: true, w: 1 }

describe('HW10 Mongoose model writes', () => {
  test('maps a saved document to the existing single insert response', async () => {
    await writes.insertArticle(req, res)
    expect(Article.insertOne).toHaveBeenCalledExactlyOnceWith(article, { w: 1 })
    expectResponse(201, { acknowledged: true, insertedId: id.toString() })
  })

  test('uses ordered batch validation and preserves the raw result contract', async () => {
    await writes.insertArticles(req, res)
    expect(Article.insertMany).toHaveBeenCalledExactlyOnceWith([article], {
      ordered: true, rawResult: true, w: 1
    })
    expectResponse(201, { acknowledged: true, insertedCount: 1, insertedIds: [id.toString()] })
  })

  test('updates one document with schema validators and no upsert', async () => {
    await writes.updateDatabaseArticle(req, res)
    expect(Article.updateOne).toHaveBeenCalledExactlyOnceWith(
      { _id: id }, { $set: req.validatedUpdate }, updateOptions
    )
    expectResponse(200, { acknowledged: true, matchedCount: 1, modifiedCount: 1 })
  })

  test('updates multiple documents with schema validators', async () => {
    await writes.updateDatabaseArticles(req, res)
    expect(Article.updateMany).toHaveBeenCalledExactlyOnceWith(
      req.validatedFilter, { $set: req.validatedUpdate }, updateOptions
    )
    expectResponse(200, { acknowledged: true, matchedCount: 2, modifiedCount: 2 })
  })

  test('replaces a document with schema validators', async () => {
    await writes.replaceDatabaseArticle(req, res)
    expect(Article.replaceOne).toHaveBeenCalledExactlyOnceWith({ _id: id }, article, updateOptions)
    expectResponse(200, { acknowledged: true, matchedCount: 1, modifiedCount: 1 })
  })

  test('deletes one document by ObjectId', async () => {
    await writes.deleteDatabaseArticle(req, res)
    expect(Article.deleteOne).toHaveBeenCalledExactlyOnceWith({ _id: id }, { w: 1 })
    expectResponse(200, { acknowledged: true, deletedCount: 1 })
  })

  test('deletes multiple documents using the validated filter', async () => {
    await writes.deleteDatabaseArticles(req, res)
    expect(Article.deleteMany).toHaveBeenCalledExactlyOnceWith(req.validatedFilter, { w: 1 })
    expectResponse(200, { acknowledged: true, deletedCount: 2 })
  })

  test('returns 404 for an unmatched single update', async () => {
    Article.updateOne.mockResolvedValueOnce({ acknowledged: true, matchedCount: 0, modifiedCount: 0 })
    await writes.updateDatabaseArticle(req, res)
    expectResponse(404, { error: 'Article not found' })
  })

  test('rejects an unavailable model without accessing a collection', async () => {
    req.app.locals.database = {}
    await writes.insertArticle(req, res)
    expectResponse(503, { error: 'Database unavailable' })
    expect(Article.insertOne).not.toHaveBeenCalled()
  })

  test('returns a sanitized client error for schema validation failures', async () => {
    Article.updateOne.mockRejectedValueOnce(new mongoose.Error.ValidationError())
    await writes.updateDatabaseArticle(req, res)
    expectResponse(400, { error: 'Invalid article data' })
  })

  test('does not expose cast error details', async () => {
    Article.insertOne.mockRejectedValueOnce(new mongoose.Error.CastError('String', 123, 'title'))
    await writes.insertArticle(req, res)
    expectResponse(400, { error: 'Invalid article data' })
  })

  test('does not report an unacknowledged batch as successful', async () => {
    Article.insertMany.mockResolvedValueOnce({ acknowledged: false })
    await writes.insertArticles(req, res)
    expectResponse(503, {
      error: 'Database unavailable',
      warning: 'Some documents may have been inserted. Check the database before retrying.'
    })
  })

  test('returns a conflict without retrying a partially failed batch', async () => {
    Article.insertMany.mockRejectedValueOnce(Object.assign(new Error('private'), { code: 11000 }))
    await writes.insertArticles(req, res)
    expectResponse(409, {
      error: 'Duplicate document conflict',
      warning: 'Some documents may have been inserted. Check the database before retrying.'
    })
    expect(Article.insertMany).toHaveBeenCalledTimes(1)
  })

  test('preserves the uncertain write warning after a database failure', async () => {
    Article.deleteOne.mockRejectedValueOnce(new Error('private'))
    await writes.deleteDatabaseArticle(req, res)
    expectResponse(503, {
      error: 'Database unavailable',
      warning: 'Write outcome may be uncertain. Check the database before retrying.'
    })
  })
})
