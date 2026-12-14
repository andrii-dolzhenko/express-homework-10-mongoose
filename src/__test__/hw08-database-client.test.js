import { mockQuery } from './helpers/mongooseQuery.js'
import { readFileSync } from 'node:fs'
import { TextDecoder, TextEncoder } from 'node:util'
import { ReadableStream } from 'node:stream/web'
import {
  describe, expect, test,
  beforeAll, afterEach, vi
} from 'vitest'
import { JSDOM } from 'jsdom'
import request from 'supertest'
import { app } from '../app.mjs'

const ROUTE = '/articles/database'

const USER = {
  id: 'hw08-test-user',
  email: 'hw08@example.com'
}

const source = readFileSync(
  'src/public/js/database.js',
  'utf8'
)

let html
let dom
let fetchMock

function get(id) {
  return dom.window.document.getElementById(id)
}

function httpResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(body)
  }
}

function pageResponse(skip = 0, limit = 20, count = limit) {
  return httpResponse(200, {
    skip,
    limit,
    count,
    documents: Array.from(
      { length: count },
      (_, index) => ({
        title: `Article ${skip + index + 1}`
      })
    )
  })
}

function setValue(id, value) {
  const element = get(id)

  element.value = String(value)

  element.dispatchEvent(
    new dom.window.Event('input', { bubbles: true })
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

function lastRequest() {
  const [path, options] = fetchMock.mock.calls.at(-1)

  return {
    url: new URL(path, dom.window.location.origin),
    options
  }
}

async function settle() {
  await new Promise(resolve => setTimeout(resolve, 0))
}

async function loadPage(response = pageResponse()) {
  fetchMock.mockResolvedValueOnce(response)

  submit('db-cursor-form')

  await settle()
}

async function mount(authenticated = false) {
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

  dom.window.fetch = fetchMock
  dom.window.confirm = vi.fn().mockReturnValue(true)
  dom.window.TextDecoder = TextDecoder
  dom.window.TextEncoder = TextEncoder
  dom.window.ReadableStream = ReadableStream

  dom.window.eval(source)

  await settle()
}

beforeAll(async () => {
  app.locals.database = {
    databaseName: 'express_studio_hw08',
    Article: { find: vi.fn().mockReturnValue(mockQuery()) }
  }

  try {
    const response = await request(app)
      .get(ROUTE)
      .expect(200)

    html = response.text
  } finally {
    delete app.locals.database
  }
})

afterEach(() => {
  dom?.window.close()
  dom = undefined

  vi.restoreAllMocks()
})

describe('HW08 pagination client', () => {
  test('enables public reads for anonymous users', async () => {
    await mount()

    expect(get('db-cursor-fields').disabled).toBe(false)
    expect(get('db-stream').disabled).toBe(false)
    expect(get('db-load-stats').disabled).toBe(false)
    expect(get('db-execute').disabled).toBe(true)
    expect(get('db-cancel-stream').disabled).toBe(true)
  })

  test('does not automatically execute database queries', async () => {
    await mount()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/auth/me')
  })

  test('loads a page with default read options', async () => {
    await mount()
    await loadPage()

    const { url, options } = lastRequest()

    expect(url.pathname).toBe(ROUTE + '/paginated')
    expect(url.searchParams.get('sort')).toBe('_id')
    expect(url.searchParams.get('order')).toBe('asc')
    expect(url.searchParams.get('limit')).toBe('20')
    expect(url.searchParams.get('skip')).toBe('0')

    expect(options.method).toBe('GET')
    expect(options.credentials).toBe('same-origin')

    expect(get('db-prev-page').disabled).toBe(true)
    expect(get('db-next-page').disabled).toBe(false)

    expect(get('db-response').textContent)
      .toContain('HTTP 200')

    expect(get('db-cursor-status').textContent)
      .toBe('Showing documents 1–20.')
  })

  test('serializes filters, projection and sorting', async () => {
    await mount()

    setValue('db-query-title-input', ' Express.js ')
    setValue('db-query-category', ' Backend ')
    setValue('db-query-author', ' Alice ')
    setValue('db-projection', 'title,author,-_id')
    setValue('db-sort', 'title')
    setValue('db-order', 'desc')
    setValue('db-limit', 10)
    setValue('db-skip', 30)

    await loadPage(pageResponse(30, 10, 7))

    const { url } = lastRequest()

    expect(Object.fromEntries(url.searchParams)).toEqual({
      title: 'Express.js',
      category: 'Backend',
      author: 'Alice',
      fields: 'title,author,-_id',
      sort: 'title',
      order: 'desc',
      limit: '10',
      skip: '30'
    })

    expect(get('db-cursor-status').textContent)
      .toBe('Showing documents 31–37.')
  })

  test('encodes special characters in exact-match filters', async () => {
    await mount()

    const title = 'Node.js & MongoDB + UTF-8 #1'

    setValue('db-query-title-input', title)

    await loadPage()

    const { url } = lastRequest()

    expect(url.searchParams.get('title')).toBe(title)
    expect(url.searchParams.has('MongoDB')).toBe(false)
  })

  test('navigates to the next page', async () => {
    await mount()
    await loadPage()

    fetchMock.mockResolvedValueOnce(
      pageResponse(20, 20)
    )

    get('db-next-page').click()

    await settle()

    expect(lastRequest().url.searchParams.get('skip'))
      .toBe('20')

    expect(get('db-skip').value).toBe('20')

    expect(get('db-cursor-status').textContent)
      .toBe('Showing documents 21–40.')

    expect(get('db-prev-page').disabled).toBe(false)
  })

  test('navigates to the previous page', async () => {
    await mount()

    setValue('db-skip', 20)

    await loadPage(pageResponse(20, 20))

    fetchMock.mockResolvedValueOnce(
      pageResponse(0, 20)
    )

    get('db-prev-page').click()

    await settle()

    expect(lastRequest().url.searchParams.get('skip'))
      .toBe('0')

    expect(get('db-prev-page').disabled).toBe(true)
  })

  test('never navigates to a negative offset', async () => {
    await mount()

    setValue('db-skip', 5)

    await loadPage(pageResponse(5, 20))

    fetchMock.mockResolvedValueOnce(
      pageResponse(0, 20)
    )

    get('db-prev-page').click()

    await settle()

    expect(lastRequest().url.searchParams.get('skip'))
      .toBe('0')
  })

  test('disables next after a partial page', async () => {
    await mount()
    await loadPage(pageResponse(0, 20, 7))

    expect(get('db-next-page').disabled).toBe(true)

    expect(get('db-cursor-status').textContent)
      .toBe('Showing documents 1–7.')
  })

  test('handles an empty first page', async () => {
    await mount()
    await loadPage(pageResponse(0, 20, 0))

    expect(get('db-prev-page').disabled).toBe(true)
    expect(get('db-next-page').disabled).toBe(true)

    expect(get('db-cursor-status').textContent)
      .toBe('No documents found at this offset.')
  })

  test('allows returning from an empty later page', async () => {
    await mount()

    setValue('db-skip', 40)

    await loadPage(pageResponse(40, 20, 0))

    expect(get('db-prev-page').disabled).toBe(false)
    expect(get('db-next-page').disabled).toBe(true)
  })

  test('accepts maximum pagination limit and offset', async () => {
    await mount()

    setValue('db-limit', 100)
    setValue('db-skip', 10000)

    await loadPage(pageResponse(10000, 100))

    expect(lastRequest().url.searchParams.get('limit'))
      .toBe('100')

    expect(lastRequest().url.searchParams.get('skip'))
      .toBe('10000')

    expect(get('db-next-page').disabled).toBe(true)
    expect(get('db-prev-page').disabled).toBe(false)
  })

  test('blocks navigation beyond maximum offset', async () => {
    await mount()

    setValue('db-skip', 9990)

    await loadPage(pageResponse(9990, 20))

    expect(get('db-next-page').disabled).toBe(true)
  })

  test('allows navigation to exactly the maximum offset', async () => {
    await mount()

    setValue('db-skip', 9980)

    await loadPage(pageResponse(9980, 20))

    expect(get('db-next-page').disabled).toBe(false)

    fetchMock.mockResolvedValueOnce(
      pageResponse(10000, 20)
    )

    get('db-next-page').click()

    await settle()

    expect(get('db-skip').value).toBe('10000')
    expect(get('db-next-page').disabled).toBe(true)
  })

  test.each([
    ['db-query-title-input', 'Express'],
    ['db-query-category', 'Backend'],
    ['db-query-author', 'Alice'],
    ['db-projection', 'title'],
    ['db-sort', 'title'],
    ['db-order', 'desc'],
    ['db-limit', '10']
  ])('resets pagination when %s changes', async (id, value) => {
    await mount()

    setValue('db-skip', 20)

    await loadPage(pageResponse(20, 20))

    setValue(id, value)

    expect(get('db-skip').value).toBe('0')
    expect(get('db-prev-page').disabled).toBe(true)
    expect(get('db-next-page').disabled).toBe(true)

    expect(get('db-cursor-status').textContent)
      .toContain('Read options changed')
  })

  test('resets navigation when the offset is edited manually', async () => {
    await mount()
    await loadPage()

    setValue('db-skip', 5)

    expect(get('db-skip').value).toBe('5')
    expect(get('db-prev-page').disabled).toBe(true)
    expect(get('db-next-page').disabled).toBe(true)
  })

  test('resets pagination when search filters are cleared', async () => {
    await mount()

    setValue('db-query-author', 'Alice')
    setValue('db-skip', 20)

    await loadPage(pageResponse(20, 20))

    get('db-query-form').reset()

    expect(get('db-query-author').value).toBe('')
    expect(get('db-skip').value).toBe('0')
    expect(get('db-prev-page').disabled).toBe(true)
    expect(get('db-next-page').disabled).toBe(true)
  })
})

describe('HW08 pagination input validation', () => {
  test.each([
    '',
    '0',
    '-1',
    '1.5',
    '101',
    '10001',
    '1e2',
    'NaN'
  ])('rejects invalid page limit %s', async value => {
    await mount()

    setValue('db-limit', value)

    submit('db-cursor-form')

    await settle()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(get('db-cursor-fields').disabled).toBe(false)
  })

  test.each([
    '',
    '-1',
    '1.5',
    '10001',
    '1e2',
    'NaN'
  ])('rejects invalid skip %s', async value => {
    await mount()

    setValue('db-skip', value)

    submit('db-cursor-form')

    await settle()

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test.each([
    'db-sort',
    'db-order'
  ])('rejects unsupported options in %s', async id => {
    await mount()

    get(id).value = 'unsupported'

    submit('db-cursor-form')

    await settle()

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('accepts a single-document page', async () => {
    await mount()

    setValue('db-limit', 1)

    await loadPage(pageResponse(0, 1, 1))

    expect(lastRequest().url.searchParams.get('limit'))
      .toBe('1')

    expect(get('db-cursor-status').textContent)
      .toBe('Showing documents 1–1.')
  })
})

describe('HW08 pagination errors and request lifecycle', () => {
  test.each([
    null,
    {},
    { count: 1, skip: 0, limit: 20, documents: null },
    { count: -1, skip: 0, limit: 20, documents: [] },
    { count: 1.5, skip: 0, limit: 20, documents: [] },
    { count: 2, skip: 0, limit: 20, documents: [] },
    { count: 0, skip: 1, limit: 20, documents: [] },
    { count: 0, skip: 0, limit: 21, documents: [] }
  ])('rejects invalid pagination response %#', async body => {
    await mount()

    await loadPage(httpResponse(200, body))

    expect(get('db-cursor-status').textContent)
      .toBe('Invalid pagination response.')

    expect(get('db-prev-page').disabled).toBe(true)
    expect(get('db-next-page').disabled).toBe(true)
  })

  test('rejects a response exceeding the requested limit', async () => {
    await mount()

    await loadPage(pageResponse(0, 20, 21))

    expect(get('db-cursor-status').textContent)
      .toBe('Invalid pagination response.')
  })

  test.each([400, 503])(
    'handles HTTP %s without enabling navigation',
    async status => {
      await mount()

      await loadPage(httpResponse(status, {
        error: 'Request failed'
      }))

      expect(get('db-cursor-status').textContent)
        .toContain('Could not load the page')

      expect(get('db-response').textContent)
        .toContain('HTTP ' + status)

      expect(get('db-prev-page').disabled).toBe(true)
      expect(get('db-next-page').disabled).toBe(true)
      expect(get('db-cursor-fields').disabled).toBe(false)
    }
  )

  test('recovers controls after a network failure', async () => {
    await mount()

    fetchMock.mockRejectedValueOnce(
      new Error('Network unavailable')
    )

    submit('db-cursor-form')

    await settle()

    expect(get('db-cursor-status').textContent)
      .toContain('Could not load the page')

    expect(get('db-cursor-fields').disabled).toBe(false)

    expect(get('database-workspace').getAttribute('aria-busy'))
      .toBe('false')
  })

  test('blocks competing requests during pagination', async () => {
    await mount(true)

    let finish

    fetchMock.mockImplementationOnce(() =>
      new Promise(resolve => {
        finish = resolve
      })
    )

    submit('db-cursor-form')

    expect(get('db-cursor-fields').disabled).toBe(true)
    expect(get('db-query-fields').disabled).toBe(true)
    expect(get('db-load-stats').disabled).toBe(true)
    expect(get('db-execute').disabled).toBe(true)

    expect(get('database-workspace').getAttribute('aria-busy'))
      .toBe('true')

    submit('db-cursor-form')
    submit('db-query-form')
    submit('db-operation-form')

    get('db-load-stats').click()
    get('db-stream').click()

    expect(fetchMock).toHaveBeenCalledTimes(2)

    finish(pageResponse())

    await settle()

    expect(get('db-cursor-fields').disabled).toBe(false)
    expect(get('db-load-stats').disabled).toBe(false)
    expect(get('db-execute').disabled).toBe(false)

    expect(get('database-workspace').getAttribute('aria-busy'))
      .toBe('false')
  })

  test('renders pagination documents without executing HTML', async () => {
    await mount()

    const unsafe = '<img src=x onerror=alert(1)>'

    await loadPage(httpResponse(200, {
      count: 1,
      skip: 0,
      limit: 20,
      documents: [{ title: unsafe }]
    }))

    expect(get('db-response').textContent)
      .toContain(unsafe)

    expect(get('db-response').querySelector('img'))
      .toBeNull()
  })
})

function ndjsonResponse(chunks, options = {}) {
  const encoder = new TextEncoder()

  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(
          typeof chunk === 'string'
            ? encoder.encode(chunk)
            : chunk
        )
      }

      controller.close()
    }
  })

  return {
    status: options.status ?? 200,
    ok: options.ok ?? true,
    headers: {
      get: name => name.toLowerCase() === 'content-type'
        ? options.contentType ?? 'application/x-ndjson; charset=utf-8'
        : null
    },
    body,
    text: vi.fn(() => {
      throw new Error('Full response buffering is forbidden')
    })
  }
}

async function runStream(response) {
  fetchMock.mockResolvedValueOnce(response)

  get('db-stream').click()

  await vi.waitFor(() => {
    expect(get('database-workspace').getAttribute('aria-busy'))
      .toBe('false')
  })
}

function expectStreamCompleted(count) {
  expect(get('db-stream-count').textContent)
    .toBe(String(count))

  expect(get('db-preview-count').textContent)
    .toBe(String(Math.min(count, 20)))

  expect(get('db-cursor-status').textContent)
    .toBe(`Stream completed. Received ${count} documents.`)

  expect(get('db-feedback').textContent)
    .toBe('Streaming completed.')

  expect(get('db-cancel-stream').disabled).toBe(true)
  expect(get('db-stream').disabled).toBe(false)
}

function expectStreamInterrupted() {
  expect(get('db-cursor-status').textContent)
    .toContain('Stream interrupted')

  expect(get('db-feedback').textContent)
    .toBe('Could not complete the streaming request.')

  expect(get('db-stream').disabled).toBe(false)
  expect(get('db-cancel-stream').disabled).toBe(true)

  expect(get('database-workspace').getAttribute('aria-busy'))
    .toBe('false')
}

describe('HW08 NDJSON streaming client', () => {
  test('streams documents without buffering the full HTTP response', async () => {
    await mount()

    const response = ndjsonResponse([
      '{"title":"Express.js"}\n',
      '{"title":"MongoDB"}\n'
    ])

    await runStream(response)

    expectStreamCompleted(2)

    expect(response.text).not.toHaveBeenCalled()
    expect(response.body.locked).toBe(false)

    expect(get('db-stream-output').textContent)
      .toContain('Express.js')

    expect(get('db-stream-output').textContent)
      .toContain('MongoDB')

    expect(get('db-response').textContent)
      .toContain('"completed": true')
  })

  test('uses the cursor endpoint and NDJSON media type', async () => {
    await mount()

    await runStream(ndjsonResponse([]))

    const { url, options } = lastRequest()

    expect(url.pathname).toBe(ROUTE + '/cursor')
    expect(url.searchParams.get('sort')).toBe('_id')
    expect(url.searchParams.get('order')).toBe('asc')
    expect(url.searchParams.get('limit')).toBe('20')
    expect(url.searchParams.has('skip')).toBe(false)

    expect(options.method).toBe('GET')
    expect(options.credentials).toBe('same-origin')
    expect(options.headers.Accept).toBe('application/x-ndjson')
    expect(options.signal.aborted).toBe(false)
  })

  test('serializes shared filters and streaming options', async () => {
    await mount()

    setValue('db-query-title-input', ' Express.js ')
    setValue('db-query-category', 'Backend')
    setValue('db-query-author', 'Alice')
    setValue('db-projection', 'title,author,-_id')
    setValue('db-sort', 'author')
    setValue('db-order', 'desc')
    setValue('db-limit', 500)
    setValue('db-skip', 100)

    await runStream(ndjsonResponse([]))

    expect(Object.fromEntries(lastRequest().url.searchParams))
      .toEqual({
        title: 'Express.js',
        category: 'Backend',
        author: 'Alice',
        fields: 'title,author,-_id',
        sort: 'author',
        order: 'desc',
        limit: '500'
      })
  })

  test('ignores invalid skip values during streaming', async () => {
    await mount()

    setValue('db-skip', -1)

    await runStream(ndjsonResponse([]))

    expect(lastRequest().url.searchParams.has('skip'))
      .toBe(false)

    expectStreamCompleted(0)
  })

  test('handles an empty NDJSON stream', async () => {
    await mount()

    await runStream(ndjsonResponse([]))

    expectStreamCompleted(0)

    expect(get('db-stream-output').textContent)
      .toBe('No documents received.')
  })

  test('handles several documents in a single chunk', async () => {
    await mount()

    await runStream(ndjsonResponse([
      '{"title":"First"}\n{"title":"Second"}\n{"title":"Third"}\n'
    ]))

    expectStreamCompleted(3)
  })

  test('reconstructs JSON split across several chunks', async () => {
    await mount()

    await runStream(ndjsonResponse([
      '{"tit',
      'le":"Mongo',
      'DB"}',
      '\n{"title":',
      '"Express.js"}\n'
    ]))

    expectStreamCompleted(2)

    expect(
      get('db-stream-output').textContent.split('\n')
        .map(line => JSON.parse(line))
    ).toEqual([
      { title: 'MongoDB' },
      { title: 'Express.js' }
    ])
  })

  test('handles newline delimiters in separate chunks', async () => {
    await mount()

    await runStream(ndjsonResponse([
      '{"title":"First"}',
      '\n',
      '{"title":"Second"}',
      '\n'
    ]))

    expectStreamCompleted(2)
  })

  test('handles CRLF delimiters and empty lines', async () => {
    await mount()

    await runStream(ndjsonResponse([
      '\n',
      '{"title":"First"}\r',
      '\n\n',
      '   \n',
      '{"title":"Second"}\r\n'
    ]))

    expectStreamCompleted(2)
  })

  test('decodes UTF-8 characters split across byte boundaries', async () => {
    await mount()

    const document = {
      title: 'Україна — MongoDB 🚀',
      author: 'Андрій'
    }

    const bytes = new TextEncoder().encode(
      JSON.stringify(document) + '\n'
    )

    const chunks = Array.from(
      bytes,
      byte => Uint8Array.of(byte)
    )

    await runStream(ndjsonResponse(chunks))

    expectStreamCompleted(1)

    expect(
      JSON.parse(get('db-stream-output').textContent)
    ).toEqual(document)
  })

  test('retains only the first 20 documents', async () => {
    await mount()

    setValue('db-limit', 100)

    const chunks = Array.from(
      { length: 100 },
      (_, index) =>
        JSON.stringify({ title: `Article ${index + 1}` }) + '\n'
    )

    await runStream(ndjsonResponse(chunks))

    expectStreamCompleted(100)

    const preview = get('db-stream-output')
      .textContent.split('\n')
      .map(line => JSON.parse(line))

    expect(preview).toHaveLength(20)
    expect(preview[0].title).toBe('Article 1')
    expect(preview.at(-1).title).toBe('Article 20')
  })

  test('processes 10000 documents with a bounded preview', async () => {
    await mount()

    setValue('db-limit', 10000)

    const chunks = Array.from(
      { length: 100 },
      (_, batch) => Array.from(
        { length: 100 },
        (_, index) => JSON.stringify({
          title: `Article ${batch * 100 + index + 1}`
        }) + '\n'
      ).join('')
    )

    const response = ndjsonResponse(chunks)

    await runStream(response)

    expectStreamCompleted(10000)

    expect(get('db-stream-output').textContent.split('\n'))
      .toHaveLength(20)

    expect(response.text).not.toHaveBeenCalled()
    expect(response.body.locked).toBe(false)
  })

  test('renders untrusted streamed content as text', async () => {
    await mount()

    const unsafe = '<img src=x onerror=alert(1)>'

    await runStream(ndjsonResponse([
      JSON.stringify({ title: unsafe }) + '\n'
    ]))

    expectStreamCompleted(1)

    expect(get('db-stream-output').textContent)
      .toContain(unsafe)

    expect(get('db-stream-output').querySelector('img'))
      .toBeNull()
  })

  test('resets preview and counters for a subsequent stream', async () => {
    await mount()

    await runStream(ndjsonResponse([
      '{"title":"First request"}\n'
    ]))

    await runStream(ndjsonResponse([
      '{"title":"Second request"}\n',
      '{"title":"Another document"}\n'
    ]))

    expectStreamCompleted(2)

    expect(get('db-stream-output').textContent)
      .not.toContain('First request')

    expect(get('db-stream-output').textContent)
      .toContain('Second request')
  })
})

describe('HW08 streaming input validation', () => {
  test.each([
    '',
    '0',
    '-1',
    '1.5',
    '10001',
    '1e3',
    'NaN'
  ])('rejects invalid streaming limit %s', async value => {
    await mount()

    setValue('db-limit', value)

    get('db-stream').click()

    await settle()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(get('db-stream').disabled).toBe(false)

    expect(get('db-cursor-status').textContent)
      .toContain('Streaming limit must be an integer')
  })

  test.each([
    'db-sort',
    'db-order'
  ])('rejects unsupported streaming options in %s', async id => {
    await mount()

    get(id).value = 'unsupported'

    get('db-stream').click()

    await settle()

    expect(fetchMock).toHaveBeenCalledTimes(1)

    expect(get('db-cursor-status').textContent)
      .toBe('Invalid sorting options.')
  })

  test('accepts a streaming limit of one document', async () => {
    await mount()

    setValue('db-limit', 1)

    await runStream(ndjsonResponse([
      '{"title":"Only document"}\n'
    ]))

    expectStreamCompleted(1)
  })
})

describe('HW08 streaming protocol validation', () => {
  test.each([
    'invalid-json\n',
    '{"title":}\n',
    'null\n',
    '[]\n',
    '42\n',
    '"text"\n',
    'true\n'
  ])('rejects invalid NDJSON record %#', async record => {
    await mount()

    const response = ndjsonResponse([record])

    await runStream(response)

    expectStreamInterrupted()

    expect(get('db-stream-count').textContent)
      .toBe('0')

    expect(response.body.locked).toBe(false)
  })

  test('rejects an incomplete final NDJSON record', async () => {
    await mount()

    await runStream(ndjsonResponse([
      '{"title":"Valid"}\n',
      '{"title":"Incomplete'
    ]))

    expectStreamInterrupted()

    expect(get('db-stream-count').textContent)
      .toBe('1')

    expect(get('db-stream-output').textContent)
      .toContain('Valid')
  })

  test('rejects a complete JSON record without its final delimiter', async () => {
    await mount()

    await runStream(ndjsonResponse([
      '{"title":"Missing newline"}'
    ]))

    expectStreamInterrupted()
  })

  test('rejects malformed UTF-8 byte sequences', async () => {
    await mount()

    await runStream(ndjsonResponse([
      Uint8Array.of(0xc3, 0x28)
    ]))

    expectStreamInterrupted()
  })

  test('rejects incomplete UTF-8 at end of stream', async () => {
    await mount()

    await runStream(ndjsonResponse([
      Uint8Array.of(0xf0, 0x9f)
    ]))

    expectStreamInterrupted()
  })

  test('rejects a line exceeding the safety limit', async () => {
    await mount()

    await runStream(ndjsonResponse([
      JSON.stringify({ title: 'A'.repeat(65536) }) + '\n'
    ]))

    expectStreamInterrupted()
  })

  test('rejects an oversized unterminated buffer', async () => {
    await mount()

    await runStream(ndjsonResponse([
      'A'.repeat(32768),
      'A'.repeat(32769)
    ]))

    expectStreamInterrupted()
  })

  test('rejects documents exceeding the requested limit', async () => {
    await mount()

    setValue('db-limit', 1)

    await runStream(ndjsonResponse([
      '{"title":"First"}\n',
      '{"title":"Unexpected second"}\n'
    ]))

    expectStreamInterrupted()
  })

  test.each([
    'text/html',
    'application/json',
    'text/plain',
    ''
  ])('rejects an unexpected content type %s', async contentType => {
    await mount()

    const response = ndjsonResponse(
      ['{"title":"Unexpected"}\n'],
      { contentType }
    )

    await runStream(response)

    expectStreamInterrupted()
    expect(response.text).not.toHaveBeenCalled()
    expect(response.body.locked).toBe(false)
  })

  test('rejects responses without a readable body', async () => {
    await mount()

    const response = ndjsonResponse([])

    response.body = null

    await runStream(response)

    expectStreamInterrupted()
  })

  test.each([400, 503])(
    'handles HTTP %s before reading documents',
    async status => {
      await mount()

      const response = ndjsonResponse(
        ['{"error":"Request failed"}'],
        { status, ok: false, contentType: 'application/json' }
      )

      await runStream(response)

      expect(get('db-response').textContent)
        .toBe('HTTP ' + status)

      expect(get('db-cursor-status').textContent)
        .toBe('Could not open the database cursor.')

      expect(get('db-stream-count').textContent).toBe('0')
      expect(get('db-stream').disabled).toBe(false)
      expect(response.text).not.toHaveBeenCalled()
    }
  )

  test('recovers from a network failure before receiving headers', async () => {
    await mount()

    fetchMock.mockRejectedValueOnce(
      new Error('Network unavailable')
    )

    get('db-stream').click()

    await settle()

    expectStreamInterrupted()
  })
})

function pendingStreamResponse(signal, initialChunks = []) {
  const encoder = new TextEncoder()

  let stream

  const cancel = vi.fn()
  const onAbort = () => {
    stream.error(new Error('Request aborted'))
  }

  const body = new ReadableStream({
    start(controller) {
      stream = controller

      for (const chunk of initialChunks) {
        controller.enqueue(encoder.encode(chunk))
      }

      if (signal.aborted) {
        onAbort()
      } else {
        signal.addEventListener('abort', onAbort, {
          once: true
        })
      }
    },
    cancel() {
      signal.removeEventListener('abort', onAbort)
      cancel()
    }
  })

  return {
    response: {
      status: 200,
      ok: true,
      headers: {
        get: () => 'application/x-ndjson'
      },
      body,
      text: vi.fn(() => {
        throw new Error('Full response buffering is forbidden')
      })
    },
    cancel,
    close() {
      signal.removeEventListener('abort', onAbort)
      stream.close()
    },
    fail() {
      signal.removeEventListener('abort', onAbort)
      stream.error(new Error('Network stream interrupted'))
    }
  }
}

async function waitForIdle() {
  await vi.waitFor(() => {
    expect(get('database-workspace').getAttribute('aria-busy'))
      .toBe('false')
  })
}

async function openPendingStream(chunks = []) {
  let pending

  fetchMock.mockImplementationOnce((path, options) => {
    pending = pendingStreamResponse(options.signal, chunks)
    return Promise.resolve(pending.response)
  })

  get('db-stream').click()

  await vi.waitFor(() => {
    expect(pending?.response.body.locked).toBe(true)
  })

  return pending
}

function expectCancelled(count) {
  expect(get('db-cursor-status').textContent)
    .toBe(`Stream cancelled. Received ${count} documents.`)

  expect(get('db-feedback').textContent)
    .toBe('Streaming cancelled.')

  expect(get('db-stream').disabled).toBe(false)
  expect(get('db-cancel-stream').disabled).toBe(true)
  expect(get('db-cursor-fields').disabled).toBe(false)
}

describe('HW08 streaming cancellation and lifecycle', () => {
  test('enables cancellation while awaiting HTTP headers', async () => {
    await mount()

    fetchMock.mockImplementationOnce((path, options) =>
      new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          reject(new Error('Request aborted'))
        }, { once: true })
      })
    )

    get('db-stream').click()

    expect(get('db-cancel-stream').disabled).toBe(false)
    expect(get('db-stream').disabled).toBe(true)

    get('db-cancel-stream').click()

    await waitForIdle()

    expect(lastRequest().options.signal.aborted).toBe(true)
    expectCancelled(0)
  })

  test('cancels an open stream before the first document', async () => {
    await mount()

    const pending = await openPendingStream()

    get('db-cancel-stream').click()

    await waitForIdle()

    expectCancelled(0)
    expect(pending.response.body.locked).toBe(false)
  })

  test('preserves received documents after cancellation', async () => {
    await mount()

    const pending = await openPendingStream([
      '{"title":"First document"}\n',
      '{"title":"Second document"}\n'
    ])

    await vi.waitFor(() => {
      expect(get('db-stream-count').textContent).toBe('2')
    })

    get('db-cancel-stream').click()

    await waitForIdle()

    expectCancelled(2)

    expect(get('db-preview-count').textContent).toBe('2')

    expect(get('db-stream-output').textContent)
      .toContain('First document')

    expect(pending.response.body.locked).toBe(false)
  })

  test('does not count an incomplete document after cancellation', async () => {
    await mount()

    const pending = await openPendingStream([
      '{"title":"Complete"}\n',
      '{"title":"Incomplete'
    ])

    await vi.waitFor(() => {
      expect(get('db-stream-count').textContent).toBe('1')
    })

    get('db-cancel-stream').click()

    await waitForIdle()

    expectCancelled(1)

    expect(get('db-stream-output').textContent)
      .not.toContain('Incomplete')

    expect(pending.response.body.locked).toBe(false)
  })

  test('disables repeated cancellation immediately', async () => {
    await mount()

    await openPendingStream()

    const signal = lastRequest().options.signal
    const abort = vi.fn()

    signal.addEventListener('abort', abort)

    get('db-cancel-stream').click()

    expect(get('db-cancel-stream').disabled).toBe(true)

    get('db-cancel-stream').click()

    await waitForIdle()

    expect(abort).toHaveBeenCalledTimes(1)
    expectCancelled(0)
  })

  test('cancels the request when the page is hidden', async () => {
    await mount()

    const pending = await openPendingStream([
      '{"title":"Received"}\n'
    ])

    await vi.waitFor(() => {
      expect(get('db-stream-count').textContent).toBe('1')
    })

    dom.window.dispatchEvent(
      new dom.window.Event('pagehide')
    )

    await waitForIdle()

    expect(lastRequest().options.signal.aborted).toBe(true)
    expectCancelled(1)
    expect(pending.response.body.locked).toBe(false)
  })

  test('blocks competing requests while streaming', async () => {
    await mount(true)

    const pending = await openPendingStream()

    expect(get('db-query-fields').disabled).toBe(true)
    expect(get('db-operation-fields').disabled).toBe(true)
    expect(get('db-load-stats').disabled).toBe(true)
    expect(get('db-check-auth').disabled).toBe(true)
    expect(get('db-execute').disabled).toBe(true)

    submit('db-query-form')
    submit('db-cursor-form')
    submit('db-operation-form')

    get('db-load-stats').click()
    get('db-check-auth').click()
    get('db-stream').click()

    expect(fetchMock).toHaveBeenCalledTimes(2)

    pending.close()

    await waitForIdle()

    expectStreamCompleted(0)

    expect(get('db-load-stats').disabled).toBe(false)
    expect(get('db-execute').disabled).toBe(false)
  })

  test('restores anonymous access after cancellation', async () => {
    await mount(false)

    await openPendingStream()

    get('db-cancel-stream').click()

    await waitForIdle()

    expectCancelled(0)

    expect(get('db-execute').disabled).toBe(true)
    expect(get('db-load-stats').disabled).toBe(false)
  })

  test('restores authenticated access after cancellation', async () => {
    await mount(true)

    await openPendingStream()

    get('db-cancel-stream').click()

    await waitForIdle()

    expectCancelled(0)

    expect(get('db-execute').disabled).toBe(false)
    expect(get('db-check-auth').disabled).toBe(false)
  })

  test('handles a network failure after receiving documents', async () => {
    await mount()

    const pending = await openPendingStream([
      '{"title":"Received before failure"}\n'
    ])

    await vi.waitFor(() => {
      expect(get('db-stream-count').textContent).toBe('1')
    })

    pending.fail()

    await waitForIdle()

    expectStreamInterrupted()

    expect(get('db-stream-count').textContent).toBe('1')

    expect(get('db-stream-output').textContent)
      .toContain('Received before failure')

    expect(pending.response.body.locked).toBe(false)
  })

  test('allows another stream after cancellation', async () => {
    await mount()

    await openPendingStream()

    const previousSignal = lastRequest().options.signal

    get('db-cancel-stream').click()

    await waitForIdle()

    await runStream(ndjsonResponse([
      '{"title":"New stream"}\n'
    ]))

    expectStreamCompleted(1)

    const nextSignal = lastRequest().options.signal

    expect(previousSignal.aborted).toBe(true)
    expect(nextSignal.aborted).toBe(false)
    expect(nextSignal).not.toBe(previousSignal)
  })

  test('allows another stream after a protocol failure', async () => {
    await mount()

    await runStream(ndjsonResponse([
      'invalid-json\n'
    ]))

    expectStreamInterrupted()

    await runStream(ndjsonResponse([
      '{"title":"Recovered stream"}\n'
    ]))

    expectStreamCompleted(1)
  })

  test('cancels an unread HTTP error body', async () => {
    await mount()

    const cancel = vi.fn()

    const response = {
      status: 503,
      ok: false,
      body: new ReadableStream({ cancel }),
      headers: {
        get: () => 'application/json'
      },
      text: vi.fn()
    }

    await runStream(response)

    expect(cancel).toHaveBeenCalledTimes(1)
    expect(response.text).not.toHaveBeenCalled()
    expect(response.body.locked).toBe(false)
  })

  test('cancels a body with an unexpected media type', async () => {
    await mount()

    const cancel = vi.fn()

    const response = {
      status: 200,
      ok: true,
      body: new ReadableStream({ cancel }),
      headers: {
        get: () => 'text/html'
      },
      text: vi.fn()
    }

    await runStream(response)

    expectStreamInterrupted()

    expect(cancel).toHaveBeenCalledTimes(1)
    expect(response.body.locked).toBe(false)
  })

  test('cancels the underlying reader after invalid JSON', async () => {
    await mount()

    const cancel = vi.fn()

    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('invalid-json\n')
        )
      },
      cancel
    })

    await runStream({
      status: 200,
      ok: true,
      headers: {
        get: () => 'application/x-ndjson'
      },
      body
    })

    expectStreamInterrupted()

    expect(cancel).toHaveBeenCalledTimes(1)
    expect(body.locked).toBe(false)
  })

  test('releases the reader even when cancellation fails', async () => {
    await mount()

    const cancel = vi.fn(() => {
      throw new Error('Cleanup failed')
    })

    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('invalid-json\n')
        )
      },
      cancel
    })

    await runStream({
      status: 200,
      ok: true,
      headers: {
        get: () => 'application/x-ndjson'
      },
      body
    })

    expectStreamInterrupted()

    expect(cancel).toHaveBeenCalledTimes(1)
    expect(body.locked).toBe(false)
  })
})

