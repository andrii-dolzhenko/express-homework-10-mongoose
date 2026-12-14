import { mockQuery } from './helpers/mongooseQuery.js'
import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest'
import request from 'supertest'
import { app } from '../app.mjs'

const DATABASE_ROUTE = '/articles/database'

const documents = [
  {
    _id: '6b0d826387a8b7abe8312f2e',
    title: 'MongoDB test article',
    description: 'Reading documents from a cloud database.',
    category: 'Database',
    author: 'Express Studio'
  },
  {
    _id: '6b0d826387a8b7abe8312f2f',
    title: 'Express REST API test article',
    description: 'Working with routes and controllers.',
    category: 'Backend',
    author: 'Express Studio'
  }
]

function mockDatabase(records = documents) {
  const exec = vi.fn().mockResolvedValue(records)
  const query = mockQuery({ exec })
  const find = vi.fn().mockReturnValue(query)

  app.locals.database = {
    databaseName: 'express_studio_hw07',
    Article: { find }
  }

  return { find, exec, query }
}

describe('HW06 MongoDB articles', () => {
  beforeEach(() => {
    mockDatabase()
  })

  afterEach(() => {
    delete app.locals.database
  })

  test('GET /articles/database returns 200 OK', async () => {
    const response = await request(app).get(DATABASE_ROUTE)

    expect(response.status).toBe(200)
  })

  test('renders an HTML page rather than JSON', async () => {
    const response = await request(app)
      .get(DATABASE_ROUTE)
      .set('Accept', 'text/html')

    expect(response.headers['content-type']).toMatch(/^text\/html/)
    expect(response.text).toContain('<!DOCTYPE html>')
    expect(response.text).toContain('Mongoose article library')
  })

  test('renders all document fields and the document count', async () => {
    const response = await request(app).get(DATABASE_ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('2 documents')

    for (const document of documents) {
      for (const value of Object.values(document)) {
        expect(response.text).toContain(value)
      }
    }
  })

  test('renders an empty state when the collection is empty', async () => {
    mockDatabase([])

    const response = await request(app).get(DATABASE_ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('0 documents')
    expect(response.text).toContain(
      'No articles found in the MongoDB collection.'
    )
    expect(response.text).not.toContain('record-card database-card')
  })

  test('returns 503 when the database query fails', async () => {
    const { exec } = mockDatabase()

    exec.mockRejectedValueOnce(new Error('Sensitive database error'))

    const response = await request(app).get(DATABASE_ROUTE)

    expect(response.status).toBe(503)
    expect(response.text).toBe('Database unavailable')
    expect(response.text).not.toContain('Sensitive database error')
  })

  test('returns 503 when no database connection is configured', async () => {
    delete app.locals.database

    const response = await request(app).get(DATABASE_ROUTE)

    expect(response.status).toBe(503)
    expect(response.text).toBe('Database unavailable')
  })

  test('reads the articles collection using a fixed filter and projection', async () => {
    const { find, exec, query } = mockDatabase()

    await request(app).get(DATABASE_ROUTE)

    expect(find).toHaveBeenCalledExactlyOnceWith({}, {
      _id: 1,
      title: 1,
      description: 1,
      category: 1,
      author: 1
    })
    expect(query.sort).toHaveBeenCalledExactlyOnceWith({ _id: 1 })
    expect(query.limit).toHaveBeenCalledExactlyOnceWith(100)
    expect(query.maxTimeMS).toHaveBeenCalledExactlyOnceWith(10000)
    expect(query.lean).toHaveBeenCalledTimes(1)
    expect(exec).toHaveBeenCalledTimes(1)
  })

  test('escapes potentially unsafe HTML in document fields', async () => {
    const unsafe = '<script>alert(1)</script>'

    mockDatabase([
      {
        _id: 'test-xss',
        title: unsafe,
        description: unsafe,
        category: unsafe,
        author: unsafe
      }
    ])

    const response = await request(app).get(DATABASE_ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).not.toContain(unsafe)
    expect(response.text).toContain(
      '&lt;script&gt;alert(1)&lt;/script&gt;'
    )
  })

  test('renders shared navigation with Database as the active page', async () => {
    const response = await request(app).get(DATABASE_ROUTE)

    const nav = response.text.match(
      /<nav class="site-nav"[^>]*>[\s\S]*?<\/nav>/
    )?.[0]

    expect(nav).toBeTruthy()

    const labels = [...nav.matchAll(
      /<a class="nav-link"[^>]*>([^<]*)<\/a>/g
    )].map(match => match[1])

    expect(labels).toEqual(['Demo', 'Users', 'Articles', 'Database'])

    expect(nav).toContain(
      'href="/articles/database" aria-current="page"'
    )

    expect(response.text).toContain('EXPRESS / HOMEWORK 10 / MONGOOSE')
  })

  test('renders the dark theme stored in the browser cookie', async () => {
    const agent = request.agent(app)

    await agent.post('/theme')
      .set('Accept', 'application/json')
      .send({ theme: 'dark' })

    const response = await agent.get(DATABASE_ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('data-theme="dark"')
  })

  test('theme form redirects safely back to the database page', async () => {
    const agent = request.agent(app)

    const redirect = await agent.post('/theme')
      .type('form')
      .send({ theme: 'dark', next: DATABASE_ROUTE })

    expect(redirect.status).toBe(303)
    expect(redirect.headers.location).toBe(DATABASE_ROUTE)

    const response = await agent.get(DATABASE_ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('data-theme="dark"')
  })

  test('references shared styles, favicon, and theme controls', async () => {
    const response = await request(app).get(DATABASE_ROUTE)

    expect(response.text).toContain('href="/assets/css/styles.css"')
    expect(response.text).toContain('href="/assets/favicon.svg"')
    expect(response.text).toContain('href="/favicon.ico"')
    expect(response.text).toContain('action="/theme"')
    expect(response.text).toContain(
      'name="next" value="/articles/database"'
    )
  })
})
