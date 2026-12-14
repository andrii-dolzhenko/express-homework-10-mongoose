import {
  describe, expect, test,
  beforeEach, afterEach, vi
} from 'vitest'
import request from 'supertest'
import { ObjectId } from 'mongodb'
import { app } from '../app.mjs'

const ROUTE = '/articles/database/search'
const ID = '507f1f77bcf86cd799439011'

const ARTICLE = {
  _id: new ObjectId(ID),
  title: 'MongoDB CRUD',
  description: 'Learning document operations.',
  category: 'Database',
  author: 'Express Studio'
}

const FULL_PROJECTION = {
  _id: 1,
  title: 1,
  description: 1,
  category: 1,
  author: 1
}

let collection
let find
let limit
let toArray

describe('HW07 MongoDB search and projection', () => {
  beforeEach(() => {
    toArray = vi.fn().mockResolvedValue([ARTICLE])
    limit = vi.fn().mockReturnValue({ toArray })
    find = vi.fn().mockReturnValue({ limit })
    collection = vi.fn().mockReturnValue({ find })

    app.locals.database = {
      databaseName: 'express_studio_hw07',
      collection
    }
  })

  afterEach(() => {
    delete app.locals.database
  })

  test('returns articles as JSON without authentication', async () => {
    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    expect(response.headers['content-type'])
      .toMatch(/^application\/json/)

    expect(response.body).toEqual({
      count: 1,
      documents: [{ ...ARTICLE, _id: ID }]
    })

    expect(collection).toHaveBeenCalledExactlyOnceWith('articles')
    expect(find).toHaveBeenCalledExactlyOnceWith({}, {
      sort: { _id: 1 },
      projection: FULL_PROJECTION
    })

    expect(limit).toHaveBeenCalledExactlyOnceWith(100)
    expect(toArray).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['title', 'MongoDB CRUD'],
    ['category', 'Database'],
    ['author', 'Express Studio']
  ])('filters documents by %s', async (field, value) => {
    const response = await request(app)
      .get(ROUTE)
      .query({ [field]: value })

    expect(response.status).toBe(200)

    expect(find).toHaveBeenCalledExactlyOnceWith(
      { [field]: value },
      { sort: { _id: 1 }, projection: FULL_PROJECTION }
    )
  })

  test('normalizes and combines exact-match filters', async () => {
    const response = await request(app)
      .get(ROUTE)
      .query({
        category: '  Database  ',
        author: '  Express Studio  '
      })

    expect(response.status).toBe(200)

    expect(find).toHaveBeenCalledExactlyOnceWith({
      category: 'Database',
      author: 'Express Studio'
    }, {
      sort: { _id: 1 },
      projection: FULL_PROJECTION
    })
  })

  test('returns an empty result when no documents match', async () => {
    toArray.mockResolvedValueOnce([])

    const response = await request(app)
      .get(ROUTE)
      .query({ category: 'Missing category' })

    expect(response.status).toBe(200)
    expect(response.body).toEqual({
      count: 0,
      documents: []
    })
  })

  test('supports inclusion projection with ObjectId by default', async () => {
    const response = await request(app)
      .get(ROUTE)
      .query({ fields: 'title,author' })

    expect(response.status).toBe(200)

    expect(find).toHaveBeenCalledExactlyOnceWith({}, {
      sort: { _id: 1 },
      projection: {
        _id: 1,
        title: 1,
        author: 1
      }
    })

    expect(response.body.documents).toEqual([{
      _id: ID,
      title: ARTICLE.title,
      author: ARTICLE.author
    }])
  })

  test('supports exclusion of ObjectId from inclusion projection', async () => {
    const response = await request(app)
      .get(ROUTE)
      .query({ fields: 'title,-_id' })

    expect(response.status).toBe(200)

    expect(find).toHaveBeenCalledExactlyOnceWith({}, {
      sort: { _id: 1 },
      projection: {
        title: 1,
        _id: 0
      }
    })

    expect(response.body.documents).toEqual([{
      title: ARTICLE.title
    }])
  })

  test('supports selecting only ObjectId', async () => {
    const response = await request(app)
      .get(ROUTE)
      .query({ fields: '_id' })

    expect(response.status).toBe(200)

    expect(find).toHaveBeenCalledExactlyOnceWith({}, {
      sort: { _id: 1 },
      projection: { _id: 1 }
    })

    expect(response.body.documents).toEqual([{ _id: ID }])
  })

  test('converts exclusion into a safe inclusion projection', async () => {
    const response = await request(app)
      .get(ROUTE)
      .query({ fields: '-description' })

    expect(response.status).toBe(200)

    expect(find).toHaveBeenCalledExactlyOnceWith({}, {
      sort: { _id: 1 },
      projection: {
        _id: 1,
        title: 1,
        category: 1,
        author: 1
      }
    })

    expect(response.body.documents[0])
      .not.toHaveProperty('description')
  })

  test('supports excluding multiple known fields', async () => {
    const response = await request(app)
      .get(ROUTE)
      .query({ fields: '-description,-author,-_id' })

    expect(response.status).toBe(200)

    expect(find).toHaveBeenCalledExactlyOnceWith({}, {
      sort: { _id: 1 },
      projection: {
        title: 1,
        category: 1,
        _id: 0
      }
    })

    expect(response.body.documents).toEqual([{
      title: ARTICLE.title,
      category: ARTICLE.category
    }])
  })

  test('combines search filters with projection', async () => {
    const response = await request(app)
      .get(ROUTE)
      .query({
        category: 'Database',
        fields: 'title, category'
      })

    expect(response.status).toBe(200)

    expect(find).toHaveBeenCalledExactlyOnceWith({
      category: 'Database'
    }, {
      sort: { _id: 1 },
      projection: {
        _id: 1,
        title: 1,
        category: 1
      }
    })
  })

  test.each([
    '',
    '   ',
    'passwordHash',
    '-internalToken',
    'title,-author',
    'title,title',
    'title,-title',
    'title,',
    ',title',
    'title,,author',
    '-',
    'title.value',
    '$where',
    '-_id,-title,-description,-category,-author'
  ])('rejects invalid projection: %s', async fields => {
    const response = await request(app)
      .get(ROUTE)
      .query({ fields })

    expect(response.status).toBe(400)
    expect(collection).not.toHaveBeenCalled()
  })

  test.each([
    { category: '' },
    { title: '   ' },
    { category: 'A'.repeat(61) },
    { title: 'A'.repeat(121) },
    { author: 'A'.repeat(101) },
    { passwordHash: 'hidden' },
    { '$where': 'untrusted-input' },
    { 'category[$ne]': 'Database' },
    { 'title.value': 'Nested' },
    { description: 'Not a supported filter' },
    { limit: '10000' }
  ])('rejects invalid search filter: %j', async query => {
    const response = await request(app)
      .get(ROUTE)
      .query(query)

    expect(response.status).toBe(400)
    expect(collection).not.toHaveBeenCalled()
  })

  test.each([
    'category=Database&category=Backend',
    'fields=title&fields=author',
    'author=First&author=Second'
  ])('rejects repeated query parameters: %s', async query => {
    const response = await request(app)
      .get(ROUTE + '?' + query)

    expect(response.status).toBe(400)
    expect(collection).not.toHaveBeenCalled()
  })

  test('does not interpret JSON-looking filter values as operators', async () => {
    const value = '{"$ne":null}'

    const response = await request(app)
      .get(ROUTE)
      .query({ category: value })

    expect(response.status).toBe(200)

    expect(find).toHaveBeenCalledExactlyOnceWith({
      category: value
    }, {
      sort: { _id: 1 },
      projection: FULL_PROJECTION
    })
  })

  test.each([
    undefined,
    '-description',
    'title,author'
  ])('does not expose sensitive fields with projection %s', async fields => {
    toArray.mockResolvedValueOnce([{
      ...ARTICLE,
      passwordHash: 'PRIVATE_HASH_MARKER',
      internalToken: 'PRIVATE_TOKEN_MARKER',
      privateNotes: 'PRIVATE_NOTES_MARKER'
    }])

    const response = await request(app)
      .get(ROUTE)
      .query(fields === undefined ? {} : { fields })

    expect(response.status).toBe(200)

    expect(response.text).not.toContain('PRIVATE_HASH_MARKER')
    expect(response.text).not.toContain('PRIVATE_TOKEN_MARKER')
    expect(response.text).not.toContain('PRIVATE_NOTES_MARKER')

    expect(response.body.documents[0])
      .not.toHaveProperty('passwordHash')
  })

  test('does not invent missing document fields', async () => {
    toArray.mockResolvedValueOnce([{
      _id: new ObjectId(ID),
      title: 'Minimal article'
    }])

    const response = await request(app)
      .get(ROUTE)
      .query({ fields: 'title,author' })

    expect(response.status).toBe(200)

    expect(response.body.documents).toEqual([{
      _id: ID,
      title: 'Minimal article'
    }])
  })

  test('returns 503 when no database is configured', async () => {
    delete app.locals.database

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(503)
    expect(response.body.error).toBe('Database unavailable')
  })

  test('handles synchronous MongoDB query errors safely', async () => {
    find.mockImplementationOnce(() => {
      throw new Error('PRIVATE_QUERY_ERROR')
    })

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(503)
    expect(response.text).not.toContain('PRIVATE_QUERY_ERROR')
  })

  test('handles cursor failures without exposing internal errors', async () => {
    toArray.mockRejectedValueOnce(
      new Error('PRIVATE_CURSOR_ERROR')
    )

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(503)
    expect(response.body.error).toBe('Database unavailable')
    expect(response.text).not.toContain('PRIVATE_CURSOR_ERROR')
  })
})
