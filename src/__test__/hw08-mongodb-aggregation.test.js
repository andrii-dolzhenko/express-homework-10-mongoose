import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import request from 'supertest'
import { app } from '../app.mjs'
import { getDatabaseArticleStats } from '../controllers/databaseArticles.mjs'

const BASE = '/articles/database/stats'

const EMPTY_STATS = {
  totalArticles: 0,
  uniqueAuthors: 0,
  uniqueCategories: 0,
  averageArticlesPerCategory: 0,
  categories: []
}

const SAMPLE_RESULT = {
  totals: [{ count: 6 }],
  authors: [{ count: 3 }],
  categorySummary: [{ count: 2, average: 3 }],
  categories: [
    { category: 'Backend', count: 4 },
    { category: 'Database', count: 2 }
  ]
}

let cursor
let aggregate
let collection

function installDatabase(result = SAMPLE_RESULT) {
  cursor = {
    next: vi.fn().mockResolvedValue(result),
    close: vi.fn().mockResolvedValue(undefined),
    toArray: vi.fn(() => {
      throw new Error('toArray must not be used')
    })
  }

  aggregate = vi.fn().mockReturnValue(cursor)
  collection = vi.fn().mockReturnValue({ aggregate })

  app.locals.database = { collection }
}

function getPipeline() {
  return aggregate.mock.calls[0][0]
}

function getFacets() {
  return getPipeline().find(stage => stage.$facet).$facet
}

beforeEach(() => {
  installDatabase()
})

afterEach(() => {
  delete app.locals.database
  vi.restoreAllMocks()
})

describe('HW08 MongoDB aggregation API', () => {
  it('returns article statistics without authentication', async () => {
    const response = await request(app)
      .get(BASE)
      .expect(200)

    expect(response.body).toEqual({
      totalArticles: 6,
      uniqueAuthors: 3,
      uniqueCategories: 2,
      averageArticlesPerCategory: 3,
      categories: [
        { category: 'Backend', count: 4 },
        { category: 'Database', count: 2 }
      ]
    })

    expect(collection).toHaveBeenCalledWith('articles')
    expect(aggregate).toHaveBeenCalledTimes(1)
    expect(cursor.next).toHaveBeenCalledTimes(1)
    expect(cursor.toArray).not.toHaveBeenCalled()
    expect(cursor.close).toHaveBeenCalledTimes(1)
  })

  it('returns zero statistics for empty aggregation facets', async () => {
    installDatabase({
      totals: [],
      authors: [],
      categorySummary: [],
      categories: []
    })

    const response = await request(app)
      .get(BASE)
      .expect(200)

    expect(response.body).toEqual(EMPTY_STATS)
  })

  it('handles a cursor without an aggregation result', async () => {
    installDatabase(null)

    const response = await request(app)
      .get(BASE)
      .expect(200)

    expect(response.body).toEqual(EMPTY_STATS)
    expect(cursor.close).toHaveBeenCalledTimes(1)
  })

  it('handles a single article result', async () => {
    installDatabase({
      totals: [{ count: 1 }],
      authors: [{ count: 1 }],
      categorySummary: [{ count: 1, average: 1 }],
      categories: [{ category: 'Backend', count: 1 }]
    })

    const response = await request(app)
      .get(BASE)
      .expect(200)

    expect(response.body).toEqual({
      totalArticles: 1,
      uniqueAuthors: 1,
      uniqueCategories: 1,
      averageArticlesPerCategory: 1,
      categories: [{ category: 'Backend', count: 1 }]
    })
  })

  it('preserves fractional average values', async () => {
    installDatabase({
      totals: [{ count: 5 }],
      authors: [{ count: 2 }],
      categorySummary: [{ count: 2, average: 2.5 }],
      categories: [
        { category: 'Backend', count: 3 },
        { category: 'Database', count: 2 }
      ]
    })

    const response = await request(app)
      .get(BASE)
      .expect(200)

    expect(response.body.averageArticlesPerCategory).toBe(2.5)
  })

  it('preserves total count when grouping fields are invalid', async () => {
    installDatabase({
      totals: [{ count: 3 }],
      authors: [],
      categorySummary: [],
      categories: []
    })

    const response = await request(app)
      .get(BASE)
      .expect(200)

    expect(response.body).toEqual({
      ...EMPTY_STATS,
      totalArticles: 3
    })
  })

  it('handles missing aggregation facets', async () => {
    installDatabase({})

    const response = await request(app)
      .get(BASE)
      .expect(200)

    expect(response.body).toEqual(EMPTY_STATS)
  })

  it('preserves global statistics beyond the top category limit', async () => {
    const categories = Array.from(
      { length: 20 },
      (_, index) => ({
        category: `Category ${index + 1}`,
        count: 2
      })
    )

    installDatabase({
      totals: [{ count: 50 }],
      authors: [{ count: 10 }],
      categorySummary: [{ count: 25, average: 2 }],
      categories
    })

    const response = await request(app)
      .get(BASE)
      .expect(200)

    expect(response.body.totalArticles).toBe(50)
    expect(response.body.uniqueCategories).toBe(25)
    expect(response.body.categories).toHaveLength(20)
    expect(response.body.averageArticlesPerCategory).toBe(2)
  })

  it('passes normalized exact-match filters to MongoDB', async () => {
    await request(app)
      .get(BASE)
      .query({
        title: ' Express.js ',
        category: ' Backend ',
        author: ' Alice '
      })
      .expect(200)

    expect(getPipeline()[0]).toEqual({
      $match: {
        title: 'Express.js',
        category: 'Backend',
        author: 'Alice'
      }
    })
  })

  it('uses an empty filter when no parameters are supplied', async () => {
    await request(app).get(BASE).expect(200)

    expect(getPipeline()[0]).toEqual({ $match: {} })
  })
})

