import { mockQuery } from './helpers/mongooseQuery.js'
import { readFileSync } from 'node:fs'
import {
  describe, expect, test,
  beforeAll, afterEach, vi
} from 'vitest'
import { JSDOM } from 'jsdom'
import request from 'supertest'
import { app } from '../app.mjs'

const ROUTE = '/articles/database'
const ID = '507f1f77bcf86cd799439011'

const USER = {
  id: 'test-user',
  email: 'hw07@example.com'
}

const ARTICLE = {
  title: 'Client test article',
  description: 'Testing the workspace client.',
  category: 'Temporary',
  author: 'HW10 Workspace'
}

const source = readFileSync(
  'src/public/js/database.js',
  'utf8'
)

let html
let dom
let fetchMock
let confirmMock

function httpResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => body === undefined
      ? ''
      : JSON.stringify(body)
  }
}

function get(id) {
  return dom.window.document.getElementById(id)
}

async function settle() {
  await new Promise(resolve => setTimeout(resolve, 0))
}

function selectOperation(name) {
  const select = get('db-operation')
  select.value = name
  select.dispatchEvent(
    new dom.window.Event('change', { bubbles: true })
  )
}

function submit(id) {
  get(id).dispatchEvent(
    new dom.window.Event('submit', {
      bubbles: true,
      cancelable: true
    })
  )
}

async function mount(authenticated = true) {
  dom = new JSDOM(html, {
    url: 'http://127.0.0.1:3000/articles/database',
    runScripts: 'outside-only'
  })

  fetchMock = vi.fn().mockResolvedValueOnce(
    authenticated
      ? httpResponse(200, { user: USER })
      : httpResponse(401, {
        error: 'Authentication required'
      })
  )

  confirmMock = vi.fn().mockReturnValue(true)

  dom.window.fetch = fetchMock
  dom.window.confirm = confirmMock

  dom.window.eval(source)
  await settle()
}

beforeAll(async () => {
  app.locals.database = {
    databaseName: 'express_studio_hw08',
    Article: { find: vi.fn().mockReturnValue(mockQuery()) }
  }

  try {
    const response = await request(app).get(ROUTE)

    expect(response.status).toBe(200)
    html = response.text
  } finally {
    delete app.locals.database
  }
})

afterEach(() => {
  dom?.window.close()
  dom = undefined
})

