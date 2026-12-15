// @vitest-environment node
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import express from 'express'
import request from 'supertest'
import { resolve } from 'node:path'
import { listDatabaseArticles } from '../controllers/mongooseArticleReads.mjs'

const record = {
  _id: '6b0d826387a8b7abe8312f2e',
  title: 'Mongoose article',
  description: 'Reading through a model',
  category: 'Database',
  author: 'Express Studio'
}
let app, Article, query

beforeEach(() => {
  query = {
    sort: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maxTimeMS: vi.fn().mockReturnThis(),
    lean: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([record])
  }
  Article = { find: vi.fn().mockReturnValue(query) }
  app = express()
  app.set('views', resolve(process.cwd(), 'src/views'))
  app.locals.database = { databaseName: 'express_studio_hw10', Article }
  app.locals.theme = 'light'
  app.locals.currentPath = '/articles/database'
  app.get('/articles/database', listDatabaseArticles)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

describe('HW10 Mongoose server-rendered workspace', () => {
  test('renders model records with a bounded projected lean query', async () => {
    const response = await request(app).get('/articles/database')
    expect(response.status).toBe(200)
    expect(response.headers['content-type']).toMatch(/^text\/html/)
    for (const value of Object.values(record)) expect(response.text).toContain(value)
    expect(response.text).toContain('express_studio_hw10')
    expect(Article.find).toHaveBeenCalledExactlyOnceWith({}, {
      _id: 1, title: 1, description: 1, category: 1, author: 1
    })
    expect(query.sort).toHaveBeenCalledExactlyOnceWith({ _id: 1 })
    expect(query.limit).toHaveBeenCalledExactlyOnceWith(100)
    expect(query.maxTimeMS).toHaveBeenCalledExactlyOnceWith(10000)
    expect(query.lean).toHaveBeenCalledTimes(1)
    expect(query.exec).toHaveBeenCalledTimes(1)
  })

  test('renders the empty collection state', async () => {
    query.exec.mockResolvedValue([])
    const response = await request(app).get('/articles/database')
    expect(response.status).toBe(200)
    expect(response.text).toContain('No articles found in the MongoDB collection.')
  })

  test('escapes untrusted article text and normalizes legacy fields', async () => {
    query.exec.mockResolvedValue([{ ...record, title: '<script>alert(1)</script>', category: null }])
    const response = await request(app).get('/articles/database')
    expect(response.status).toBe(200)
    expect(response.text).not.toContain('<script>alert(1)</script>')
    expect(response.text).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(response.text).toContain('ARTICLE')
  })

  test('returns 503 without an Article model', async () => {
    delete app.locals.database.Article
    const response = await request(app).get('/articles/database')
    expect(response.status).toBe(503)
    expect(response.text).toBe('Database unavailable')
    expect(Article.find).not.toHaveBeenCalled()
  })

  test('sanitizes database query failures', async () => {
    query.exec.mockRejectedValue(new Error('Private database details'))
    const response = await request(app).get('/articles/database')
    expect(response.status).toBe(503)
    expect(response.text).toBe('Database unavailable')
    expect(console.error).toHaveBeenCalledExactlyOnceWith('[DATABASE] Failed to read articles')
  })

  test('does not render after a client disconnects', async () => {
    const req = { app }
    const res = { destroyed: true, status: vi.fn(), render: vi.fn() }
    await listDatabaseArticles(req, res)
    expect(res.status).not.toHaveBeenCalled()
    expect(res.render).not.toHaveBeenCalled()
  })
})