function sampleStatistics(overrides = {}) {
  return {
    totalArticles: 6,
    uniqueAuthors: 3,
    uniqueCategories: 2,
    averageArticlesPerCategory: 3,
    categories: [
      { category: 'Backend', count: 4 },
      { category: 'Database', count: 2 }
    ],
    ...overrides
  }
}

function emptyStatistics() {
  return {
    totalArticles: 0,
    uniqueAuthors: 0,
    uniqueCategories: 0,
    averageArticlesPerCategory: 0,
    categories: []
  }
}

async function loadStats(
  response = httpResponse(200, sampleStatistics())
) {
  fetchMock.mockResolvedValueOnce(response)

  get('db-load-stats').click()

  await waitForIdle()
}

function expectEmptyKpis() {
  for (const id of [
    'db-stats-total',
    'db-stats-authors',
    'db-stats-categories',
    'db-stats-average'
  ]) {
    expect(get(id).textContent).toBe('—')
  }

  expect(get('db-category-list').hidden).toBe(true)
  expect(get('db-category-list').children).toHaveLength(0)
  expect(get('db-stats-empty').hidden).toBe(false)
}

describe('HW08 aggregation dashboard client', () => {
  test('loads statistics for anonymous users', async () => {
    await mount(false)
    await loadStats()

    const { url, options } = lastRequest()

    expect(url.pathname).toBe(ROUTE + '/stats')
    expect(url.search).toBe('')
    expect(options.method).toBe('GET')
    expect(options.credentials).toBe('same-origin')
    expect(get('db-execute').disabled).toBe(true)
  })

  test('renders all four aggregation metrics', async () => {
    await mount()
    await loadStats()

    expect(get('db-stats-total').textContent).toBe('6')
    expect(get('db-stats-authors').textContent).toBe('3')
    expect(get('db-stats-categories').textContent).toBe('2')
    expect(get('db-stats-average').textContent).toBe('3')

    expect(get('db-stats-status').textContent)
      .toBe('Aggregation completed successfully.')
  })

  test('renders category labels and article counts', async () => {
    await mount()
    await loadStats()

    const list = get('db-category-list')

    expect(list.hidden).toBe(false)
    expect(list.children).toHaveLength(2)

    expect(list.children[0].textContent).toContain('Backend')
    expect(list.children[0].textContent).toContain('4')
    expect(list.children[1].textContent).toContain('Database')
    expect(list.children[1].textContent).toContain('2')

    expect(get('db-stats-empty').hidden).toBe(true)
  })

  test('renders accessible category progress indicators', async () => {
    await mount()
    await loadStats()

    const meters = get('db-category-list')
      .querySelectorAll('progress')

    expect(meters).toHaveLength(2)

    expect(meters[0].max).toBe(6)
    expect(meters[0].value).toBe(4)

    expect(meters[0].getAttribute('aria-label'))
      .toBe('Backend: 4 of 6 articles')

    expect(meters[1].max).toBe(6)
    expect(meters[1].value).toBe(2)
  })

  test('sends only supported aggregation filters', async () => {
    await mount()

    setValue('db-query-title-input', ' Express.js ')
    setValue('db-query-category', ' Backend ')
    setValue('db-query-author', ' Alice ')
    setValue('db-projection', 'title,-_id')
    setValue('db-sort', 'author')
    setValue('db-order', 'desc')
    setValue('db-limit', 100)
    setValue('db-skip', 20)

    await loadStats()

    expect(Object.fromEntries(lastRequest().url.searchParams))
      .toEqual({
        title: 'Express.js',
        category: 'Backend',
        author: 'Alice'
      })
  })

  test('ignores whitespace-only filter values', async () => {
    await mount()

    setValue('db-query-title-input', '   ')
    setValue('db-query-category', '   ')
    setValue('db-query-author', '   ')

    await loadStats()

    expect(lastRequest().url.search).toBe('')
  })

  test('renders zero statistics for an empty result', async () => {
    await mount()

    await loadStats(
      httpResponse(200, emptyStatistics())
    )

    for (const id of [
      'db-stats-total',
      'db-stats-authors',
      'db-stats-categories',
      'db-stats-average'
    ]) {
      expect(get(id).textContent).toBe('0')
    }

    expect(get('db-stats-status').textContent)
      .toBe('No articles match the current filters.')

    expect(get('db-category-list').hidden).toBe(true)

    expect(get('db-stats-empty').textContent)
      .toBe('No matching categories.')
  })

  test('handles articles without valid grouping values', async () => {
    await mount()

    await loadStats(httpResponse(200, {
      ...emptyStatistics(),
      totalArticles: 3
    }))

    expect(get('db-stats-total').textContent).toBe('3')
    expect(get('db-stats-authors').textContent).toBe('0')
    expect(get('db-stats-categories').textContent).toBe('0')
    expect(get('db-stats-average').textContent).toBe('0')

    expect(get('db-category-list').hidden).toBe(true)
  })

  test('formats fractional averages to two decimal places', async () => {
    await mount()

    await loadStats(httpResponse(200, {
      totalArticles: 5,
      uniqueAuthors: 3,
      uniqueCategories: 3,
      averageArticlesPerCategory: 5 / 3,
      categories: [
        { category: 'Backend', count: 2 },
        { category: 'Database', count: 2 },
        { category: 'Security', count: 1 }
      ]
    }))

    expect(get('db-stats-average').textContent)
      .toBe('1.67')
  })

  test('formats large statistics with digit grouping', async () => {
    await mount()

    await loadStats(httpResponse(200, {
      totalArticles: 1250,
      uniqueAuthors: 24,
      uniqueCategories: 2,
      averageArticlesPerCategory: 625,
      categories: [
        { category: 'Backend', count: 1000 },
        { category: 'Database', count: 250 }
      ]
    }))

    expect(get('db-stats-total').textContent).toBe('1,250')

    expect(get('db-category-list').children[0].textContent)
      .toContain('1,000')
  })

  test('preserves global statistics with top 20 categories', async () => {
    await mount()

    await loadStats(httpResponse(200, {
      totalArticles: 50,
      uniqueAuthors: 10,
      uniqueCategories: 25,
      averageArticlesPerCategory: 2,
      categories: Array.from(
        { length: 20 },
        (_, index) => ({
          category: `Category ${index + 1}`,
          count: 2
        })
      )
    }))

    expect(get('db-stats-categories').textContent).toBe('25')
    expect(get('db-stats-total').textContent).toBe('50')
    expect(get('db-category-list').children).toHaveLength(20)
  })

  test('replaces previous category results instead of appending', async () => {
    await mount()
    await loadStats()

    await loadStats(httpResponse(200, {
      totalArticles: 1,
      uniqueAuthors: 1,
      uniqueCategories: 1,
      averageArticlesPerCategory: 1,
      categories: [
        { category: 'Security', count: 1 }
      ]
    }))

    const list = get('db-category-list')

    expect(list.children).toHaveLength(1)
    expect(list.textContent).toContain('Security')
    expect(list.textContent).not.toContain('Backend')
    expect(get('db-stats-total').textContent).toBe('1')
  })

  test('renders category labels as text without HTML execution', async () => {
    await mount()

    const unsafe = '<img src=x onerror=alert(1)>'

    await loadStats(httpResponse(200, {
      totalArticles: 1,
      uniqueAuthors: 1,
      uniqueCategories: 1,
      averageArticlesPerCategory: 1,
      categories: [
        { category: unsafe, count: 1 }
      ]
    }))

    const list = get('db-category-list')

    expect(list.textContent).toContain(unsafe)
    expect(list.querySelector('img')).toBeNull()
  })

  test('displays the aggregation request in the HTTP inspector', async () => {
    await mount()
    await loadStats()

    expect(get('db-request').textContent)
      .toBe('GET /articles/database/stats')

    expect(get('db-response').textContent)
      .toContain('HTTP 200')

    expect(get('db-response').textContent)
      .toContain('"totalArticles": 6')
  })
})

