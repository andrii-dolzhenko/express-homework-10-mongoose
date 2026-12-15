import { mockQuery } from './helpers/mongooseQuery.js'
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
const ID = '507f1f77bcf86cd799439011'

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
let exec

describe('HW07 MongoDB security hardening', () => {
  beforeEach(async () => {
    email = `hw07-${randomUUID()}@example.com`
    agent = request.agent(app)

    const registration = await agent.post('/auth/register')
      .send({ email, password: 'SafePass123!' })

    expect(registration.status).toBe(201)

    insertOne = vi.fn().mockResolvedValue({
      _id: new ObjectId(ID)
    })

    insertMany = vi.fn().mockImplementation(async documents => ({
      acknowledged: true,
      insertedCount: documents.length,
      insertedIds: Object.fromEntries(
        documents.map((_, index) => [index, new ObjectId()])
      )
    }))

    exec = vi.fn().mockResolvedValue([])

    const find = vi.fn().mockReturnValue(mockQuery({ exec }))

    app.locals.database = {
      databaseName: 'express_studio_hw07',
      Article: {
        find,
        insertOne,
        insertMany
      }
    }
  })

  afterEach(() => {
    delete app.locals.database
    accounts.delete(email)
  })

  test('omits nested objects from projected text fields', async () => {
    exec.mockResolvedValueOnce([{
      ...ARTICLE,
      _id: new ObjectId(ID),
      author: { secret: 'PRIVATE_NESTED_MARKER' }
    }])

    const response = await request(app).get(ROUTE + '/search')

    expect(response.status).toBe(200)
    expect(response.body.documents[0]).not.toHaveProperty('author')
    expect(response.text).not.toContain('PRIVATE_NESTED_MARKER')
  })

  test('omits invalid text field types', async () => {
    exec.mockResolvedValueOnce([{
      _id: new ObjectId(ID),
      title: 123,
      description: ['PRIVATE_ARRAY_MARKER'],
      category: null,
      author: true
    }])

    const response = await request(app).get(ROUTE + '/search')

    expect(response.status).toBe(200)
    expect(response.body.documents).toEqual([{ _id: ID }])
  })

  test('omits unexpected identifier types', async () => {
    exec.mockResolvedValueOnce([{
      ...ARTICLE,
      _id: { secret: 'PRIVATE_ID_MARKER' }
    }])

    const response = await request(app).get(ROUTE + '/search')

    expect(response.status).toBe(200)
    expect(response.body.documents[0]).not.toHaveProperty('_id')
    expect(response.text).not.toContain('PRIVATE_ID_MARKER')
  })

  test('preserves valid ObjectId and text fields', async () => {
    exec.mockResolvedValueOnce([{
      ...ARTICLE,
      _id: new ObjectId(ID)
    }])

    const response = await request(app).get(ROUTE + '/search')

    expect(response.status).toBe(200)
    expect(response.body.documents).toEqual([{
      ...ARTICLE,
      _id: ID
    }])
  })

  test('accepts 50 maximum-length Unicode articles', async () => {
    const article = {
      title: '漢'.repeat(120),
      description: '漢'.repeat(2000),
      category: '漢'.repeat(60),
      author: '漢'.repeat(100)
    }

    const documents = Array.from({ length: 50 }, () => article)

    expect(Buffer.byteLength(JSON.stringify(documents)))
      .toBeGreaterThan(100 * 1024)

    const response = await agent.post(ROUTE + '/many')
      .set(HEADER, 'true')
      .send(documents)

    expect(response.status).toBe(201)
    expect(response.body.insertedCount).toBe(50)
    expect(insertMany).toHaveBeenCalledTimes(1)
  })

  test('rejects MongoDB request bodies larger than 1 MB', async () => {
    const response = await agent.post(ROUTE)
      .set(HEADER, 'true')
      .send({
        ...ARTICLE,
        description: 'A'.repeat(1024 * 1024 + 1)
      })

    expect(response.status).toBe(413)
    expect(app.locals.database.Article.find).not.toHaveBeenCalled()
    expect(insertOne).not.toHaveBeenCalled()
    expect(insertMany).not.toHaveBeenCalled()
  })

  test('preserves the legacy 100 KB JSON limit', async () => {
    const response = await request(app).post('/users')
      .send({ name: 'A'.repeat(110 * 1024) })

    expect(response.status).toBe(413)
  })

  test.each([11000, 99999])(
    'warns about possible partial insertion for error %s',
    async code => {
      insertMany.mockRejectedValueOnce(
        Object.assign(new Error('PRIVATE_BATCH_MARKER'), {
          code
        })
      )

      const response = await agent.post(ROUTE + '/many')
        .set(HEADER, 'true')
        .send([ARTICLE, ARTICLE])

      expect(response.status).toBe(code === 11000 ? 409 : 503)
      expect(response.body.warning).toContain(
        'Some documents may have been inserted'
      )
      expect(response.text).not.toContain('PRIVATE_BATCH_MARKER')
      expect(insertMany).toHaveBeenCalledTimes(1)
    }
  )

  test('does not log MongoDB article payloads', async () => {
    const response = await agent.post(ROUTE)
      .set(HEADER, 'true')
      .send({
        ...ARTICLE,
        description: 'PRIVATE_ARTICLE_BODY_MARKER'
      })

    expect(response.status).toBe(201)

    const logs = [...console.log.mock.calls, ...console.error.mock.calls]
      .map(args => args.join(' '))
      .join(' ')

    expect(logs).toContain('POST /articles/database')
    expect(logs).not.toContain('PRIVATE_ARTICLE_BODY_MARKER')
  })
})
