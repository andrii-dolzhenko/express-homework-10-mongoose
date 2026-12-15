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
const ID = '507f1f77bcf86cd799439011'
const HEADER = 'X-Database-Request'

const ARTICLE = {
  title: 'MongoDB CRUD',
  description: 'Learning document operations.',
  category: 'Database',
  author: 'Express Studio'
}

const BULK_UPDATE = {
  filter: { category: 'Database' },
  update: { category: 'Backend' }
}

let agent
let email
let updateOne
let updateMany
let replaceOne

function write(method, path = ROUTE + '/' + ID) {
  return agent[method](path).set(HEADER, 'true')
}

describe('HW07 MongoDB update and replace operations', () => {
  beforeEach(async () => {
    email = `hw07-${randomUUID()}@example.com`
    agent = request.agent(app)

    const registration = await agent.post('/auth/register')
      .send({ email, password: 'SafePass123!' })

    expect(registration.status).toBe(201)

    updateOne = vi.fn().mockResolvedValue({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1
    })

    updateMany = vi.fn().mockResolvedValue({
      acknowledged: true,
      matchedCount: 2,
      modifiedCount: 2
    })

    replaceOne = vi.fn().mockResolvedValue({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1
    })

    app.locals.database = {
      databaseName: 'express_studio_hw07',
      Article: {
        updateOne,
        updateMany,
        replaceOne
      }
    }
  })

  afterEach(() => {
    delete app.locals.database
    accounts.delete(email)
  })

  test('updates one document using ObjectId and $set', async () => {
    const response = await write('patch')
      .send({ title: 'Updated title' })

    expect(response.status).toBe(200)
    expect(response.body).toEqual({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1
    })

    expect(updateOne).toHaveBeenCalledExactlyOnceWith(
      { _id: new ObjectId(ID) },
      { $set: { title: 'Updated title' } },
      { upsert: false, runValidators: true, w: 1 }
    )
  })

  test('trims partial update values', async () => {
    const response = await write('patch')
      .send({ title: '  Updated title  ', author: '  Studio  ' })

    expect(response.status).toBe(200)

    expect(updateOne).toHaveBeenCalledExactlyOnceWith(
      { _id: new ObjectId(ID) },
      { $set: { title: 'Updated title', author: 'Studio' } },
      { upsert: false, runValidators: true, w: 1 }
    )
  })

  test('accepts an uppercase hexadecimal ObjectId', async () => {
    const response = await write(
      'patch',
      ROUTE + '/' + ID.toUpperCase()
    ).send({ title: 'Updated title' })

    expect(response.status).toBe(200)
    expect(updateOne.mock.calls[0][0]._id.toHexString()).toBe(ID)
  })

  test('returns 200 when a matched document is unchanged', async () => {
    updateOne.mockResolvedValueOnce({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 0
    })

    const response = await write('patch').send({ title: ARTICLE.title })

    expect(response.status).toBe(200)
    expect(response.body.modifiedCount).toBe(0)
  })

  test('returns 404 when updateOne matches no document', async () => {
    updateOne.mockResolvedValueOnce({
      acknowledged: true,
      matchedCount: 0,
      modifiedCount: 0
    })

    const response = await write('patch').send({ title: 'Missing' })

    expect(response.status).toBe(404)
    expect(response.body.error).toBe('Article not found')
  })

  test('updates multiple documents using an exact-match filter', async () => {
    const response = await write('patch', ROUTE + '/many')
      .send(BULK_UPDATE)

    expect(response.status).toBe(200)
    expect(response.body.matchedCount).toBe(2)
    expect(response.body.modifiedCount).toBe(2)

    expect(updateMany).toHaveBeenCalledExactlyOnceWith(
      BULK_UPDATE.filter,
      { $set: BULK_UPDATE.update },
      { upsert: false, runValidators: true, w: 1 }
    )

    expect(updateOne).not.toHaveBeenCalled()
  })

  test('normalizes multiple exact-match filter fields', async () => {
    const response = await write('patch', ROUTE + '/many')
      .send({
        filter: {
          category: '  Database  ',
          author: '  Express Studio  '
        },
        update: { category: 'Backend' }
      })

    expect(response.status).toBe(200)

    expect(updateMany).toHaveBeenCalledExactlyOnceWith(
      { category: 'Database', author: 'Express Studio' },
      { $set: { category: 'Backend' } },
      { upsert: false, runValidators: true, w: 1 }
    )
  })

  test('returns zero counts when a bulk update matches nothing', async () => {
    updateMany.mockResolvedValueOnce({
      acknowledged: true,
      matchedCount: 0,
      modifiedCount: 0
    })

    const response = await write('patch', ROUTE + '/many')
      .send(BULK_UPDATE)

    expect(response.status).toBe(200)
    expect(response.body.matchedCount).toBe(0)
    expect(response.body.modifiedCount).toBe(0)
  })

  test('replaces a document without using $set or changing ObjectId', async () => {
    const response = await write('put').send(ARTICLE)

    expect(response.status).toBe(200)

    expect(replaceOne).toHaveBeenCalledExactlyOnceWith(
      { _id: new ObjectId(ID) },
      ARTICLE,
      { upsert: false, runValidators: true, w: 1 }
    )
  })

  test('returns 404 when replaceOne matches no document', async () => {
    replaceOne.mockResolvedValueOnce({
      acknowledged: true,
      matchedCount: 0,
      modifiedCount: 0
    })

    const response = await write('put').send(ARTICLE)

    expect(response.status).toBe(404)
  })

  test.each(['invalid', '123456789012', 'g'.repeat(24)])(
    'rejects an invalid ObjectId: %s',
    async id => {
      const response = await write('patch', ROUTE + '/' + id)
        .send({ title: 'Updated' })

      expect(response.status).toBe(400)
      expect(updateOne).not.toHaveBeenCalled()
      expect(updateMany).not.toHaveBeenCalled()
      expect(replaceOne).not.toHaveBeenCalled()
    }
  )

  test.each([
    ['empty object', {}],
    ['unknown field', { privateNotes: 'Hidden' }],
    ['immutable identifier', { _id: ID }],
    ['MongoDB operator', { $set: { title: 'Updated' } }],
    ['numeric value', { title: 123 }],
    ['blank value', { title: '   ' }],
    ['oversized value', { title: 'A'.repeat(121) }],
    ['array value', { category: [] }],
    ['nested value', { author: { $ne: null } }],
    ['array body', [{ title: 'Updated' }]]
  ])('rejects an invalid partial update: %s', async (_, body) => {
    const response = await write('patch').send(body)

    expect(response.status).toBe(400)
    expect(updateOne).not.toHaveBeenCalled()
    expect(updateMany).not.toHaveBeenCalled()
    expect(replaceOne).not.toHaveBeenCalled()
  })

  test.each([
    ['empty filter', { filter: {}, update: { title: 'New' } }],
    ['missing filter', { update: { title: 'New' } }],
    ['null filter', { filter: null, update: { title: 'New' } }],
    ['array filter', { filter: [], update: { title: 'New' } }],
    ['operator filter', { filter: { $or: [{}] }, update: { title: 'New' } }],
    ['nested operator', { filter: { category: { $ne: null } }, update: { title: 'New' } }],
    ['unknown filter field', { filter: { passwordHash: 'hidden' }, update: { title: 'New' } }],
    ['empty update', { filter: { category: 'Database' }, update: {} }],
    ['operator update', { filter: { category: 'Database' }, update: { $unset: { title: 1 } } }],
    ['unexpected property', { ...BULK_UPDATE, upsert: true }]
  ])('rejects an invalid bulk update: %s', async (_, body) => {
    const response = await write('patch', ROUTE + '/many')
      .send(body)

    expect(response.status).toBe(400)
    expect(updateOne).not.toHaveBeenCalled()
    expect(updateMany).not.toHaveBeenCalled()
    expect(replaceOne).not.toHaveBeenCalled()
  })

  test('rejects incomplete replacement documents', async () => {
    const response = await write('put')
      .send({ title: 'Incomplete replacement' })

    expect(response.status).toBe(400)
    expect(replaceOne).not.toHaveBeenCalled()
  })

  test('rejects replacement documents with a supplied ObjectId', async () => {
    const response = await write('put')
      .send({ ...ARTICLE, _id: ID })

    expect(response.status).toBe(400)
    expect(replaceOne).not.toHaveBeenCalled()
  })

  test.each([
    ['patch', ROUTE + '/' + ID, { title: 'Updated' }],
    ['patch', ROUTE + '/many', BULK_UPDATE],
    ['put', ROUTE + '/' + ID, ARTICLE]
  ])('rejects unauthenticated %s %s', async (method, path, body) => {
    const response = await request(app)[method](path)
      .set(HEADER, 'true')
      .set('Authorization', 'Basic admin')
      .set('x-role', 'admin')
      .send(body)

    expect(response.status).toBe(401)
    expect(updateOne).not.toHaveBeenCalled()
    expect(updateMany).not.toHaveBeenCalled()
    expect(replaceOne).not.toHaveBeenCalled()
  })

  test('requires the database request header', async () => {
    const response = await agent.patch(ROUTE + '/' + ID)
      .send({ title: 'Updated' })

    expect(response.status).toBe(403)
    expect(updateOne).not.toHaveBeenCalled()
    expect(updateMany).not.toHaveBeenCalled()
    expect(replaceOne).not.toHaveBeenCalled()
  })

  test('rejects cross-site replacement requests', async () => {
    const response = await write('put')
      .set('Sec-Fetch-Site', 'cross-site')
      .send(ARTICLE)

    expect(response.status).toBe(403)
    expect(updateOne).not.toHaveBeenCalled()
    expect(updateMany).not.toHaveBeenCalled()
    expect(replaceOne).not.toHaveBeenCalled()
  })

  test('rejects non-JSON bulk updates', async () => {
    const response = await write('patch', ROUTE + '/many')
      .type('form')
      .send(BULK_UPDATE)

    expect(response.status).toBe(415)
    expect(updateOne).not.toHaveBeenCalled()
    expect(updateMany).not.toHaveBeenCalled()
    expect(replaceOne).not.toHaveBeenCalled()
  })

  test.each([
    ['patch', ROUTE + '/' + ID, { title: 'Updated' }],
    ['patch', ROUTE + '/many', BULK_UPDATE],
    ['put', ROUTE + '/' + ID, ARTICLE]
  ])('returns 503 without a database for %s %s', async (method, path, body) => {
    delete app.locals.database

    const response = await write(method, path).send(body)

    expect(response.status).toBe(503)
    expect(response.body.error).toBe('Database unavailable')
  })

  test('returns 503 for an unacknowledged update', async () => {
    updateOne.mockResolvedValueOnce({ acknowledged: false })

    const response = await write('patch')
      .send({ title: 'Updated' })

    expect(response.status).toBe(503)
  })

  test('does not expose internal bulk update errors', async () => {
    updateMany.mockRejectedValueOnce(
      new Error('PRIVATE_UPDATE_ERROR')
    )

    const response = await write('patch', ROUTE + '/many')
      .send(BULK_UPDATE)

    expect(response.status).toBe(503)
    expect(response.text).not.toContain('PRIVATE_UPDATE_ERROR')
    expect(response.body.warning).toBe('Write outcome may be uncertain. Check the database before retrying.')
    expect(updateMany).toHaveBeenCalledTimes(1)
  })

  test('warns about partial changes after a bulk update conflict', async () => {
    updateMany.mockRejectedValueOnce(
      Object.assign(new Error('PRIVATE_BULK_CONFLICT'), {
        code: 11000
      })
    )

    const response = await write('patch', ROUTE + '/many')
      .send(BULK_UPDATE)

    expect(response.status).toBe(409)

    expect(response.body).toEqual({
      error: 'Duplicate document conflict',
      warning: 'Some documents may have been updated. Check the database before retrying.'
    })

    expect(response.text)
      .not.toContain('PRIVATE_BULK_CONFLICT')

    expect(updateMany).toHaveBeenCalledTimes(1)
  })

  test('does not report partial changes for a single update conflict', async () => {
    updateOne.mockRejectedValueOnce(
      Object.assign(new Error('PRIVATE_SINGLE_CONFLICT'), {
        code: 11000
      })
    )

    const response = await write('patch')
      .send({ title: 'Conflicting title' })

    expect(response.status).toBe(409)

    expect(response.body).toEqual({
      error: 'Duplicate document conflict'
    })

    expect(response.text)
      .not.toContain('PRIVATE_SINGLE_CONFLICT')

    expect(updateOne).toHaveBeenCalledTimes(1)
  })

  test('returns 409 for replacement conflicts', async () => {
    replaceOne.mockRejectedValueOnce(
      Object.assign(new Error('PRIVATE_DUPLICATE_ERROR'), {
        code: 11000
      })
    )

    const response = await write('put').send(ARTICLE)

    expect(response.status).toBe(409)
    expect(response.text).not.toContain('PRIVATE_DUPLICATE_ERROR')
  })

  test('rejects updates after Passport logout', async () => {
    await agent.post('/auth/logout')

    const response = await write('patch')
      .send({ title: 'Updated' })

    expect(response.status).toBe(401)
    expect(updateOne).not.toHaveBeenCalled()
    expect(updateMany).not.toHaveBeenCalled()
    expect(replaceOne).not.toHaveBeenCalled()
  })
})
