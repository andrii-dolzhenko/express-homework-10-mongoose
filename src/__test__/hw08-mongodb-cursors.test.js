import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import request from 'supertest'
import { ObjectId } from 'mongodb'
import { app } from '../app.mjs'

const BASE = '/articles/database'

const records = [
  {
    _id: new ObjectId('000000000000000000000001'),
    title: 'Express.js',
    description: 'Web framework',
    category: 'Backend',
    author: 'Alice',
    password: 'private-value'
  },
  {
    _id: new ObjectId('000000000000000000000002'),
    title: 'MongoDB',
    description: 'Document database',
    category: 'Database',
    author: 'Bob'
  },
  {
    _id: new ObjectId('000000000000000000000003'),
    title: 'Node.js',
    description: 'JavaScript runtime',
    category: 'Backend',
    author: 'Alice'
  }
]

let cursor
let find
let collection

function installDatabase(documents = records, failure = null) {
  cursor = {
    close: vi.fn().mockResolvedValue(undefined),
    toArray: vi.fn(() => {
      throw new Error('toArray must not be used')
    }),

    async *[Symbol.asyncIterator]() {
      if (failure) throw failure

      for (const document of documents) {
        yield document
      }
    }
  }

  find = vi.fn().mockReturnValue(cursor)
  collection = vi.fn().mockReturnValue({ find })

  app.locals.database = { collection }
}

function parseNDJSON(response) {
  return response.text
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line))
}

beforeEach(() => {
  installDatabase()
})

afterEach(() => {
  delete app.locals.database
  vi.restoreAllMocks()
})

describe('HW08 MongoDB cursor streaming', () => {
  it('streams documents as NDJSON without toArray', async () => {
    const response = await request(app)
      .get(`${BASE}/cursor`)
      .expect(200)

    expect(response.headers['content-type'])
      .toContain('application/x-ndjson')

    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.headers['x-content-type-options']).toBe('nosniff')

    const documents = parseNDJSON(response)

    expect(documents).toHaveLength(3)
    expect(documents[0]._id).toBe('000000000000000000000001')
    expect(documents[0].title).toBe('Express.js')
    expect(documents[0]).not.toHaveProperty('password')

    expect(cursor.toArray).not.toHaveBeenCalled()
    expect(cursor.close).toHaveBeenCalled()
    expect(collection).toHaveBeenCalledWith('articles')
  })

  it('uses bounded default cursor options', async () => {
    await request(app).get(`${BASE}/cursor`).expect(200)

    expect(find).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        sort: { _id: 1 },
        limit: 100,
        skip: 0,
        batchSize: 100,
        maxTimeMS: 10000
      })
    )
  })

  it('supports exact-match filters and safe projection', async () => {
    const response = await request(app)
      .get(`${BASE}/cursor`)
      .query({
        category: 'Backend',
        fields: 'title,-_id',
        sort: 'title',
        order: 'desc',
        limit: '1000'
      })
      .expect(200)

    expect(find).toHaveBeenCalledWith(
      { category: 'Backend' },
      expect.objectContaining({
        projection: { title: 1, _id: 0 },
        sort: { title: -1, _id: -1 },
        limit: 1000
      })
    )

    for (const document of parseNDJSON(response)) {
      expect(Object.keys(document)).toEqual(['title'])
    }
  })

  it('returns an empty stream for an empty collection', async () => {
    installDatabase([])

    const response = await request(app)
      .get(`${BASE}/cursor`)
      .expect(200)

    expect(response.text).toBe('')
    expect(cursor.close).toHaveBeenCalled()
  })

  it('omits malformed values and private fields', async () => {
    installDatabase([{
      _id: 'invalid-id',
      title: { private: true },
      description: ['unexpected'],
      category: 'Backend',
      author: 123,
      secret: 'hidden'
    }])

    const response = await request(app)
      .get(`${BASE}/cursor`)
      .expect(200)

    expect(parseNDJSON(response)).toEqual([
      { category: 'Backend' }
    ])
  })

  it('returns 503 when the database is unavailable', async () => {
    delete app.locals.database

    const response = await request(app)
      .get(`${BASE}/cursor`)
      .expect(503)

    expect(response.body).toEqual({
      error: 'Database unavailable'
    })
  })

  it('sanitizes database errors before streaming starts', async () => {
    installDatabase([], new Error('mongodb+srv://private-secret'))

    const response = await request(app)
      .get(`${BASE}/cursor`)
      .expect(503)

    expect(response.body).toEqual({
      error: 'Database unavailable'
    })

    expect(response.text).not.toContain('private-secret')
    expect(cursor.close).toHaveBeenCalled()
  })

  it('handles synchronous cursor creation errors', async () => {
    find.mockImplementation(() => {
      throw new Error('Internal database failure')
    })

    await request(app).get(`${BASE}/cursor`).expect(503)
  })

  it('handles cursor cleanup failures without exposing details', async () => {
    cursor.close.mockRejectedValue(new Error('Private cleanup error'))

    const response = await request(app)
      .get(`${BASE}/cursor`)
      .expect(200)

    expect(parseNDJSON(response)).toHaveLength(3)
    expect(response.text).not.toContain('Private cleanup error')
  })

  it('iterates a large result without toArray', async () => {
    installDatabase(Array.from({ length: 1000 }, (_, index) => ({
      title: `Article ${index + 1}`,
      category: 'Backend'
    })))

    const response = await request(app)
      .get(`${BASE}/cursor?limit=1000`)
      .expect(200)

    const documents = parseNDJSON(response)

    expect(documents).toHaveLength(1000)
    expect(documents[0].title).toBe('Article 1')
    expect(documents[999].title).toBe('Article 1000')
    expect(cursor.toArray).not.toHaveBeenCalled()
    expect(cursor.close).toHaveBeenCalled()
  })
})

