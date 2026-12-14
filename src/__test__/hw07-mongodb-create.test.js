import { randomUUID } from 'node:crypto'
import {
  describe, expect, test,
  beforeEach, afterEach, vi
} from 'vitest'
import request from 'supertest'
import { Types } from 'mongoose'
import { app } from '../app.mjs'
import { accounts } from '../data/accounts.mjs'

const { ObjectId } = Types

const ROUTE = '/articles/database'
const HEADER = 'X-Database-Request'

const ARTICLE = {
  title: 'MongoDB CRUD',
  description: 'Learning document operations.',
  category: 'Database',
  author: 'Express Studio'
}

let agent
let email
let insertOne
let insertMany

function post(path = ROUTE) {
  return agent.post(path).set(HEADER, 'true')
}

describe('HW07 MongoDB create operations', () => {
  beforeEach(async () => {
    email = `hw07-${randomUUID()}@example.com`
    agent = request.agent(app)

    const registration = await agent.post('/auth/register')
      .send({ email, password: 'SafePass123!' })

    expect(registration.status).toBe(201)

    insertOne = vi.fn().mockResolvedValue({
      _id: new ObjectId()
    })

    insertMany = vi.fn().mockImplementation(async documents => ({
      acknowledged: true,
      insertedCount: documents.length,
      insertedIds: Object.fromEntries(
        documents.map((_, index) => [index, new ObjectId()])
      )
    }))

    app.locals.database = {
      databaseName: 'express_studio_hw07',
      Article: {
        insertOne,
        insertMany
      }
    }
  })

  afterEach(() => {
    delete app.locals.database
    accounts.delete(email)
  })

  test('creates a document using insertOne', async () => {
    const response = await post().send(ARTICLE)

    expect(response.status).toBe(201)
    expect(response.body.acknowledged).toBe(true)
    expect(response.body.insertedId).toMatch(/^[a-f0-9]{24}$/)
    expect(insertOne).toHaveBeenCalledExactlyOnceWith(ARTICLE, { w: 1 })
  })

  test('trims article text fields before insertion', async () => {
    const response = await post().send({
      ...ARTICLE,
      title: '  MongoDB CRUD  '
    })

    expect(response.status).toBe(201)
    expect(insertOne).toHaveBeenCalledExactlyOnceWith(ARTICLE, { w: 1 })
  })

  test('creates multiple documents using insertMany', async () => {
    const documents = [
      ARTICLE,
      { ...ARTICLE, title: 'Express CRUD' }
    ]

    const response = await post(ROUTE + '/many').send(documents)

    expect(response.status).toBe(201)
    expect(response.body.insertedCount).toBe(2)
    expect(response.body.insertedIds).toHaveLength(2)

    expect(insertMany).toHaveBeenCalledExactlyOnceWith(
      documents,
      { ordered: true, rawResult: true, w: 1 }
    )
  })

  test('accepts a batch of exactly 50 documents', async () => {
    const documents = Array.from({ length: 50 }, () => ARTICLE)

    const response = await post(ROUTE + '/many').send(documents)

    expect(response.status).toBe(201)
    expect(response.body.insertedCount).toBe(50)
  })

  test('rejects unauthenticated single insertion', async () => {
    const response = await request(app)
      .post(ROUTE)
      .set(HEADER, 'true')
      .send(ARTICLE)

    expect(response.status).toBe(401)
    expect(insertOne).not.toHaveBeenCalled()
    expect(insertMany).not.toHaveBeenCalled()
  })

  test('rejects unauthenticated batch insertion', async () => {
    const response = await request(app)
      .post(ROUTE + '/many')
      .set(HEADER, 'true')
      .send([ARTICLE])

    expect(response.status).toBe(401)
    expect(insertMany).not.toHaveBeenCalled()
  })

  test('demo authorization headers cannot bypass Passport', async () => {
    const response = await request(app)
      .post(ROUTE)
      .set(HEADER, 'true')
      .set('Authorization', 'Basic admin')
      .set('x-role', 'admin')
      .send(ARTICLE)

    expect(response.status).toBe(401)
    expect(insertOne).not.toHaveBeenCalled()
    expect(insertMany).not.toHaveBeenCalled()
  })

  test('rejects requests without the database request header', async () => {
    const response = await agent.post(ROUTE).send(ARTICLE)

    expect(response.status).toBe(403)
    expect(insertOne).not.toHaveBeenCalled()
  })

  test('rejects cross-site write requests', async () => {
    const response = await post()
      .set('Sec-Fetch-Site', 'cross-site')
      .send(ARTICLE)

    expect(response.status).toBe(403)
    expect(insertOne).not.toHaveBeenCalled()
  })

  test('rejects form submissions', async () => {
    const response = await post().type('form').send(ARTICLE)

    expect(response.status).toBe(415)
    expect(insertOne).not.toHaveBeenCalled()
  })

  test.each([
    ['missing fields', { title: 'Incomplete' }],
    ['empty title', { ...ARTICLE, title: '   ' }],
    ['numeric title', { ...ARTICLE, title: 123 }],
    ['null description', { ...ARTICLE, description: null }],
    ['object category', { ...ARTICLE, category: {} }],
    ['array author', { ...ARTICLE, author: [] }],
    ['oversized title', { ...ARTICLE, title: 'A'.repeat(121) }],
    ['unknown field', { ...ARTICLE, passwordHash: 'hidden' }],
    ['client ObjectId', { ...ARTICLE, _id: 'custom-id' }],
    ['MongoDB operator', { ...ARTICLE, '$set': ARTICLE }],
    ['array instead of object', [ARTICLE]]
  ])('rejects invalid article: %s', async (_, body) => {
    const response = await post().send(body)

    expect(response.status).toBe(400)
    expect(insertOne).not.toHaveBeenCalled()
    expect(insertMany).not.toHaveBeenCalled()
  })

  test.each([
    ['empty batch', []],
    ['oversized batch', Array.from({ length: 51 }, () => ARTICLE)],
    ['non-array batch', ARTICLE],
    ['invalid batch member', [ARTICLE, { title: 'Invalid' }]]
  ])('rejects invalid batch: %s', async (_, body) => {
    const response = await post(ROUTE + '/many').send(body)

    expect(response.status).toBe(400)
    expect(insertOne).not.toHaveBeenCalled()
    expect(insertMany).not.toHaveBeenCalled()
  })

  test('returns 503 when the database is unavailable', async () => {
    delete app.locals.database

    const response = await post().send(ARTICLE)

    expect(response.status).toBe(503)
    expect(response.body.error).toBe('Database unavailable')
  })

  test('returns 503 for an unacknowledged insert', async () => {
    insertOne.mockResolvedValueOnce({
      acknowledged: false
    })

    const response = await post().send(ARTICLE)

    expect(response.status).toBe(503)
  })

  test('does not expose internal database errors', async () => {
    insertOne.mockRejectedValueOnce(
      new Error('PRIVATE_DATABASE_ERROR')
    )

    const response = await post().send(ARTICLE)

    expect(response.status).toBe(503)
    expect(response.text).not.toContain('PRIVATE_DATABASE_ERROR')
    expect(response.body.warning).toBe('Write outcome may be uncertain. Check the database before retrying.')
  })

  test('returns 409 for duplicate document conflicts', async () => {
    insertOne.mockRejectedValueOnce(
      Object.assign(new Error('PRIVATE_DUPLICATE_ERROR'), {
        code: 11000
      })
    )

    const response = await post().send(ARTICLE)

    expect(response.status).toBe(409)
    expect(response.text).not.toContain('PRIVATE_DUPLICATE_ERROR')
  })

  test('does not retry a partially failed batch', async () => {
    insertMany.mockRejectedValueOnce(
      Object.assign(new Error('PRIVATE_BATCH_ERROR'), {
        code: 11000,
        result: { insertedCount: 1 }
      })
    )

    const response = await post(ROUTE + '/many')
      .send([ARTICLE, ARTICLE])

    expect(response.status).toBe(409)
    expect(response.text).not.toContain('PRIVATE_BATCH_ERROR')
    expect(insertMany).toHaveBeenCalledTimes(1)
  })

  test('rejects writes after Passport logout', async () => {
    const logout = await agent.post('/auth/logout')

    expect(logout.status).toBe(204)

    const response = await post().send(ARTICLE)

    expect(response.status).toBe(401)
    expect(insertOne).not.toHaveBeenCalled()
  })

  test('unknown database routes do not reach legacy middleware', async () => {
    const response = await agent
      .post(ROUTE + '/unknown')
      .send(ARTICLE)

    expect(response.status).toBe(404)
    expect(response.body.error).toBe('Database route not found')
    expect(insertOne).not.toHaveBeenCalled()
    expect(insertMany).not.toHaveBeenCalled()
  })
})