describe('HW08 aggregation response validation', () => {
  test.each([
    null,
    {},
    'Invalid JSON response',
    sampleStatistics({ totalArticles: -1 }),
    sampleStatistics({ totalArticles: 1.5 }),
    sampleStatistics({ totalArticles: '6' }),
    sampleStatistics({ uniqueAuthors: -1 }),
    sampleStatistics({ uniqueAuthors: 7 }),
    sampleStatistics({ uniqueCategories: -1 }),
    sampleStatistics({ uniqueCategories: 7 }),
    sampleStatistics({ averageArticlesPerCategory: -1 }),
    sampleStatistics({ averageArticlesPerCategory: null }),
    sampleStatistics({ averageArticlesPerCategory: '3' }),
    sampleStatistics({ averageArticlesPerCategory: 7 }),
    sampleStatistics({ averageArticlesPerCategory: 0.5 }),
    sampleStatistics({ categories: null }),
    sampleStatistics({ categories: [] }),
    sampleStatistics({ categories: [null, null] })
  ])('rejects invalid statistics response %#', async body => {
    await mount()

    await loadStats(httpResponse(200, body))

    expectEmptyKpis()

    expect(get('db-stats-status').textContent)
      .toBe('Invalid aggregation response.')

    expect(get('db-load-stats').disabled).toBe(false)
  })

  test('rejects a nonzero average without categories', async () => {
    await mount()

    await loadStats(httpResponse(200, {
      ...emptyStatistics(),
      totalArticles: 3,
      averageArticlesPerCategory: 1
    }))

    expectEmptyKpis()

    expect(get('db-stats-status').textContent)
      .toBe('Invalid aggregation response.')
  })

  test.each([
    { category: '', count: 4 },
    { category: '   ', count: 4 },
    { category: null, count: 4 },
    { category: 123, count: 4 },
    { category: 'Backend', count: 0 },
    { category: 'Backend', count: -1 },
    { category: 'Backend', count: 1.5 },
    { category: 'Backend', count: '4' }
  ])('rejects invalid category record %#', async record => {
    await mount()

    await loadStats(httpResponse(200, sampleStatistics({
      categories: [
        record,
        { category: 'Database', count: 2 }
      ]
    })))

    expectEmptyKpis()

    expect(get('db-stats-status').textContent)
      .toBe('Invalid aggregation response.')
  })

  test('rejects duplicate category labels', async () => {
    await mount()

    await loadStats(httpResponse(200, sampleStatistics({
      categories: [
        { category: 'Backend', count: 4 },
        { category: 'Backend', count: 2 }
      ]
    })))

    expectEmptyKpis()

    expect(get('db-stats-status').textContent)
      .toBe('Invalid aggregation response.')
  })

  test('rejects category counts in ascending order', async () => {
    await mount()

    await loadStats(httpResponse(200, sampleStatistics({
      categories: [
        { category: 'Database', count: 2 },
        { category: 'Backend', count: 4 }
      ]
    })))

    expectEmptyKpis()
  })

  test('rejects category counts exceeding the total', async () => {
    await mount()

    await loadStats(httpResponse(200, sampleStatistics({
      categories: [
        { category: 'Backend', count: 5 },
        { category: 'Database', count: 2 }
      ]
    })))

    expectEmptyKpis()
  })

  test('rejects a breakdown exceeding 20 categories', async () => {
    await mount()

    await loadStats(httpResponse(200, {
      totalArticles: 21,
      uniqueAuthors: 1,
      uniqueCategories: 21,
      averageArticlesPerCategory: 1,
      categories: Array.from(
        { length: 21 },
        (_, index) => ({
          category: `Category ${index + 1}`,
          count: 1
        })
      )
    }))

    expectEmptyKpis()
  })
})

