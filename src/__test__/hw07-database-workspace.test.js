import {
  describe, expect, test,
  beforeEach, afterEach, vi
} from 'vitest'
import request from 'supertest'
import { app } from '../app.mjs'

const ROUTE = '/articles/database'

describe('HW07 database workspace', () => {
  beforeEach(() => {
    app.locals.database = {
      databaseName: 'express_studio_hw09',
      collection: vi.fn().mockReturnValue({
        find: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValue([])
        })
      })
    }
  })

  afterEach(() => {
    delete app.locals.database
  })

  test('renders the interactive workspace', async () => {
    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    expect(response.text).toContain('INTERACTIVE WORKSPACE')
    expect(response.text).toContain('Query &amp; Projection')
    expect(response.text).toContain('Document operations')
  })

  test('provides all seven MongoDB write methods', async () => {
    const response = await request(app).get(ROUTE)

    for (const method of [
      'insertOne', 'insertMany', 'updateOne', 'updateMany',
      'replaceOne', 'deleteOne', 'deleteMany'
    ]) {
      expect(response.text).toContain('value="' + method + '"')
    }
  })

  test('disables operation controls before session verification', async () => {
    const response = await request(app).get(ROUTE)
    const document = new DOMParser().parseFromString(
      response.text, 'text/html'
    )

    expect(document.querySelector('#db-execute').disabled).toBe(true)
    expect(document.querySelector('#db-operation-fields').disabled).toBe(true)
    expect(document.querySelector('#db-query-fields').disabled).toBe(true)
  })

  test('provides labelled query controls and accessible feedback', async () => {
    const response = await request(app).get(ROUTE)
    const document = new DOMParser().parseFromString(
      response.text, 'text/html'
    )

    for (const id of [
      'db-query-title-input', 'db-query-category',
      'db-query-author', 'db-projection', 'db-operation',
      'db-document-id', 'db-payload'
    ]) {
      expect(document.querySelector('label[for="' + id + '"]'))
        .not.toBeNull()
    }

    expect(document.querySelector('#db-feedback').getAttribute('role'))
      .toBe('status')
  })

  test('provides an API request and response inspector', async () => {
    const response = await request(app).get(ROUTE)

    expect(response.text).toContain('id="db-request"')
    expect(response.text).toContain('id="db-response"')
  })

  test('serves isolated workspace assets', async () => {
    const response = await request(app).get(ROUTE)

    expect(response.text).toContain('href="/assets/css/database.css"')
    expect(response.text).toContain('src="/assets/js/database.js"')

    const css = await request(app).get('/assets/css/database.css')
    const js = await request(app).get('/assets/js/database.js')

    expect(css.status).toBe(200)
    expect(js.status).toBe(200)
    expect(css.text).toContain('@media (max-width: 800px)')
    expect(js.text).toContain('X-Database-Request')
    expect(js.text).toContain('/auth/me')
  })

  test('preserves the original database document empty state', async () => {
    const response = await request(app).get(ROUTE)

    expect(response.text).toContain('0 documents')
    expect(response.text).toContain(
      'No articles found in the MongoDB collection.'
    )
  })

  test('updates the demo description to HW09', async () => {
    const response = await request(app).get('/demo')

    expect(response.text).toContain('CONTAINER DATABASE · HW-09')
    expect(response.text).toContain('Open database workspace')
    expect(response.text).not.toContain('CLOUD DATABASE · HW-07')
  })
})
