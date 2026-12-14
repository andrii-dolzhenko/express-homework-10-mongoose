// HW08 MongoDB workspace. All writes require a Passport session.
(() => {
  'use strict'

  const root = document.querySelector('#database-workspace')
  if (!root) return

  const ROUTE = '/articles/database'
  const get = id => document.getElementById(id)

  const queryForm = get('db-query-form')
  const operationForm = get('db-operation-form')
  const queryFields = get('db-query-fields')
  const operationFields = get('db-operation-fields')
  const operation = get('db-operation')
  const idInput = get('db-document-id')
  const payload = get('db-payload')
  const executeButton = get('db-execute')
  const authButton = get('db-check-auth')
  const authStatus = get('db-auth-status')
  const feedback = get('db-feedback')

  let authenticated = false
  let busy = false
  let currentPage = null
  let streamController = null

  const STREAM_PREVIEW_LIMIT = 20
  const STREAM_LINE_LIMIT = 65536
  const STREAM_DOCUMENT_LIMIT = 10000

  const streamButton = get('db-stream')
  const cancelStreamButton = get('db-cancel-stream')
  const streamOutput = get('db-stream-output')
  const streamCount = get('db-stream-count')
  const previewCount = get('db-preview-count')

  const cursorForm = get('db-cursor-form')
  const cursorFields = get('db-cursor-fields')
  const cursorStatus = get('db-cursor-status')
  const statsButton = get('db-load-stats')
  const previousButton = get('db-prev-page')
  const nextButton = get('db-next-page')

  const PAGE_LIMIT = 100
  const MAX_SKIP = 10000

  const article = {
    title: 'CRUD example',
    description: 'Example MongoDB document.',
    category: 'Temporary',
    author: 'HW09 Workspace'
  }

  const operations = {
    insertOne: {
      method: 'POST',
      example: article
    },
    insertMany: {
      method: 'POST',
      suffix: '/many',
      example: [
        article,
        { ...article, title: 'Second CRUD example' }
      ]
    },
    updateOne: {
      method: 'PATCH',
      needsId: true,
      example: { title: 'Updated CRUD example' }
    },
    updateMany: {
      method: 'PATCH',
      suffix: '/many',
      confirm: true,
      example: {
        filter: { category: 'Temporary', author: 'HW09 Workspace' },
        update: { category: 'Updated' }
      }
    },
    replaceOne: {
      method: 'PUT',
      needsId: true,
      confirm: true,
      example: {
        ...article,
        title: 'Replacement example'
      }
    },
    deleteOne: {
      method: 'DELETE',
      needsId: true,
      confirm: true
    },
    deleteMany: {
      method: 'DELETE',
      suffix: '/many',
      confirm: true,
      example: {
        filter: { category: 'Temporary', author: 'HW09 Workspace' }
      }
    }
  }

  function updateControls() {
    queryFields.disabled = busy
    operationFields.disabled = busy
    executeButton.disabled = busy || !authenticated
    authButton.disabled = busy
    cursorFields.disabled = busy
    streamButton.disabled = busy
    statsButton.disabled = busy
    cancelStreamButton.disabled = !streamController ||
      streamController.signal.aborted

    previousButton.disabled = busy ||
      !currentPage || currentPage.skip === 0

    nextButton.disabled = busy ||
      !currentPage ||
      currentPage.count < currentPage.limit ||
      currentPage.skip + currentPage.limit > MAX_SKIP
  }

  function setBusy(value) {
    busy = value
    root.setAttribute('aria-busy', String(value))
    updateControls()
  }

  function loadExample() {
    const config = operations[operation.value]
    const hasBody = config.example !== undefined

    get('db-id-group').hidden = !config.needsId
    idInput.disabled = !config.needsId
    idInput.required = Boolean(config.needsId)

    get('db-payload-group').hidden = !hasBody
    payload.disabled = !hasBody
    payload.required = hasBody
    payload.value = hasBody
      ? JSON.stringify(config.example, null, 2)
      : ''

    get('db-operation-hint').textContent = config.confirm
      ? 'Review the request carefully. Confirmation is required.'
      : 'Review the example and edit the values before execution.'
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(options.headers || {})
      }
    })

    const raw = await response.text()
    let body = null

    if (raw) {
      try {
        body = JSON.parse(raw)
      } catch {
        body = raw
      }
    }

    return { status: response.status, ok: response.ok, body }
  }

  function updateAuth(user) {
    authenticated = Boolean(user)

    authStatus.textContent = authenticated
      ? 'Signed in: ' + user.email
      : 'Not signed in. Queries are public; writes require authentication.'

    updateControls()
  }

  async function checkAuth() {
    if (busy) return
    setBusy(true)

    try {
      const result = await api('/auth/me')
      updateAuth(result.ok ? result.body?.user : null)
    } catch {
      updateAuth(null)
      authStatus.textContent = 'Cannot verify session. Check the local Express server.'
    } finally {
      setBusy(false)
    }
  }

  async function execute(method, path, body) {
    setBusy(true)

    const requestText = method + ' ' + path +
      (body === undefined ? '' : '\n\n' + JSON.stringify(body, null, 2))

    get('db-request').textContent = requestText
    get('db-response').textContent = 'Waiting for server...'
    feedback.textContent = 'Request in progress...'

    try {
      const options = { method }

      if (method !== 'GET') {
        options.headers = {
          'Content-Type': 'application/json',
          'X-Database-Request': 'true'
        }
      }

      if (body !== undefined) {
        options.body = JSON.stringify(body)
      }

      const result = await api(path, options)

      if (method !== 'GET' &&
          (result.ok || result.status >= 500 || result.body?.warning)) {
        invalidateReadResults()
      }

      get('db-response').textContent =
        'HTTP ' + result.status + '\n\n' +
        JSON.stringify(result.body, null, 2)

      if (result.status === 401) {
        updateAuth(null)

        authStatus.textContent =
          'Session expired. Please sign in again.'

        feedback.textContent =
          'Session expired. Sign in again before executing a write operation.'

        return
      }

      feedback.textContent = result.ok
        ? method === 'GET'
          ? 'Query completed.'
          : 'Write completed. Refresh the document cards to see changes.'
        : result.body?.warning
          || (method !== 'GET' && result.status >= 500
            ? 'Write outcome may be uncertain. Check the database before retrying.'
            : 'Request failed. Review the HTTP response before retrying.')

      return result
    } catch {
      get('db-response').textContent = 'Server unavailable.'

      if (method !== 'GET') {
        invalidateReadResults()
      }

      if (!navigator.onLine) {
        feedback.textContent = method === 'GET'
          ? 'You are offline. Reconnect before running another query.'
          : 'Connection lost. Check the database before retrying the write.'

        return
      }
      feedback.textContent = method === 'GET'
        ? 'Could not complete the query.'
        : 'Write outcome unknown. Refresh the database before retrying.'
    } finally {
      setBusy(false)
    }
  }

  function buildQueryParameters(includeProjection = true) {
    const parameters = new URLSearchParams()

    const inputs = {
      title: 'db-query-title-input',
      category: 'db-query-category',
      author: 'db-query-author'
    }

    if (includeProjection) {
      inputs.fields = 'db-projection'
    }

    for (const [name, id] of Object.entries(inputs)) {
      const value = get(id).value.trim()
      if (value) parameters.set(name, value)
    }

    return parameters
  }

  function buildReadPath(endpoint, parameters) {
    const query = parameters.toString()

    return ROUTE + endpoint + (query ? '?' + query : '')
  }

  function readInteger(id, min, max) {
    const value = get(id).value

    if (!/^(0|[1-9][0-9]*)$/.test(value)) {
      return null
    }

    const number = Number(value)

    return Number.isSafeInteger(number) &&
      number >= min && number <= max
      ? number
      : null
  }

  function buildAdvancedParameters(paginated) {
    const limit = readInteger(
      'db-limit',
      1,
      paginated ? PAGE_LIMIT : 10000
    )

    if (limit === null) {
      cursorStatus.textContent = paginated
        ? 'Pagination limit must be an integer from 1 to 100.'
        : 'Streaming limit must be an integer from 1 to 10000.'

      return null
    }

    const sort = get('db-sort').value
    const order = get('db-order').value

    if (!['_id', 'title', 'category', 'author'].includes(sort) ||
        !['asc', 'desc'].includes(order)) {
      cursorStatus.textContent = 'Invalid sorting options.'
      return null
    }

    const parameters = buildQueryParameters()

    parameters.set('sort', sort)
    parameters.set('order', order)
    parameters.set('limit', String(limit))

    if (paginated) {
      const skip = readInteger('db-skip', 0, MAX_SKIP)

      if (skip === null) {
        cursorStatus.textContent =
          'Skip must be an integer from 0 to 10000.'

        return null
      }

      parameters.set('skip', String(skip))
    }

    return parameters
  }

  function resetPagination() {
    currentPage = null
    updateControls()
  }

  async function loadPage(targetSkip) {
    if (busy) return

    if (targetSkip !== undefined) {
      get('db-skip').value = String(targetSkip)
    }

    if (!queryForm.reportValidity() ||
        !cursorForm.reportValidity()) {
      return
    }

    const parameters = buildAdvancedParameters(true)

    if (!parameters) return

    resetPagination()

    cursorStatus.textContent = 'Loading page...'

    const result = await execute(
      'GET',
      buildReadPath('/paginated', parameters)
    )

    if (!result?.ok) {
      cursorStatus.textContent =
        'Could not load the page. Review the HTTP inspector.'
      return
    }

    const body = result.body

    const expectedSkip = Number(parameters.get('skip'))
    const expectedLimit = Number(parameters.get('limit'))

    if (!body ||
        !Array.isArray(body.documents) ||
        !Number.isSafeInteger(body.count) ||
        body.count !== body.documents.length ||
        body.count > expectedLimit ||
        body.skip !== expectedSkip ||
        body.limit !== expectedLimit) {
      cursorStatus.textContent = 'Invalid pagination response.'
      return
    }

    currentPage = {
      count: body.count,
      skip: body.skip,
      limit: body.limit
    }

    cursorStatus.textContent = body.count === 0
      ? 'No documents found at this offset.'
      : `Showing documents ${body.skip + 1}–${body.skip + body.count}.`

    updateControls()
  }

  const statsStatus = get('db-stats-status')
  const statsEmpty = get('db-stats-empty')
  const categoryList = get('db-category-list')

  const statsFields = {
    totalArticles: 'db-stats-total',
    uniqueAuthors: 'db-stats-authors',
    uniqueCategories: 'db-stats-categories',
    averageArticlesPerCategory: 'db-stats-average'
  }

  function resetStatistics(message) {
    for (const id of Object.values(statsFields)) {
      get(id).textContent = '—'
    }

    categoryList.replaceChildren()
    categoryList.hidden = true

    statsEmpty.hidden = false
    statsEmpty.textContent = message
    statsStatus.textContent = message
  }

  function invalidateReadResults() {
    resetStatistics(
      'Database may have changed. Run aggregation again.'
    )

    get('db-skip').value = '0'
    resetPagination()

    streamCount.textContent = '0'
    previewCount.textContent = '0'
    streamOutput.textContent =
      'Database may have changed. Run a new stream.'

    cursorStatus.textContent =
      'Database may have changed. Load a new page or stream.'
  }

  function isValidCount(value) {
    return Number.isSafeInteger(value) && value >= 0
  }

  function isValidStatistics(body) {
    if (!body ||
        !isValidCount(body.totalArticles) ||
        !isValidCount(body.uniqueAuthors) ||
        !isValidCount(body.uniqueCategories) ||
        !Number.isFinite(body.averageArticlesPerCategory) ||
        body.averageArticlesPerCategory < 0 ||
        !Array.isArray(body.categories)) {
      return false
    }

    if (body.uniqueAuthors > body.totalArticles ||
        body.uniqueCategories > body.totalArticles ||
        body.categories.length !== Math.min(body.uniqueCategories, 20) ||
        body.averageArticlesPerCategory > body.totalArticles) {
      return false
    }

    if (body.uniqueCategories === 0 &&
        body.averageArticlesPerCategory !== 0) {
      return false
    }

    if (body.uniqueCategories > 0 &&
        body.averageArticlesPerCategory < 1) {
      return false
    }

    const seen = new Set()
    let categoryTotal = 0
    let previousCount = Infinity

    for (const item of body.categories) {
      if (!item ||
          typeof item.category !== 'string' ||
          !item.category.trim() ||
          !isValidCount(item.count) ||
          item.count === 0 ||
          item.count > previousCount ||
          seen.has(item.category)) {
        return false
      }

      seen.add(item.category)
      categoryTotal += item.count
      previousCount = item.count

      if (categoryTotal > body.totalArticles) {
        return false
      }
    }

    if (body.uniqueCategories > 0 &&
        body.uniqueCategories <= 20) {
      const expectedAverage =
        categoryTotal / body.uniqueCategories

      const tolerance =
        Number.EPSILON * Math.max(1, expectedAverage) * 4

      if (Math.abs(
        body.averageArticlesPerCategory - expectedAverage
      ) > tolerance) {
        return false
      }
    }

    return true
  }

  function formatStatistic(value, average = false) {
    return new Intl.NumberFormat('en-US', {
      maximumFractionDigits: average ? 2 : 0
    }).format(value)
  }

  function renderStatistics(body) {
    for (const [field, id] of Object.entries(statsFields)) {
      get(id).textContent = formatStatistic(
        body[field],
        field === 'averageArticlesPerCategory'
      )
    }

    categoryList.replaceChildren()

    if (body.categories.length === 0) {
      categoryList.hidden = true
      statsEmpty.hidden = false
      statsEmpty.textContent = 'No matching categories.'
      return
    }

    const fragment = document.createDocumentFragment()

    for (const item of body.categories) {
      const row = document.createElement('li')
      row.className = 'db-category-row'

      const meta = document.createElement('div')
      meta.className = 'db-category-meta'

      const name = document.createElement('span')
      name.textContent = item.category

      const count = document.createElement('strong')
      count.textContent = formatStatistic(item.count)

      const meter = document.createElement('progress')
      meter.className = 'db-category-meter'
      meter.max = body.totalArticles
      meter.value = item.count
      meter.setAttribute(
        'aria-label',
        item.category + ': ' + item.count +
        ' of ' + body.totalArticles + ' articles'
      )

      meta.append(name, count)
      row.append(meta, meter)
      fragment.append(row)
    }

    categoryList.append(fragment)
    categoryList.hidden = false
    statsEmpty.hidden = true
  }

  async function loadStatistics() {
    if (busy || !queryForm.reportValidity()) return

    resetStatistics('Calculating collection statistics...')

    const result = await execute(
      'GET',
      buildReadPath('/stats', buildQueryParameters(false))
    )

    if (!result?.ok) {
      resetStatistics(
        'Could not calculate statistics. Review the HTTP inspector.'
      )
      return
    }

    if (!isValidStatistics(result.body)) {
      resetStatistics('Invalid aggregation response.')
      return
    }

    renderStatistics(result.body)

    statsStatus.textContent = result.body.totalArticles === 0
      ? 'No articles match the current filters.'
      : 'Aggregation completed successfully.'
  }

  statsButton.addEventListener('click', loadStatistics)

  queryForm.addEventListener('input', event => {
    if (event.target.id !== 'db-projection') {
      resetStatistics('Filters changed. Run aggregation again.')
    }
  })

  queryForm.addEventListener('reset', () => {
    resetStatistics('Filters cleared. Run aggregation again.')
  })

  async function streamDocuments() {
    if (busy || !queryForm.reportValidity()) return

    const parameters = buildAdvancedParameters(false)

    if (!parameters) return

    const path = buildReadPath('/cursor', parameters)
    const controller = new AbortController()
    const expectedLimit = Number(parameters.get('limit'))

    let reader
    let completed = false
    let count = 0
    let buffer = ''

    const preview = []

    streamController = controller
    setBusy(true)

    streamCount.textContent = '0'
    previewCount.textContent = '0'
    streamOutput.textContent = 'Waiting for documents...'

    get('db-request').textContent = 'GET ' + path
    get('db-response').textContent = 'Waiting for server...'

    feedback.textContent = 'Streaming request in progress...'
    cursorStatus.textContent = 'Opening MongoDB cursor...'

    function updatePreview() {
      streamCount.textContent = String(count)
      previewCount.textContent = String(preview.length)

      streamOutput.textContent = preview.length
        ? preview.join('\n')
        : 'No documents received.'
    }

    function consumeLine(raw) {
      if (raw.length > STREAM_LINE_LIMIT) {
        throw new Error('NDJSON line exceeds preview safety limit')
      }

      const line = raw.trim()

      if (!line) return

      const document = JSON.parse(line)

      if (!document ||
          typeof document !== 'object' ||
          Array.isArray(document)) {
        throw new Error('Invalid NDJSON document')
      }

      if (count >= expectedLimit ||
          count >= STREAM_DOCUMENT_LIMIT) {
        throw new Error('Unexpected document count')
      }

      count += 1

      if (preview.length < STREAM_PREVIEW_LIMIT) {
        preview.push(JSON.stringify(document))
      }
    }

    function consumeText(text) {
      buffer += text

      let newline = buffer.indexOf('\n')

      while (newline !== -1) {
        consumeLine(buffer.slice(0, newline))
        buffer = buffer.slice(newline + 1)
        newline = buffer.indexOf('\n')
      }

      if (buffer.length > STREAM_LINE_LIMIT) {
        throw new Error('NDJSON buffer exceeds safety limit')
      }
    }

    try {
      const response = await fetch(path, {
        method: 'GET',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: {
          Accept: 'application/x-ndjson'
        }
      })

      get('db-response').textContent = 'HTTP ' + response.status

      if (!response.ok) {
        if (response.body) {
          await response.body.cancel().catch(() => {})
        }

        feedback.textContent =
          'Streaming request failed. Review the HTTP status.'

        cursorStatus.textContent =
          'Could not open the database cursor.'

        streamOutput.textContent = 'No stream opened.'
        return
      }

      const contentType =
        response.headers.get('Content-Type') || ''

      if (!/^application\/x-ndjson(?:\s*;|$)/i.test(contentType)) {
        if (response.body) {
          await response.body.cancel().catch(() => {})
        }

        throw new Error('Unexpected streaming content type')
      }

      if (!response.body ||
          typeof response.body.getReader !== 'function') {
        throw new Error('Readable streaming is unavailable')
      }

      reader = response.body.getReader()

      const decoder = new TextDecoder('utf-8', {
        fatal: true
      })

      cursorStatus.textContent = 'Receiving documents...'

      while (true) {
        if (controller.signal.aborted) break

        const { done, value } = await reader.read()

        if (controller.signal.aborted) break

        if (done) {
          consumeText(decoder.decode())

          if (buffer.trim()) {
            throw new Error('Incomplete NDJSON line')
          }

          completed = true
          break
        }

        consumeText(decoder.decode(value, {
          stream: true
        }))

        updatePreview()
      }

      updatePreview()

      if (controller.signal.aborted) {
        cursorStatus.textContent =
          `Stream cancelled. Received ${count} documents.`

        feedback.textContent = 'Streaming cancelled.'
        return
      }

      cursorStatus.textContent =
        `Stream completed. Received ${count} documents.`

      feedback.textContent = 'Streaming completed.'

      get('db-response').textContent =
        'HTTP ' + response.status + '\n\n' +
        JSON.stringify({
          received: count,
          previewed: preview.length,
          previewLimit: STREAM_PREVIEW_LIMIT,
          completed: true
        }, null, 2)
    } catch {
      updatePreview()

      if (controller.signal.aborted) {
        cursorStatus.textContent =
          `Stream cancelled. Received ${count} documents.`

        feedback.textContent = 'Streaming cancelled.'
      } else {
        cursorStatus.textContent =
          'Stream interrupted. Received documents may be incomplete.'

        feedback.textContent =
          'Could not complete the streaming request.'
      }
    } finally {
      if (reader) {
        try {
          if (!completed) {
            await reader.cancel()
          }
        } catch {
          // Aborted or interrupted streams may already be closed.
        } finally {
          try {
            reader.releaseLock()
          } catch {
            // Cleanup must not leave the workspace permanently busy.
          }
        }
      }

      streamController = null
      setBusy(false)
    }
  }

  streamButton.addEventListener('click', streamDocuments)

  cancelStreamButton.addEventListener('click', () => {
    if (!streamController) return

    streamController.abort()
    cancelStreamButton.disabled = true
    cursorStatus.textContent = 'Stopping stream...'
  })

  window.addEventListener('pagehide', () => {
    streamController?.abort()
  })

  queryForm.addEventListener('submit', async event => {
    event.preventDefault()
    if (busy || !queryForm.reportValidity()) return

    await execute(
      'GET',
      buildReadPath('/search', buildQueryParameters())
    )
  })

  cursorForm.addEventListener('submit', async event => {
    event.preventDefault()
    await loadPage()
  })

  previousButton.addEventListener('click', async () => {
    if (busy || !currentPage || currentPage.skip === 0) return

    await loadPage(
      Math.max(0, currentPage.skip - currentPage.limit)
    )
  })

  nextButton.addEventListener('click', async () => {
    if (busy || !currentPage ||
        currentPage.count < currentPage.limit) {
      return
    }

    const nextSkip = currentPage.skip + currentPage.limit

    if (nextSkip <= MAX_SKIP) {
      await loadPage(nextSkip)
    }
  })

  function resetQueryPage() {
    get('db-skip').value = '0'
    resetPagination()

    streamCount.textContent = '0'
    previewCount.textContent = '0'
    streamOutput.textContent =
      'Read options changed. Run a new stream.'

    cursorStatus.textContent =
      'Read options changed. Load a new page or stream.'
  }

  queryForm.addEventListener('input', resetQueryPage)
  queryForm.addEventListener('reset', resetQueryPage)

  for (const id of ['db-sort', 'db-order', 'db-limit']) {
    get(id).addEventListener('input', resetQueryPage)
  }

  get('db-skip').addEventListener('input', () => {
    resetPagination()

    cursorStatus.textContent =
      'Offset changed. Load a new page.'
  })

  operationForm.addEventListener('submit', async event => {
    event.preventDefault()

    if (busy || !authenticated || !operationForm.reportValidity()) {
      return
    }

    const config = operations[operation.value]
    let path = ROUTE + (config.suffix || '')
    let body

    if (config.needsId) {
      const id = idInput.value.trim()

      if (!/^[a-fA-F0-9]{24}$/.test(id)) {
        feedback.textContent = 'Enter a valid ObjectId.'
        return
      }

      path += '/' + id
    }

    if (config.example !== undefined) {
      try {
        body = JSON.parse(payload.value)
      } catch {
        feedback.textContent = 'Invalid JSON request body.'
        return
      }
    }

    if (config.confirm && !window.confirm(
      'Execute ' + operation.value + '?\nReview the target and request body first.'
    )) {
      feedback.textContent = 'Operation cancelled.'
      return
    }

    await execute(config.method, path, body)
  })

  operation.addEventListener('change', loadExample)
  get('db-example').addEventListener('click', loadExample)
  authButton.addEventListener('click', checkAuth)
  window.addEventListener('pageshow', event => {
    if (event.persisted) checkAuth()
  })

  loadExample()
  checkAuth()
})()
