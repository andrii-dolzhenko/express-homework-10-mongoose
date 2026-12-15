import { mockQuery } from './helpers/mongooseQuery.js'
import { describe, expect, test, afterEach, vi } from 'vitest'
import request from 'supertest'
import { Types } from 'mongoose'
import { app } from '../app.mjs'

const { ObjectId } = Types

const ROUTE = '/articles/database'

function mockDatabase(records = [], databaseName = 'express_studio_hw07') {
  const exec = vi.fn().mockResolvedValue(records)
  const query = mockQuery({ exec })
  const find = vi.fn().mockReturnValue(query)

  app.locals.database = {
    databaseName,
    Article: { find }
  }

  return { find, exec, query }
}

describe('HW06 MongoDB edge cases', () => {
  afterEach(() => {
    delete app.locals.database
  })

  test('displays the actual configured database name', async () => {
    mockDatabase([], 'alternative_database')

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('<dd>alternative_database</dd>')
    expect(response.text).not.toContain('<dd>express_studio_hw07</dd>')
  })

  test('renders fallback values for missing text fields', async () => {
    mockDatabase([{ _id: 'missing-fields' }])

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('Untitled article')
    expect(response.text).toContain('>ARTICLE</span>')
    expect(response.text).not.toContain('By undefined')
  })

  test('handles null document fields', async () => {
    mockDatabase([{
      _id: 'null-fields',
      title: null,
      description: null,
      category: null,
      author: null
    }])

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('Untitled article')
    expect(response.text).toContain('>ARTICLE</span>')
    expect(response.text).not.toContain('By null')
  })

  test('handles unexpected document field types', async () => {
    mockDatabase([{
      _id: 'unexpected-types',
      title: { value: 'object-title' },
      description: ['array-description'],
      category: 12345,
      author: { name: 'object-author' }
    }])

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('Untitled article')
    expect(response.text).toContain('>ARTICLE</span>')
    expect(response.text).not.toContain('[object Object]')
    expect(response.text).not.toContain('array-description')
    expect(response.text).not.toContain('object-author')
  })

  test('treats whitespace-only text fields as empty', async () => {
    mockDatabase([{
      _id: 'whitespace-fields',
      title: '   ',
      description: '   ',
      category: '   ',
      author: '   '
    }])

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('Untitled article')
    expect(response.text).toContain('>ARTICLE</span>')
    expect(response.text).not.toContain('class="database-author"')
  })

  test('renders a real BSON ObjectId', async () => {
    const id = new ObjectId('507f1f77bcf86cd799439011')

    mockDatabase([{
      _id: id,
      title: 'BSON document'
    }])

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain(id.toHexString())
  })

  test('escapes unsafe HTML in document identifiers', async () => {
    const unsafe = '<script>alert(1)</script>'

    mockDatabase([{
      _id: unsafe,
      title: 'Unsafe identifier test'
    }])

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).not.toContain(unsafe)
    expect(response.text).toContain(
      '&lt;script&gt;alert(1)&lt;/script&gt;'
    )
  })

  test('does not expose unrelated sensitive document fields', async () => {
    mockDatabase([{
      _id: 'private-fields',
      title: 'Public article',
      passwordHash: 'PRIVATE_HASH_MARKER',
      internalToken: 'PRIVATE_TOKEN_MARKER',
      privateNotes: 'PRIVATE_NOTES_MARKER'
    }])

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('Public article')
    expect(response.text).not.toContain('PRIVATE_HASH_MARKER')
    expect(response.text).not.toContain('PRIVATE_TOKEN_MARKER')
    expect(response.text).not.toContain('PRIVATE_NOTES_MARKER')
  })

  test('requests only fields required by the database page', async () => {
    const { find, query } = mockDatabase()

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)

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
  })

  test('returns 503 when query construction throws an error', async () => {
    const { query } = mockDatabase()

    query.sort.mockImplementationOnce(() => {
      throw new Error('PRIVATE_COLLECTION_ERROR')
    })

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(503)
    expect(response.text).toBe('Database unavailable')
    expect(response.text).not.toContain('PRIVATE_COLLECTION_ERROR')
  })

  test('returns 503 when find throws synchronously', async () => {
    const { find } = mockDatabase()

    find.mockImplementationOnce(() => {
      throw new Error('PRIVATE_QUERY_ERROR')
    })

    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(503)
    expect(response.text).toBe('Database unavailable')
    expect(response.text).not.toContain('PRIVATE_QUERY_ERROR')
  })

  test('does not use client query parameters as MongoDB filters', async () => {
    const { find } = mockDatabase()

    const response = await request(app)
      .get(ROUTE)
      .query({
        '$where': 'untrusted-input',
        title: 'client-controlled-filter'
      })

    expect(response.status).toBe(200)
    expect(find).toHaveBeenCalledTimes(1)
    expect(find.mock.calls[0][0]).toEqual({})
  })
})