describe('HW08 aggregation errors and request lifecycle', () => {
  test.each([400, 503])(
    'handles HTTP %s without showing stale statistics',
    async status => {
      await mount()
      await loadStats()

      await loadStats(httpResponse(status, {
        error: 'Request failed'
      }))

      expectEmptyKpis()

      expect(get('db-stats-status').textContent)
        .toContain('Could not calculate statistics')

      expect(get('db-response').textContent)
        .toContain('HTTP ' + status)

      expect(get('db-load-stats').disabled).toBe(false)
    }
  )

  test('recovers after an aggregation network failure', async () => {
    await mount()
    await loadStats()

    fetchMock.mockRejectedValueOnce(
      new Error('Network unavailable')
    )

    get('db-load-stats').click()

    await waitForIdle()

    expectEmptyKpis()
    expect(get('db-load-stats').disabled).toBe(false)

    await loadStats()

    expect(get('db-stats-total').textContent).toBe('6')
  })

  test('blocks competing operations while loading statistics', async () => {
    await mount(true)

    let finish

    fetchMock.mockImplementationOnce(() =>
      new Promise(resolve => {
        finish = resolve
      })
    )

    get('db-load-stats').click()

    expect(get('db-load-stats').disabled).toBe(true)
    expect(get('db-stream').disabled).toBe(true)
    expect(get('db-query-fields').disabled).toBe(true)
    expect(get('db-cursor-fields').disabled).toBe(true)
    expect(get('db-execute').disabled).toBe(true)

    expect(get('db-stats-status').textContent)
      .toBe('Calculating collection statistics...')

    get('db-load-stats').click()
    get('db-stream').click()

    submit('db-cursor-form')
    submit('db-query-form')
    submit('db-operation-form')

    expect(fetchMock).toHaveBeenCalledTimes(2)

    finish(httpResponse(200, sampleStatistics()))

    await waitForIdle()

    expect(get('db-stats-total').textContent).toBe('6')
    expect(get('db-load-stats').disabled).toBe(false)
    expect(get('db-execute').disabled).toBe(false)
  })
})

