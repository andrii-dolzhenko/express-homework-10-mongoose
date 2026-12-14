import { describe, expect, test, vi } from 'vitest'
import request from 'supertest'
import { app } from '../app.mjs'
import { users } from '../data/users.mjs'
import { articles } from '../data/articles.mjs'

describe('HW06 REST API data integrity', () => {
  const scenarios = [
    {
      route: '/users',
      field: 'name',
      store: users,
      first: 'First concurrent user',
      second: 'Second concurrent user'
    },
    {
      route: '/articles',
      field: 'title',
      store: articles,
      first: 'First concurrent article',
      second: 'Second concurrent article'
    }
  ]

  test.each(scenarios)(
    '$route preserves both records created in the same millisecond',
    async ({ route, field, store, first, second }) => {
      const initialSize = store.size
      const originalRecords = new Map(store)
      const clock = vi.spyOn(Date, 'now')
        .mockReturnValue(1796100000000)

      try {
        const [firstResponse, secondResponse] = await Promise.all([
          request(app).post(route).send({ [field]: first }),
          request(app).post(route).send({ [field]: second })
        ])

        expect(firstResponse.status).toBe(201)
        expect(secondResponse.status).toBe(201)

        expect(firstResponse.body.id)
          .not.toBe(secondResponse.body.id)

        expect(store.size).toBe(initialSize + 2)

        const firstRecord = await request(app)
          .get(`${route}/${firstResponse.body.id}`)

        const secondRecord = await request(app)
          .get(`${route}/${secondResponse.body.id}`)

        expect(firstRecord.status).toBe(200)
        expect(secondRecord.status).toBe(200)

        expect(firstRecord.body).toEqual({
          id: firstResponse.body.id,
          [field]: first
        })

        expect(secondRecord.body).toEqual({
          id: secondResponse.body.id,
          [field]: second
        })
      } finally {
        clock.mockRestore()
        store.clear()

        for (const [id, record] of originalRecords) {
          store.set(id, record)
        }
      }
    }
  )
})