describe('HW08 MongoDB pagination', () => {
  it('returns bounded JSON using cursor iteration', async () => {
    const response = await request(app)
      .get(`${BASE}/paginated`)
      .expect(200)

    expect(response.body).toMatchObject({
      count: 3,
      skip: 0,
      limit: 20
    })

    expect(response.body.documents).toHaveLength(3)
    expect(cursor.toArray).not.toHaveBeenCalled()
    expect(cursor.close).toHaveBeenCalled()
  })

  it('passes sort, skip and limit to MongoDB', async () => {
    installDatabase(records.slice(1, 2))

    const response = await request(app)
      .get(`${BASE}/paginated`)
      .query({
        sort: 'title',
        order: 'asc',
        skip: '1',
        limit: '1',
        fields: 'title,-_id'
      })
      .expect(200)

    expect(find).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        sort: { title: 1, _id: 1 },
        skip: 1,
        limit: 1,
        projection: { title: 1, _id: 0 }
      })
    )

    expect(response.body).toEqual({
      count: 1,
      skip: 1,
      limit: 1,
      documents: [{ title: 'MongoDB' }]
    })
  })

  it('returns an empty page beyond available results', async () => {
    installDatabase([])

    const response = await request(app)
      .get(`${BASE}/paginated?skip=100`)
      .expect(200)

    expect(response.body).toEqual({
      count: 0,
      skip: 100,
      limit: 20,
      documents: []
    })

    expect(cursor.close).toHaveBeenCalled()
  })

  it('returns 503 when the database is unavailable', async () => {
    delete app.locals.database

    await request(app).get(`${BASE}/paginated`).expect(503)
  })

  it('sanitizes iteration errors and closes the cursor', async () => {
    installDatabase([], new Error('Private database error'))

    const response = await request(app)
      .get(`${BASE}/paginated`)
      .expect(503)

    expect(response.body).toEqual({
      error: 'Database unavailable'
    })

    expect(cursor.close).toHaveBeenCalled()
  })

  it('handles synchronous cursor creation errors', async () => {
    find.mockImplementation(() => {
      throw new Error('Internal database failure')
    })

    await request(app).get(`${BASE}/paginated`).expect(503)
  })
})

describe('HW08 advanced read validation and security', () => {
  const invalidQueries = [
    'limit=0',
    'limit=-1',
    'limit=1.5',
    'limit=1e3',
    'limit=01',
    'limit=',
    'limit=NaN',
    'limit=Infinity',
    'limit=9007199254740992',
    'limit=1&limit=2',
    'limit%5B%24gt%5D=0',
    'sort=password',
    'sort=%24natural',
    'sort=title&sort=author',
    'order=invalid',
    'order=asc&order=desc',
    'fields=password',
    'fields=title,-author',
    'fields=title,title',
    'fields=',
    'fields=title&fields=author',
    'category%5B%24ne%5D=x',
    'author=Alice&author=Bob',
    'title=%20',
    'unknown=value',
    '__proto__=polluted',
    'constructor=value',
    '%24where=malicious'
  ]

  for (const endpoint of ['cursor', 'paginated']) {
    it.each(invalidQueries)(
      `${endpoint} rejects %s without querying MongoDB`,
      async query => {
        await request(app)
          .get(`${BASE}/${endpoint}?${query}`)
          .expect(400)

        expect(collection).not.toHaveBeenCalled()
        expect(find).not.toHaveBeenCalled()
      }
    )
  }

  it.each([
    'limit=10001',
    'skip=0'
  ])('cursor rejects %s', async query => {
    await request(app)
      .get(`${BASE}/cursor?${query}`)
      .expect(400)

    expect(find).not.toHaveBeenCalled()
  })

  it.each([
    'limit=101',
    'skip=-1',
    'skip=1.5',
    'skip=10001',
    'skip=1e2',
    'skip=',
    'skip=0&skip=1'
  ])('pagination rejects %s', async query => {
    await request(app)
      .get(`${BASE}/paginated?${query}`)
      .expect(400)

    expect(find).not.toHaveBeenCalled()
  })

  it('accepts the maximum cursor limit', async () => {
    await request(app)
      .get(`${BASE}/cursor?limit=10000`)
      .expect(200)

    expect(find).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ limit: 10000 })
    )
  })

  it('accepts maximum pagination boundaries', async () => {
    await request(app)
      .get(`${BASE}/paginated?limit=100&skip=10000`)
      .expect(200)

    expect(find).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        limit: 100,
        skip: 10000
      })
    )
  })
})