async function prepareReadResults() {
  await loadStats()

  setValue('db-skip', 20)

  await loadPage(pageResponse(20, 20))

  await runStream(ndjsonResponse([
    '{"title":"Previous stream document"}\n'
  ]))

  expect(get('db-stats-total').textContent).toBe('6')
  expect(get('db-prev-page').disabled).toBe(false)
  expect(get('db-next-page').disabled).toBe(false)
  expect(get('db-stream-count').textContent).toBe('1')
}

function expectInvalidatedReadResults() {
  expectEmptyKpis()

  expect(get('db-stats-status').textContent)
    .toContain('Database may have changed')

  expect(get('db-skip').value).toBe('0')
  expect(get('db-prev-page').disabled).toBe(true)
  expect(get('db-next-page').disabled).toBe(true)

  expect(get('db-cursor-status').textContent)
    .toContain('Database may have changed')

  expect(get('db-stream-count').textContent).toBe('0')
  expect(get('db-preview-count').textContent).toBe('0')

  expect(get('db-stream-output').textContent)
    .toBe('Database may have changed. Run a new stream.')
}

describe('HW08 cross-component state management', () => {
  test.each([
    ['db-query-title-input', 'Express.js'],
    ['db-query-category', 'Backend'],
    ['db-query-author', 'Alice']
  ])('invalidates statistics when %s changes', async (id, value) => {
    await mount()
    await loadStats()

    setValue(id, value)

    expectEmptyKpis()

    expect(get('db-stats-status').textContent)
      .toBe('Filters changed. Run aggregation again.')
  })

  test.each([
    ['db-projection', 'title,-_id'],
    ['db-sort', 'title'],
    ['db-order', 'desc'],
    ['db-limit', '100'],
    ['db-skip', '20']
  ])('preserves statistics when %s changes', async (id, value) => {
    await mount()
    await loadStats()

    setValue(id, value)

    expect(get('db-stats-total').textContent).toBe('6')
    expect(get('db-category-list').hidden).toBe(false)
    expect(get('db-category-list').children).toHaveLength(2)
  })

  test('invalidates statistics when filters are cleared', async () => {
    await mount()

    setValue('db-query-author', 'Alice')

    await loadStats()

    get('db-query-form').reset()

    expectEmptyKpis()

    expect(get('db-stats-status').textContent)
      .toBe('Filters cleared. Run aggregation again.')
  })

  test('preserves statistics after successful pagination', async () => {
    await mount()
    await loadStats()
    await loadPage()

    expect(get('db-stats-total').textContent).toBe('6')
    expect(get('db-category-list').children).toHaveLength(2)
  })

  test('preserves statistics after successful streaming', async () => {
    await mount()
    await loadStats()

    await runStream(ndjsonResponse([
      '{"title":"Example"}\n'
    ]))

    expect(get('db-stats-total').textContent).toBe('6')
    expectStreamCompleted(1)
  })

  test.each([
    201,
    503
  ])('invalidates read results after write HTTP %s', async status => {
    await mount(true)
    await prepareReadResults()

    fetchMock.mockResolvedValueOnce(
      httpResponse(status, {
        acknowledged: status === 201
      })
    )

    submit('db-operation-form')

    await waitForIdle()

    expectInvalidatedReadResults()
  })

  test('invalidates read results after a write network failure', async () => {
    await mount(true)
    await prepareReadResults()

    fetchMock.mockRejectedValueOnce(
      new Error('Connection lost')
    )

    submit('db-operation-form')

    await waitForIdle()

    expectInvalidatedReadResults()
  })

  test('invalidates results after a partial write warning', async () => {
    await mount(true)
    await prepareReadResults()

    fetchMock.mockResolvedValueOnce(
      httpResponse(409, {
        error: 'Batch conflict',
        warning: 'Some documents may have been inserted.'
      })
    )

    submit('db-operation-form')

    await waitForIdle()

    expectInvalidatedReadResults()
  })

  test.each([
    400,
    401,
    403,
    409
  ])('preserves read results after rejected write HTTP %s', async status => {
    await mount(true)
    await prepareReadResults()

    fetchMock.mockResolvedValueOnce(
      httpResponse(status, {
        error: 'Write rejected'
      })
    )

    submit('db-operation-form')

    await waitForIdle()

    expect(get('db-stats-total').textContent).toBe('6')
    expect(get('db-category-list').children).toHaveLength(2)

    expect(get('db-skip').value).toBe('20')
    expect(get('db-prev-page').disabled).toBe(false)
    expect(get('db-next-page').disabled).toBe(false)

    expect(get('db-stream-count').textContent).toBe('1')

    expect(get('db-stream-output').textContent)
      .toContain('Previous stream document')
  })

  test('restores fresh statistics after successful write invalidation', async () => {
    await mount(true)
    await prepareReadResults()

    fetchMock.mockResolvedValueOnce(
      httpResponse(201, { acknowledged: true })
    )

    submit('db-operation-form')

    await waitForIdle()

    expectInvalidatedReadResults()

    await loadStats(httpResponse(200, {
      totalArticles: 7,
      uniqueAuthors: 3,
      uniqueCategories: 2,
      averageArticlesPerCategory: 3.5,
      categories: [
        { category: 'Backend', count: 5 },
        { category: 'Database', count: 2 }
      ]
    }))

    expect(get('db-stats-total').textContent).toBe('7')
    expect(get('db-stats-average').textContent).toBe('3.5')
    expect(get('db-category-list').hidden).toBe(false)
  })
})