describe('HW07 database client behaviour', () => {
  test('disables writes for anonymous users', async () => {
    await mount(false)

    expect(get('db-auth-status').textContent)
      .toContain('Not signed in')

    expect(get('db-execute').disabled).toBe(true)
    expect(get('db-query-fields').disabled).toBe(false)

    submit('db-operation-form')
    await settle()

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('enables writes for authenticated users', async () => {
    await mount()

    expect(get('db-auth-status').textContent)
      .toContain(USER.email)

    expect(get('db-execute').disabled).toBe(false)
  })

  test('serializes exact-match filters and projection', async () => {
    await mount(false)

    get('db-query-category').value = 'Database'
    get('db-query-author').value = 'Express Studio'
    get('db-projection').value = 'title,category,-_id'

    fetchMock.mockResolvedValueOnce(
      httpResponse(200, {
        count: 1,
        documents: [{ title: 'Example', category: 'Database' }]
      })
    )

    submit('db-query-form')
    await settle()

    const [path, options] = fetchMock.mock.calls[1]
    const url = new URL(path, dom.window.location.origin)

    expect(url.pathname).toBe(ROUTE + '/search')
    expect(url.searchParams.get('category')).toBe('Database')
    expect(url.searchParams.get('author')).toBe('Express Studio')
    expect(url.searchParams.get('fields'))
      .toBe('title,category,-_id')

    expect(options.method).toBe('GET')
    expect(options.credentials).toBe('same-origin')
    expect(get('db-response').textContent).toContain('HTTP 200')
    expect(get('db-feedback').textContent)
      .toBe('Query completed.')
  })

  test.each([
    ['insertOne', 'POST', '', ARTICLE, false],
    ['insertMany', 'POST', '/many', [ARTICLE], false],
    ['updateOne', 'PATCH', '/' + ID, { title: 'Updated' }, false],
    ['updateMany', 'PATCH', '/many', {
      filter: { author: 'HW10 Workspace' },
      update: { category: 'Updated' }
    }, true],
    ['replaceOne', 'PUT', '/' + ID, ARTICLE, true],
    ['deleteOne', 'DELETE', '/' + ID, undefined, true],
    ['deleteMany', 'DELETE', '/many', {
      filter: { author: 'HW10 Workspace' }
    }, true]
  ])('sends the correct HTTP request for %s', async (
    operation, method, suffix, body, confirmation
  ) => {
    await mount()
    selectOperation(operation)

    get('db-document-id').value = ID

    if (body !== undefined) {
      get('db-payload').value = JSON.stringify(body)
    }

    const status = method === 'POST' ? 201 : 200

    fetchMock.mockResolvedValueOnce(
      httpResponse(status, { acknowledged: true })
    )

    submit('db-operation-form')
    await settle()

    expect(fetchMock).toHaveBeenCalledTimes(2)

    const [path, options] = fetchMock.mock.calls[1]

    expect(path).toBe(ROUTE + suffix)
    expect(options.method).toBe(method)
    expect(options.credentials).toBe('same-origin')
    expect(options.headers['Content-Type'])
      .toBe('application/json')
    expect(options.headers['X-Database-Request'])
      .toBe('true')

    if (body === undefined) {
      expect(options.body).toBeUndefined()
    } else {
      expect(JSON.parse(options.body)).toEqual(body)
    }

    expect(confirmMock).toHaveBeenCalledTimes(
      confirmation ? 1 : 0
    )

    expect(get('db-response').textContent)
      .toContain('HTTP ' + status)
  })

  test('shows only the controls required by the operation', async () => {
    await mount()

    selectOperation('insertOne')
    expect(get('db-id-group').hidden).toBe(true)
    expect(get('db-payload-group').hidden).toBe(false)

    selectOperation('updateOne')
    expect(get('db-id-group').hidden).toBe(false)
    expect(get('db-document-id').required).toBe(true)

    selectOperation('deleteOne')
    expect(get('db-payload-group').hidden).toBe(true)
    expect(get('db-payload').disabled).toBe(true)
    expect(get('db-payload').required).toBe(false)
  })

  test('rejects invalid JSON without sending a request', async () => {
    await mount()

    get('db-payload').value = '{invalid'

    submit('db-operation-form')
    await settle()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(get('db-feedback').textContent)
      .toBe('Invalid JSON request body.')
  })

  test('rejects invalid ObjectId without sending a request', async () => {
    await mount()
    selectOperation('updateOne')

    get('db-document-id').value = 'invalid-id'

    submit('db-operation-form')
    await settle()

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('cancels deletion when confirmation is declined', async () => {
    await mount()
    selectOperation('deleteOne')

    get('db-document-id').value = ID
    confirmMock.mockReturnValue(false)

    submit('db-operation-form')
    await settle()

    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(get('db-feedback').textContent)
      .toBe('Operation cancelled.')
  })

  test('handles expired sessions without retrying writes', async () => {
    await mount()

    get('db-payload').value = JSON.stringify(ARTICLE)

    fetchMock.mockResolvedValueOnce(
      httpResponse(401, {
        error: 'Authentication required'
      })
    )

    submit('db-operation-form')
    await settle()

    expect(get('db-execute').disabled).toBe(true)
    expect(get('db-query-fields').disabled).toBe(false)

    expect(get('db-auth-status').textContent)
      .toBe('Session expired. Please sign in again.')

    expect(get('db-feedback').textContent)
      .toContain('Session expired')

    expect(JSON.parse(get('db-payload').value))
      .toEqual(ARTICLE)

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('displays a possible partial batch failure warning', async () => {
    await mount()
    selectOperation('insertMany')

    const warning =
      'Some documents may have been inserted. Check the database before retrying.'

    fetchMock.mockResolvedValueOnce(
      httpResponse(503, {
        error: 'Database unavailable',
        warning
      })
    )

    submit('db-operation-form')
    await settle()

    expect(get('db-feedback').textContent).toBe(warning)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('reports an uncertain write outcome after HTTP 503 without a warning', async () => {
    await mount()
    fetchMock.mockResolvedValueOnce(httpResponse(503, { error: 'Database unavailable' }))

    submit('db-operation-form')
    await settle()

    expect(get('db-feedback').textContent)
      .toBe('Write outcome may be uncertain. Check the database before retrying.')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('reports an uncertain write outcome after network failure', async () => {
    await mount()

    fetchMock.mockRejectedValueOnce(
      new Error('Network failure')
    )

    submit('db-operation-form')
    await settle()

    expect(get('db-feedback').textContent)
      .toContain('Write outcome unknown')

    expect(get('db-execute').disabled).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('provides offline feedback without retrying a write', async () => {
    await mount()

    Object.defineProperty(dom.window.navigator, 'onLine', {
      configurable: true,
      value: false
    })

    fetchMock.mockRejectedValueOnce(
      new Error('Offline')
    )

    submit('db-operation-form')
    await settle()

    expect(get('db-feedback').textContent)
      .toBe('Connection lost. Check the database before retrying the write.')

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('blocks duplicate submissions while a write is pending', async () => {
    await mount()

    let finish

    fetchMock.mockImplementationOnce(() =>
      new Promise(resolve => {
        finish = resolve
      })
    )

    submit('db-operation-form')

    expect(get('db-execute').disabled).toBe(true)
    expect(get('db-operation-fields').disabled).toBe(true)

    submit('db-operation-form')

    expect(fetchMock).toHaveBeenCalledTimes(2)

    finish(httpResponse(201, { acknowledged: true }))
    await settle()

    expect(get('db-execute').disabled).toBe(false)
  })

  test('renders untrusted API responses as text instead of HTML', async () => {
    await mount(false)

    const unsafe = '<img src=x onerror=alert(1)>'

    fetchMock.mockResolvedValueOnce(
      httpResponse(200, {
        count: 1,
        documents: [{ title: unsafe }]
      })
    )

    submit('db-query-form')
    await settle()

    expect(get('db-response').textContent).toContain(unsafe)
    expect(get('db-response').querySelector('img')).toBeNull()
  })

  test('restores write access after session recovery', async () => {
    await mount(false)

    fetchMock.mockResolvedValueOnce(
      httpResponse(200, { user: USER })
    )

    get('db-check-auth').click()
    await settle()

    expect(get('db-auth-status').textContent)
      .toContain(USER.email)

    expect(get('db-execute').disabled).toBe(false)
  })

  test('keeps writes disabled when session verification fails', async () => {
    await mount(false)

    fetchMock.mockRejectedValueOnce(
      new Error('Server unavailable')
    )

    get('db-check-auth').click()
    await settle()

    expect(get('db-auth-status').textContent)
      .toContain('Cannot verify session')

    expect(get('db-execute').disabled).toBe(true)
    expect(get('db-query-fields').disabled).toBe(false)
  })
})
