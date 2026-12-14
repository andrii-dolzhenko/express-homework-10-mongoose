import { randomUUID } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import request from 'supertest'
import { app } from '../app.mjs'
import { accounts } from '../data/accounts.mjs'

function email() {
  return `${randomUUID()}@example.com`
}

const PASSWORD = 'SafePass123!'

function register(client, userEmail, password = PASSWORD) {
  return client.post('/auth/register').send({
    email: userEmail,
    password
  })
}

function login(client, userEmail, password = PASSWORD) {
  return client.post('/auth/login').send({
    email: userEmail,
    password
  })
}

function sessionCookie(response) {
  return response.headers['set-cookie']
    ?.find(cookie => cookie.startsWith('hw07.sid='))
    ?.split(';')[0]
}

describe('HW06 authentication edge cases', () => {
  test('rejects a password containing exactly 7 characters', async () => {
    const userEmail = email()
    const response = await register(request(app), userEmail, 'A'.repeat(7))

    expect(response.status).toBe(400)
    expect(accounts.has(userEmail)).toBe(false)
  })

  test('accepts a password containing exactly 8 characters', async () => {
    const userEmail = email()
    const password = 'A'.repeat(8)
    const response = await register(request(app), userEmail, password)

    expect(response.status).toBe(201)
    expect((await login(request(app), userEmail, password)).status)
      .toBe(200)
  })

  test('rejects registration with a 73-byte UTF-8 password', async () => {
    const userEmail = email()
    const password = 'A'.repeat(71) + 'é'

    expect(Buffer.byteLength(password, 'utf8')).toBe(73)

    const response = await register(request(app), userEmail, password)

    expect(response.status).toBe(400)
    expect(accounts.has(userEmail)).toBe(false)
  })

  test('normalizes email consistently during registration and login', async () => {
    const userEmail = email()

    const registration = await register(
      request(app),
      `  ${userEmail.toUpperCase()}  `
    )

    expect(registration.status).toBe(201)
    expect(registration.body.user.email).toBe(userEmail)

    const authentication = await login(
      request(app),
      `  ${userEmail.toUpperCase()}  `
    )

    expect(authentication.status).toBe(200)
    expect(authentication.body.user.id).toBe(registration.body.user.id)
  })

  test('rejects invalid email types during registration', async () => {
    for (const value of [null, 123, [], {}, true]) {
      const response = await register(request(app), value)

      expect(response.status).toBe(400)
    }
  })

  test('rejects invalid password types during registration', async () => {
    const userEmail = email()

    for (const value of [null, 123, [], {}, true]) {
      const response = await register(request(app), userEmail, value)

      expect(response.status).toBe(400)
    }

    expect(accounts.has(userEmail)).toBe(false)
  })

  test('rejects invalid email types during login', async () => {
    for (const value of [null, 123, [], {}, true]) {
      const response = await login(request(app), value)

      expect(response.status).toBe(400)
    }
  })

  test('rejects invalid password types during login', async () => {
    for (const value of [null, 123, [], {}, true]) {
      const response = await login(request(app), email(), value)

      expect(response.status).toBe(400)
    }
  })

  test('allows only one of five concurrent registrations', async () => {
    const userEmail = email()
    const passwords = Array.from(
      { length: 5 },
      (_, index) => `ConcurrentPass${index}!`
    )
    const agents = passwords.map(() => request.agent(app))

    const responses = await Promise.all(
      agents.map((agent, index) =>
        register(agent, userEmail, passwords[index])
      )
    )

    expect(responses.map(response => response.status).sort())
      .toEqual([201, 409, 409, 409, 409])

    const winner = responses.findIndex(response => response.status === 201)
    const savedAccount = accounts.get(userEmail)

    expect(savedAccount.id).toBe(responses[winner].body.user.id)

    for (let index = 0; index < agents.length; index++) {
      const me = await agents[index].get('/auth/me')
      expect(me.status).toBe(index === winner ? 200 : 401)

      if (index === winner) {
        expect(me.body.user.id).toBe(savedAccount.id)
      }
    }
  })

  test('preserves the winning account and its password', async () => {
    const userEmail = email()
    const agents = [request.agent(app), request.agent(app)]
    const passwords = ['WinnerCandidate1!', 'WinnerCandidate2!']

    const responses = await Promise.all(
      agents.map((agent, index) =>
        register(agent, userEmail, passwords[index])
      )
    )

    expect(responses.map(response => response.status).sort())
      .toEqual([201, 409])

    const winner = responses.findIndex(response => response.status === 201)
    const account = accounts.get(userEmail)

    expect(account.id).toBe(responses[winner].body.user.id)

    const successfulLogin = await login(
      request(app), userEmail, passwords[winner]
    )

    const rejectedLogin = await login(
      request(app), userEmail, passwords[1 - winner]
    )

    expect(successfulLogin.status).toBe(200)
    expect(successfulLogin.body.user.id).toBe(account.id)
    expect(rejectedLogin.status).toBe(401)

    const me = await agents[winner].get('/auth/me')

    expect(me.status).toBe(200)
    expect(me.body.user.id).toBe(account.id)
  })

  test('regenerates the session identifier after login', async () => {
    const userEmail = email()
    const agent = request.agent(app)

    await register(request(app), userEmail)

    const anonymous = await agent.get('/session')
    const oldCookie = sessionCookie(anonymous)

    const authenticated = await login(agent, userEmail)
    const newCookie = sessionCookie(authenticated)

    expect(authenticated.status).toBe(200)
    expect(oldCookie).toBeTruthy()
    expect(newCookie).toBeTruthy()
    expect(newCookie).not.toBe(oldCookie)

    const staleSession = await request(app)
      .get('/auth/me')
      .set('Cookie', oldCookie)

    expect(staleSession.status).toBe(401)
    expect((await agent.get('/auth/me')).status).toBe(200)
  })

  test('regenerates the session identifier after registration', async () => {
    const agent = request.agent(app)
    const anonymous = await agent.get('/session')
    const oldCookie = sessionCookie(anonymous)

    const registered = await register(agent, email())
    const newCookie = sessionCookie(registered)

    expect(registered.status).toBe(201)
    expect(oldCookie).toBeTruthy()
    expect(newCookie).toBeTruthy()
    expect(newCookie).not.toBe(oldCookie)

    const staleSession = await request(app)
      .get('/auth/me')
      .set('Cookie', oldCookie)

    expect(staleSession.status).toBe(401)
    expect((await agent.get('/auth/me')).status).toBe(200)
  })

  test('isolates authenticated sessions between different users', async () => {
    const first = request.agent(app)
    const second = request.agent(app)

    const firstEmail = email()
    const secondEmail = email()

    expect((await register(first, firstEmail)).status).toBe(201)
    expect((await register(second, secondEmail)).status).toBe(201)

    expect((await first.get('/auth/me')).body.user.email)
      .toBe(firstEmail)

    expect((await second.get('/auth/me')).body.user.email)
      .toBe(secondEmail)

    expect((await first.post('/auth/logout')).status).toBe(204)
    expect((await first.get('/auth/me')).status).toBe(401)

    const otherSession = await second.get('/auth/me')

    expect(otherSession.status).toBe(200)
    expect(otherSession.body.user.email).toBe(secondEmail)
  })

  test('does not authenticate an anonymous session after failed login', async () => {
    const userEmail = email()
    const agent = request.agent(app)

    await register(request(app), userEmail)

    const response = await login(agent, userEmail, 'IncorrectPassword!')

    expect(response.status).toBe(401)
    expect((await agent.get('/auth/me')).status).toBe(401)
    expect((await agent.get('/protected')).status).toBe(401)
  })

  test('never exposes passwords or hashes in public authentication responses', async () => {
    const agent = request.agent(app)
    const userEmail = email()

    const registration = await register(agent, userEmail)

    expect(registration.status).toBe(201)

    const authentication = await login(agent, userEmail)
    const me = await agent.get('/auth/me')
    const protectedRoute = await agent.get('/protected')
    const account = accounts.get(userEmail)

    for (const response of [registration, authentication, me, protectedRoute]) {
      expect(response.status).toBe(
        response === registration ? 201 : 200
      )

      expect(response.body.user).toEqual({
        id: account.id,
        email: userEmail
      })

      expect(response.text).not.toContain(account.passwordHash)
      expect(response.text).not.toContain(PASSWORD)
    }
  })
})