describe('HW08 final streaming and aggregation hardening', () => {
  test('does not count documents exceeding the requested limit', async () => {
    await mount()

    setValue('db-limit', 1)

    await runStream(ndjsonResponse([
      '{"title":"Valid document"}\n',
      '{"title":"Unexpected document"}\n'
    ]))

    expectStreamInterrupted()

    expect(get('db-stream-count').textContent).toBe('1')
    expect(get('db-preview-count').textContent).toBe('1')

    expect(get('db-stream-output').textContent)
      .not.toContain('Unexpected document')
  })

  test('recovers controls even if releasing the reader throws', async () => {
    await mount(true)

    const releaseLock = vi.fn(() => {
      throw new Error('Reader release failed')
    })

    const reader = {
      read: vi.fn().mockResolvedValue({ done: true }),
      cancel: vi.fn().mockResolvedValue(undefined),
      releaseLock
    }

    await runStream({
      status: 200,
      ok: true,
      headers: {
        get: () => 'application/x-ndjson'
      },
      body: {
        getReader: () => reader
      }
    })

    expect(releaseLock).toHaveBeenCalledTimes(1)
    expectStreamCompleted(0)
    expect(get('db-execute').disabled).toBe(false)

    await runStream(ndjsonResponse([
      '{"title":"Recovered stream"}\n'
    ]))

    expectStreamCompleted(1)
  })

  test('rejects an inconsistent average for a complete category breakdown', async () => {
    await mount()

    await loadStats(httpResponse(200, sampleStatistics({
      averageArticlesPerCategory: 2
    })))

    expectEmptyKpis()

    expect(get('db-stats-status').textContent)
      .toBe('Invalid aggregation response.')
  })

  test('calculates consistency using articles with valid categories', async () => {
    await mount()

    await loadStats(httpResponse(200, {
      totalArticles: 10,
      uniqueAuthors: 3,
      uniqueCategories: 2,
      averageArticlesPerCategory: 3,
      categories: [
        { category: 'Backend', count: 4 },
        { category: 'Database', count: 2 }
      ]
    }))

    expect(get('db-stats-total').textContent).toBe('10')
    expect(get('db-stats-average').textContent).toBe('3')

    expect(get('db-stats-status').textContent)
      .toBe('Aggregation completed successfully.')
  })
})