describe('HW08 aggregation pipeline structure', () => {
  it('projects only fields required for statistics', async () => {
    await request(app).get(BASE).expect(200)

    expect(getPipeline()[1]).toEqual({
      $project: {
        _id: 0,
        author: 1,
        category: 1
      }
    })
  })

  it('counts all matching articles in MongoDB', async () => {
    await request(app).get(BASE).expect(200)

    expect(getFacets().totals).toEqual([
      { $count: 'count' }
    ])
  })

  it('counts unique authors using group and count', async () => {
    await request(app).get(BASE).expect(200)

    expect(getFacets().authors).toContainEqual({
      $group: { _id: '$author' }
    })

    expect(getFacets().authors).toContainEqual({
      $count: 'count'
    })
  })

  it.each([
    ['authors', 'author'],
    ['categorySummary', 'category'],
    ['categories', 'category']
  ])('validates scalar grouping values in %s', async (facet, field) => {
    await request(app).get(BASE).expect(200)

    expect(getFacets()[facet][0]).toEqual({
      $match: {
        $expr: {
          $cond: [
            { $eq: [{ $type: `$${field}` }, 'string'] },
            { $ne: [{ $trim: { input: `$${field}` } }, ''] },
            false
          ]
        }
      }
    })
  })

  it('computes category counts and average on the database server', async () => {
    await request(app).get(BASE).expect(200)

    expect(getFacets().categorySummary).toContainEqual({
      $group: {
        _id: '$category',
        count: { $sum: 1 }
      }
    })

    expect(getFacets().categorySummary).toContainEqual({
      $group: {
        _id: null,
        count: { $sum: 1 },
        average: { $avg: '$count' }
      }
    })
  })

  it('sorts categories deterministically before limiting results', async () => {
    await request(app).get(BASE).expect(200)

    const categories = getFacets().categories

    const sortIndex = categories.findIndex(stage => stage.$sort)
    const limitIndex = categories.findIndex(stage => stage.$limit)

    expect(sortIndex).toBeGreaterThan(-1)
    expect(limitIndex).toBeGreaterThan(sortIndex)

    expect(categories[sortIndex]).toEqual({
      $sort: { count: -1, _id: 1 }
    })

    expect(categories[limitIndex]).toEqual({
      $limit: 20
    })
  })

  it('does not limit the global category summary', async () => {
    await request(app).get(BASE).expect(200)

    expect(
      getFacets().categorySummary.some(stage => '$limit' in stage)
    ).toBe(false)
  })

  it('returns category labels without internal group identifiers', async () => {
    await request(app).get(BASE).expect(200)

    expect(getFacets().categories.at(-1)).toEqual({
      $project: {
        _id: 0,
        category: '$_id',
        count: 1
      }
    })
  })

  it('uses a bounded database execution time', async () => {
    await request(app).get(BASE).expect(200)

    expect(aggregate).toHaveBeenCalledWith(
      expect.any(Array),
      {
        maxTimeMS: 10000,
        allowDiskUse: true
      }
    )
  })

  it('does not use write stages or unbounded accumulator arrays', async () => {
    await request(app).get(BASE).expect(200)

    const serialized = JSON.stringify(getPipeline())

    for (const operator of [
      '$out',
      '$merge',
      '$addToSet',
      '$push',
      '$function',
      '$where'
    ]) {
      expect(serialized).not.toContain(`"${operator}"`)
    }
  })
})

