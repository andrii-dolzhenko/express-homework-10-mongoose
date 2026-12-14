import { randomUUID } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import request from 'supertest'
import { app } from '../app.mjs'
import { accounts } from '../data/accounts.mjs'

const SESSION_COOKIE = 'hw07.sid'
const SESSION_LIFETIME = 30 * 60 * 1000

function getSessionCookie(response) {
  return (response.headers['set-cookie'] || [])
    .find(cookie => cookie.startsWith(SESSION_COOKIE + '='))
}

function getCookieExpiry(cookie) {
  const expires = cookie.split(';')
    .map(part => part.trim())
    .find(part => part.toLowerCase().startsWith('expires='))

  expect(expires).toBeDefined()

  return Date.parse(expires.slice('expires='.length))
}

async function withAuthenticatedAgent(callback) {
  const agent = request.agent(app)
  const email = `hw07-session-${randomUUID()}@example.com`

  try {
    const registration = await agent.post('/auth/register')
      .send({
        email,
        password: 'SafePass123!'
      })

    expect(registration.status).toBe(201)

    await callback(agent, registration)
  } finally {
    accounts.delete(email)
  }
}

describe('HW07 session lifetime and UX', () => {
  test('creates a session cookie with a 30-minute lifetime', async () => {
    await withAuthenticatedAgent(async (_, registration) => {
      const cookie = getSessionCookie(registration)

      expect(cookie).toBeDefined()

      const remaining = getCookieExpiry(cookie) - Date.now()

      expect(remaining).toBeGreaterThan(SESSION_LIFETIME - 10000)
      expect(remaining).toBeLessThanOrEqual(SESSION_LIFETIME + 1000)
    })
  })

  test('preserves HttpOnly and SameSite session protection', async () => {
    await withAuthenticatedAgent(async (_, registration) => {
      const cookie = getSessionCookie(registration)

      expect(cookie).toContain('HttpOnly')
      expect(cookie).toContain('SameSite=Lax')
    })
  })

  test('refreshes the expiry on an authenticated request', async () => {
    await withAuthenticatedAgent(async (agent, registration) => {
      const originalExpiry = getCookieExpiry(
        getSessionCookie(registration)
      )

      await new Promise(resolve => setTimeout(resolve, 1100))

      const response = await agent.get('/auth/me')

      expect(response.status).toBe(200)

      const refreshedCookie = getSessionCookie(response)

      expect(refreshedCookie).toBeDefined()
      expect(getCookieExpiry(refreshedCookie))
        .toBeGreaterThan(originalExpiry)
    })
  })

  test('does not create a session for an anonymous identity check', async () => {
    const response = await request(app).get('/auth/me')

    expect(response.status).toBe(401)
    expect(getSessionCookie(response)).toBeUndefined()
  })

  test('logout still clears the authenticated session', async () => {
    await withAuthenticatedAgent(async agent => {
      const logout = await agent.post('/auth/logout')

      expect(logout.status).toBe(204)
      expect(getSessionCookie(logout)).toBeDefined()

      const response = await agent.get('/auth/me')

      expect(response.status).toBe(401)
    })
  })

  test('explains session inactivity limits in the workspace', async () => {
    app.locals.database = {
      databaseName: 'express_studio_hw07',
      collection: vi.fn().mockReturnValue({
        find: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValue([])
        })
      })
    }

    try {
      const response = await request(app)
        .get('/articles/database')

      expect(response.status).toBe(200)
      expect(response.text).toContain(
        '30 minutes of inactivity'
      )
    } finally {
      delete app.locals.database
    }
  })

  test('provides explicit session expiration feedback', async () => {
    const response = await request(app)
      .get('/assets/js/database.js')

    expect(response.status).toBe(200)
    expect(response.text).toContain(
      'Session expired. Please sign in again.'
    )
  })

  test('provides safe feedback for an uncertain write outcome', async () => {
    const response = await request(app)
      .get('/assets/js/database.js')

    expect(response.status).toBe(200)
    expect(response.text).toContain(
      'Connection lost. Check the database before retrying the write.'
    )
  })
})
