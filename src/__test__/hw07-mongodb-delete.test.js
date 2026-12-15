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

const BULK_DELETE = {
  filter: {
    category: 'Temporary',
    author: 'HW07 Test'
  }
}

let agent
let email
let deleteOne
let deleteMany

function remove(path = ROUTE + '/' + ID) {
  return agent.delete(path)
    .set(HEADER, 'true')
    .set('Content-Type', 'application/json')
}

describe('HW07 MongoDB delete operations', () => {
  beforeEach(async () => {
    email = `hw07-${randomUUID()}@example.com`
    agent = request.agent(app)

    const registration = await agent.post('/auth/register')
      .send({ email, password: 'SafePass123!' })

    expect(registration.status).toBe(201)

    deleteOne = vi.fn().mockResolvedValue({
      acknowledged: true,
      deletedCount: 1
    })

    deleteMany = vi.fn().mockResolvedValue({
      acknowledged: true,
      deletedCount: 2
    })

    app.locals.database = {
      databaseName: 'express_studio_hw07',
      Article: {
        deleteOne,
        deleteMany
      }
    }
  })

  afterEach(() => {
    delete app.locals.database
    accounts.delete(email)
  })

  test('deletes a single document without a request body', async () => {
    const response = await remove()

    expect(response.status).toBe(200)
    expect(response.body).toEqual({
      acknowledged: true,
      deletedCount: 1
    })

    expect(deleteOne).toHaveBeenCalledExactlyOnceWith({
      _id: new ObjectId(ID)
    }, { w: 1 })

    expect(deleteMany).not.toHaveBeenCalled()
  })

  test('accepts uppercase hexadecimal ObjectId', async () => {
    const response = await remove(
      ROUTE + '/' + ID.toUpperCase()
    )

    expect(response.status).toBe(200)
    expect(deleteOne.mock.calls[0][0]._id.toHexString()).toBe(ID)
  })

  test('accepts an empty JSON object for single deletion', async () => {
    const response = await remove().send({})

    expect(response.status).toBe(200)
    expect(deleteOne).toHaveBeenCalledTimes(1)
  })

  test('returns 404 when deleteOne matches nothing', async () => {
    deleteOne.mockResolvedValueOnce({
      acknowledged: true,
      deletedCount: 0
    })

    const response = await remove()

    expect(response.status).toBe(404)
    expect(response.body.error).toBe('Article not found')
  })

  test('deletes multiple documents using an exact-match filter', async () => {
    const response = await remove(ROUTE + '/many')
      .send(BULK_DELETE)

    expect(response.status).toBe(200)
    expect(response.body).toEqual({
      acknowledged: true,
      deletedCount: 2
    })

    expect(deleteMany).toHaveBeenCalledExactlyOnceWith(
      BULK_DELETE.filter, { w: 1 }
    )

    expect(deleteOne).not.toHaveBeenCalled()
  })

  test('normalizes bulk deletion filter values', async () => {
    const response = await remove(ROUTE + '/many')
      .send({
        filter: {
          category: '  Temporary  ',
          author: '  HW07 Test  '
        }
      })

    expect(response.status).toBe(200)

    expect(deleteMany).toHaveBeenCalledExactlyOnceWith({
      category: 'Temporary',
      author: 'HW07 Test'
    }, { w: 1 })
  })

  test('returns 200 when bulk deletion matches nothing', async () => {
    deleteMany.mockResolvedValueOnce({
      acknowledged: true,
      deletedCount: 0
    })

    const response = await remove(ROUTE + '/many')
      .send(BULK_DELETE)

    expect(response.status).toBe(200)
    expect(response.body.deletedCount).toBe(0)
  })

  test.each(['invalid', '123456789012', 'g'.repeat(24)])(
    'rejects invalid ObjectId: %s',
    async id => {
      const response = await remove(ROUTE + '/' + id)

      expect(response.status).toBe(400)
      expect(deleteOne).not.toHaveBeenCalled()
      expect(deleteMany).not.toHaveBeenCalled()
    }
  )

  test.each([
    ['filter', { filter: { category: 'Database' } }],
    ['client identifier', { _id: ID }],
    ['unexpected array', []],
    ['unexpected field', { title: 'Article' }]
  ])('rejects single deletion payload: %s', async (_, body) => {
    const response = await remove().send(body)

    expect(response.status).toBe(400)
    expect(deleteOne).not.toHaveBeenCalled()
    expect(deleteMany).not.toHaveBeenCalled()
  })

  test.each([
    ['missing filter', {}],
    ['empty filter', { filter: {} }],
    ['null filter', { filter: null }],
    ['array filter', { filter: [] }],
    ['blank filter', { filter: { category: '   ' } }],
    ['numeric filter', { filter: { category: 123 } }],
    ['unknown field', { filter: { passwordHash: 'hidden' } }],
    ['MongoDB operator', { filter: { $or: [{}] } }],
    ['nested operator', { filter: { category: { $ne: null } } }],
    ['oversized value', { filter: { category: 'A'.repeat(61) } }],
    ['extra property', { ...BULK_DELETE, force: true }]
  ])('rejects invalid bulk deletion: %s', async (_, body) => {
    const response = await remove(ROUTE + '/many')
      .send(body)

    expect(response.status).toBe(400)
    expect(deleteOne).not.toHaveBeenCalled()
    expect(deleteMany).not.toHaveBeenCalled()
  })

  test('rejects bulk deletion without a request body', async () => {
    const response = await remove(ROUTE + '/many')

    expect(response.status).toBe(400)
    expect(deleteOne).not.toHaveBeenCalled()
    expect(deleteMany).not.toHaveBeenCalled()
  })

  test.each([
    ROUTE + '/' + ID,
    ROUTE + '/many'
  ])('rejects unauthenticated deletion: %s', async path => {
    const response = await request(app)
      .delete(path)
      .set(HEADER, 'true')
      .set('Content-Type', 'application/json')
      .set('Authorization', 'Basic admin')
      .set('x-role', 'admin')

    expect(response.status).toBe(401)
    expect(deleteOne).not.toHaveBeenCalled()
    expect(deleteMany).not.toHaveBeenCalled()
  })

  test('requires the database request header', async () => {
    const response = await agent
      .delete(ROUTE + '/' + ID)
      .set('Content-Type', 'application/json')

    expect(response.status).toBe(403)
    expect(deleteOne).not.toHaveBeenCalled()
    expect(deleteMany).not.toHaveBeenCalled()
  })

  test('rejects cross-site deletion requests', async () => {
    const response = await remove()
      .set('Sec-Fetch-Site', 'cross-site')

    expect(response.status).toBe(403)
    expect(deleteOne).not.toHaveBeenCalled()
    expect(deleteMany).not.toHaveBeenCalled()
  })

  test('rejects requests without JSON Content-Type', async () => {
    const response = await agent
      .delete(ROUTE + '/' + ID)
      .set(HEADER, 'true')

    expect(response.status).toBe(415)
    expect(deleteOne).not.toHaveBeenCalled()
    expect(deleteMany).not.toHaveBeenCalled()
  })

  test('rejects non-JSON bulk deletion requests', async () => {
    const response = await agent
      .delete(ROUTE + '/many')
      .set(HEADER, 'true')
      .type('form')
      .send(BULK_DELETE)

    expect(response.status).toBe(415)
    expect(deleteOne).not.toHaveBeenCalled()
    expect(deleteMany).not.toHaveBeenCalled()
  })

  test('returns 503 for single deletion without a database', async () => {
    delete app.locals.database

    const response = await remove()

    expect(response.status).toBe(503)
    expect(response.body.error).toBe('Database unavailable')
  })

  test('returns 503 for bulk deletion without a database', async () => {
    delete app.locals.database

    const response = await remove(ROUTE + '/many')
      .send(BULK_DELETE)

    expect(response.status).toBe(503)
  })

  test('returns 503 for an unacknowledged single deletion', async () => {
    deleteOne.mockResolvedValueOnce({
      acknowledged: false
    })

    const response = await remove()

    expect(response.status).toBe(503)
  })

  test('returns 503 for an unacknowledged bulk deletion', async () => {
    deleteMany.mockResolvedValueOnce({
      acknowledged: false
    })

    const response = await remove(ROUTE + '/many')
      .send(BULK_DELETE)

    expect(response.status).toBe(503)
  })

  test('does not expose internal deletion errors', async () => {
    deleteOne.mockRejectedValueOnce(
      new Error('PRIVATE_DELETE_ERROR')
    )

    const response = await remove()

    expect(response.status).toBe(503)
    expect(response.text).not.toContain('PRIVATE_DELETE_ERROR')
    expect(response.body.warning).toBe('Write outcome may be uncertain. Check the database before retrying.')
  })

  test('does not retry failed bulk deletion', async () => {
    deleteMany.mockRejectedValueOnce(
      new Error('PRIVATE_BULK_DELETE_ERROR')
    )

    const response = await remove(ROUTE + '/many')
      .send(BULK_DELETE)

    expect(response.status).toBe(503)
    expect(response.text).not.toContain('PRIVATE_BULK_DELETE_ERROR')
    expect(response.body.warning).toBe('Write outcome may be uncertain. Check the database before retrying.')
    expect(deleteMany).toHaveBeenCalledTimes(1)
  })

  test('rejects deletion after Passport logout', async () => {
    const logout = await agent.post('/auth/logout')

    expect(logout.status).toBe(204)

    const response = await remove()

    expect(response.status).toBe(401)
    expect(deleteOne).not.toHaveBeenCalled()
    expect(deleteMany).not.toHaveBeenCalled()
  })
})