describe('HW08 aggregation validation and security', () => {
  const invalidQueries = [
    'unknown=value',
    'limit=20',
    'skip=1',
    'sort=category',
    'order=desc',
    'fields=author',
    'title=',
    'category=',
    'author=',
    'title=%20',
    'category=%20',
    'author=%20',
    'title=A&title=B',
    'category=A&category=B',
    'author=A&author=B',
    'title%5B%24ne%5D=x',
    'category%5B%24gt%5D=x',
    'author%5B%24regex%5D=.*',
    '%24where=malicious',
    '%24or=malicious',
    '__proto__=polluted',
    'constructor=value',
    'prototype=value',
    'description=private'
  ]

  it.each(invalidQueries)(
    'rejects %s before querying MongoDB',
    async query => {
      await request(app)
        .get(`${BASE}?${query}`)
        .expect(400)

      expect(collection).not.toHaveBeenCalled()
      expect(aggregate).not.toHaveBeenCalled()
    }
  )

  it.each([
    ['title', 121],
    ['category', 61],
    ['author', 101]
  ])('rejects oversized %s filters', async (field, length) => {
    await request(app)
      .get(BASE)
      .query({ [field]: 'A'.repeat(length) })
      .expect(400)

    expect(aggregate).not.toHaveBeenCalled()
  })

  it.each([
    ['title', 120],
    ['category', 60],
    ['author', 100]
  ])('accepts maximum valid %s filter length', async (field, length) => {
    const value = 'A'.repeat(length)

    await request(app)
      .get(BASE)
      .query({ [field]: value })
      .expect(200)

    expect(getPipeline()[0]).toEqual({
      $match: { [field]: value }
    })
  })

  it('treats operator-like string values as literal filters', async () => {
    const value = '{"$ne":null}'

    await request(app)
      .get(BASE)
      .query({ author: value })
      .expect(200)

    expect(getPipeline()[0]).toEqual({
      $match: { author: value }
    })
  })
})

describe('HW08 aggregation error handling and lifecycle', () => {
  it('returns 503 when the database is unavailable', async () => {
    delete app.locals.database

    const response = await request(app)
      .get(BASE)
      .expect(503)

    expect(response.body).toEqual({
      error: 'Database unavailable'
    })
  })

  it('handles synchronous aggregation creation errors', async () => {
    aggregate.mockImplementation(() => {
      throw new Error('Private database connection details')
    })

    const response = await request(app)
      .get(BASE)
      .expect(503)

    expect(response.body).toEqual({
      error: 'Database unavailable'
    })

    expect(response.text).not.toContain('Private database')
  })

  it('sanitizes iteration errors and closes the cursor', async () => {
    cursor.next.mockRejectedValue(
      new Error('mongodb+srv://private-secret')
    )

    const response = await request(app)
      .get(BASE)
      .expect(503)

    expect(response.body).toEqual({
      error: 'Database unavailable'
    })

    expect(response.text).not.toContain('private-secret')
    expect(cursor.close).toHaveBeenCalledTimes(1)
  })

  it('handles cursor cleanup failures without leaking details', async () => {
    cursor.close.mockRejectedValue(
      new Error('Private cleanup failure')
    )

    const response = await request(app)
      .get(BASE)
      .expect(200)

    expect(response.body.totalArticles).toBe(6)
    expect(response.text).not.toContain('Private cleanup failure')
    expect(cursor.close).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])(
    'closes the cursor after disconnection with failure=%s',
    async failure => {
      const req = {
        app,
        validatedFilter: {}
      }

      const res = {
        destroyed: false,
        status: vi.fn(),
        json: vi.fn()
      }

      cursor.next.mockImplementation(async () => {
        res.destroyed = true

        if (failure) {
          throw new Error('Database operation interrupted')
        }

        return SAMPLE_RESULT
      })

      await getDatabaseArticleStats(req, res)

      expect(res.status).not.toHaveBeenCalled()
      expect(res.json).not.toHaveBeenCalled()
      expect(cursor.close).toHaveBeenCalledTimes(1)
    }
  )
})
