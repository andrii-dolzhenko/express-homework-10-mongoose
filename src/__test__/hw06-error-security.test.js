import { describe, expect, test } from 'vitest'
import request from 'supertest'
import { app } from '../app.mjs'
import { users } from '../data/users.mjs'
import { articles } from '../data/articles.mjs'

describe('HW06 HTTP error handling', () => {
  test('returns 400 for malformed JSON', async () => {
    const response = await request(app)
      .post('/users')
      .set('Content-Type', 'application/json')
      .send('{"name":')

    expect(response.status).toBe(400)
    expect(response.text).toBe('Bad Request')
  })

  test('returns 413 for an oversized request body', async () => {
    const response = await request(app)
      .post('/users')
      .send({ name: 'A'.repeat(110 * 1024) })

    expect(response.status).toBe(413)
    expect(response.text).not.toContain('Internal Server Error')
  })

  test('returns 415 for an unsupported JSON charset', async () => {
    const response = await request(app)
      .post('/users')
      .set('Content-Type', 'application/json; charset=iso-8859-1')
      .send('{"name":"Charset test"}')

    expect(response.status).toBe(415)
  })

  test('returns 400 for malformed URL encoding', async () => {
    const response = await request(app)
      .get('/users/%E0%A4%A')

    expect(response.status).toBe(400)
  })
})

describe('HW06 REST API validation boundaries', () => {
  test('accepts a user name containing exactly 100 characters', async () => {
    const name = 'A'.repeat(100)
    const response = await request(app).post('/users').send({ name })

    try {
      expect(response.status).toBe(201)
      expect(response.body.name).toBe(name)
    } finally {
      if (response.body.id) users.delete(response.body.id)
    }
  })

  test('accepts an article title containing exactly 200 characters', async () => {
    const title = 'A'.repeat(200)
    const response = await request(app).post('/articles').send({ title })

    try {
      expect(response.status).toBe(201)
      expect(response.body.title).toBe(title)
    } finally {
      if (response.body.id) articles.delete(response.body.id)
    }
  })

  test('rejects a whitespace-only user name', async () => {
    const initialSize = users.size
    const response = await request(app)
      .post('/users')
      .send({ name: '   ' })

    expect(response.status).toBe(400)
    expect(users.size).toBe(initialSize)
  })

  test('rejects a whitespace-only article title', async () => {
    const initialSize = articles.size
    const response = await request(app)
      .post('/articles')
      .send({ title: '   ' })

    expect(response.status).toBe(400)
    expect(articles.size).toBe(initialSize)
  })

  test('rejects invalid user name types', async () => {
    const initialSize = users.size

    for (const name of [null, 123, [], {}, true]) {
      const response = await request(app)
        .post('/users')
        .send({ name })

      expect(response.status).toBe(400)
    }

    expect(users.size).toBe(initialSize)
  })

  test('rejects invalid article title types', async () => {
    const initialSize = articles.size

    for (const title of [null, 123, [], {}, true]) {
      const response = await request(app)
        .post('/articles')
        .send({ title })

      expect(response.status).toBe(400)
    }

    expect(articles.size).toBe(initialSize)
  })

  test('preserves an existing user after an invalid update', async () => {
    const created = await request(app)
      .post('/users')
      .send({ name: 'Original user name' })

    const id = created.body.id

    try {
      expect(created.status).toBe(201)

      const update = await request(app)
        .put('/users/' + id)
        .send({ name: 'A'.repeat(101) })

      expect(update.status).toBe(400)

      const stored = await request(app).get('/users/' + id)

      expect(stored.status).toBe(200)
      expect(stored.body).toEqual({
        id,
        name: 'Original user name'
      })
    } finally {
      users.delete(id)
    }
  })

  test('preserves an existing article after an invalid update', async () => {
    const created = await request(app)
      .post('/articles')
      .send({ title: 'Original article title' })

    const id = created.body.id

    try {
      expect(created.status).toBe(201)

      const update = await request(app)
        .put('/articles/' + id)
        .send({ title: 'A'.repeat(201) })

      expect(update.status).toBe(400)

      const stored = await request(app).get('/articles/' + id)

      expect(stored.status).toBe(200)
      expect(stored.body).toEqual({
        id,
        title: 'Original article title'
      })
    } finally {
      articles.delete(id)
    }
  })
})

function capturedLogs() {
  return [...console.log.mock.calls, ...console.error.mock.calls]
    .map(args => args.join(' '))
    .join('\\n')
}

describe('HW06 sensitive data logging', () => {
  test('does not expose passwords or tokens from query parameters', async () => {
    const response = await request(app)
      .get('/users')
      .query({
        password: 'QUERY_PASSWORD_MARKER',
        token: 'QUERY_TOKEN_MARKER'
      })

    expect(response.status).toBe(200)

    const logs = capturedLogs()

    expect(logs).toContain('GET /users')
    expect(logs).not.toContain('QUERY_PASSWORD_MARKER')
    expect(logs).not.toContain('QUERY_TOKEN_MARKER')
  })

  test('redacts passwords in request bodies', async () => {
    const response = await request(app)
      .post('/auth/login')
      .send({
        email: 'nonexistent@example.com',
        password: 'BODY_PASSWORD_MARKER'
      })

    expect(response.status).toBe(401)

    const logs = capturedLogs()

    expect(logs).toContain('[REDACTED]')
    expect(logs).not.toContain('BODY_PASSWORD_MARKER')
  })

  test('redacts nested sensitive request body fields', async () => {
    const response = await request(app)
      .post('/auth/login')
      .send({
        email: 'nonexistent@example.com',
        password: 'NESTED_PASSWORD_MARKER',
        metadata: {
          apiKey: 'NESTED_API_KEY_MARKER',
          token: 'NESTED_TOKEN_MARKER',
          secret: 'NESTED_SECRET_MARKER'
        }
      })

    expect(response.status).toBe(401)

    const logs = capturedLogs()

    expect(logs).toContain('[REDACTED]')
    expect(logs).not.toContain('NESTED_PASSWORD_MARKER')
    expect(logs).not.toContain('NESTED_API_KEY_MARKER')
    expect(logs).not.toContain('NESTED_TOKEN_MARKER')
    expect(logs).not.toContain('NESTED_SECRET_MARKER')
  })
})