describe('HW08 Teacher-AI state hardening', () => {
  test.each([
    ['db-query-title-input', 'Express.js'],
    ['db-query-category', 'Backend'],
    ['db-query-author', 'Alice'],
    ['db-projection', 'title,-_id'],
    ['db-sort', 'title'],
    ['db-order', 'desc'],
    ['db-limit', '100']
  ])('invalidates stream preview when %s changes', async (id, value) => {
    await mount()

    await runStream(ndjsonResponse([
      '{"title":"Previous document"}\n'
    ]))

    expectStreamCompleted(1)

    setValue(id, value)

    expect(get('db-stream-count').textContent).toBe('0')
    expect(get('db-preview-count').textContent).toBe('0')

    expect(get('db-stream-output').textContent)
      .toBe('Read options changed. Run a new stream.')

    expect(get('db-cursor-status').textContent)
      .toBe('Read options changed. Load a new page or stream.')

    expect(get('db-prev-page').disabled).toBe(true)
    expect(get('db-next-page').disabled).toBe(true)
  })

  test('clears the previous stream when query filters are reset', async () => {
    await mount()

    setValue('db-query-author', 'Alice')

    await runStream(ndjsonResponse([
      '{"title":"Filtered document"}\n'
    ]))

    get('db-query-form').reset()

    expect(get('db-stream-count').textContent).toBe('0')
    expect(get('db-preview-count').textContent).toBe('0')

    expect(get('db-stream-output').textContent)
      .toBe('Read options changed. Run a new stream.')

    expect(get('db-query-author').value).toBe('')
  })

  test('preserves stream and statistics when only skip changes', async () => {
    await mount()

    await prepareReadResults()

    setValue('db-skip', 40)

    expect(get('db-stream-count').textContent).toBe('1')
    expect(get('db-preview-count').textContent).toBe('1')

    expect(get('db-stream-output').textContent)
      .toContain('Previous stream document')

    expect(get('db-stats-total').textContent).toBe('6')

    expect(get('db-cursor-status').textContent)
      .toBe('Offset changed. Load a new page.')

    expect(get('db-prev-page').disabled).toBe(true)
    expect(get('db-next-page').disabled).toBe(true)
  })

  test('replaces stale pagination status when skip changes', async () => {
    await mount()

    await loadPage()

    expect(get('db-cursor-status').textContent)
      .toBe('Showing documents 1–20.')

    setValue('db-skip', 40)

    expect(get('db-cursor-status').textContent)
      .toBe('Offset changed. Load a new page.')

    await loadPage(pageResponse(40, 20))

    expect(get('db-cursor-status').textContent)
      .toBe('Showing documents 41–60.')
  })

  test('invalidates read results after a partial bulk update conflict', async () => {
    await mount(true)

    await prepareReadResults()

    get('db-operation').value = 'updateMany'

    get('db-operation').dispatchEvent(
      new dom.window.Event('change', { bubbles: true })
    )

    const warning =
      'Some documents may have been updated. Check the database before retrying.'

    fetchMock.mockResolvedValueOnce(
      httpResponse(409, {
        error: 'Duplicate document conflict',
        warning
      })
    )

    submit('db-operation-form')

    await waitForIdle()

    expect(lastRequest().url.pathname)
      .toBe(ROUTE + '/many')

    expect(lastRequest().options.method).toBe('PATCH')

    expectInvalidatedReadResults()

    expect(get('db-feedback').textContent).toBe(warning)
  })
})
