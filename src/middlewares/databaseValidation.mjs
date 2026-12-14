import { ObjectId } from 'mongodb'

const ARTICLE_FIELDS = Object.freeze({
  title: 120,
  description: 2000,
  category: 60,
  author: 100
})

const MAX_BATCH_SIZE = 50

export function normalizeDatabaseArticleData(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const keys = Object.keys(value)
  const fields = Object.keys(ARTICLE_FIELDS)

  if (keys.length !== fields.length ||
      keys.some(key => !Object.hasOwn(ARTICLE_FIELDS, key))) {
    return null
  }

  const normalized = {}

  for (const field of fields) {
    if (!Object.hasOwn(value, field)) return null

    const text = value[field]

    if (typeof text !== 'string') return null

    const trimmed = text.trim()

    if (!trimmed || trimmed.length > ARTICLE_FIELDS[field]) {
      return null
    }

    normalized[field] = trimmed
  }

  return normalized
}

export function requireDatabaseWriteRequest(req, res, next) {
  const contentType = req.get('Content-Type') || ''
  const mediaType = contentType.split(';')[0].trim().toLowerCase()

  if (mediaType !== 'application/json') {
    return res.status(415).json({
      error: 'Content-Type must be application/json'
    })
  }

  // A custom header prevents ordinary cross-origin HTML form submissions.
  // Do not enable unrestricted CORS for these session-protected routes.
  if (req.get('X-Database-Request') !== 'true') {
    return res.status(403).json({
      error: 'Database request header required'
    })
  }

  if (req.get('Sec-Fetch-Site') === 'cross-site') {
    return res.status(403).json({
      error: 'Cross-site database request rejected'
    })
  }

  next()
}

export function validateDatabaseArticle(req, res, next) {
  const article = normalizeDatabaseArticleData(req.body)

  if (!article) {
    return res.status(400).json({
      error: 'Invalid article data'
    })
  }

  req.validatedArticle = article
  next()
}

export function validateDatabaseArticles(req, res, next) {
  if (!Array.isArray(req.body) ||
      req.body.length === 0 ||
      req.body.length > MAX_BATCH_SIZE) {
    return res.status(400).json({
      error: 'Expected an array of 1 to 50 articles'
    })
  }

  const articles = req.body.map(normalizeDatabaseArticleData)

  if (articles.some(article => article === null)) {
    return res.status(400).json({
      error: 'Invalid article data in batch'
    })
  }

  req.validatedArticles = articles
  next()
}

function isRecord(value) {
  return value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
}

function normalizeSelectedFields(value, allowedFields) {
  if (!isRecord(value)) return null

  const keys = Object.keys(value)

  if (keys.length === 0) return null

  const normalized = {}

  for (const key of keys) {
    if (!allowedFields.includes(key)) return null

    const text = value[key]

    if (typeof text !== 'string') return null

    const trimmed = text.trim()

    if (!trimmed || trimmed.length > ARTICLE_FIELDS[key]) {
      return null
    }

    normalized[key] = trimmed
  }

  return normalized
}

export function normalizeDatabaseFilter(value) {
  // Exact-match filters only; client-supplied operators are forbidden.
  return normalizeSelectedFields(value, [
    'title',
    'category',
    'author'
  ])
}

export function validateDatabaseId(req, res, next) {
  const { id } = req.params

  if (typeof id !== 'string' ||
      !/^[a-fA-F0-9]{24}$/.test(id)) {
    return res.status(400).json({
      error: 'Invalid ObjectId'
    })
  }

  req.databaseId = new ObjectId(id)
  next()
}

export function validateDatabaseUpdate(req, res, next) {
  const update = normalizeSelectedFields(
    req.body,
    Object.keys(ARTICLE_FIELDS)
  )

  if (!update) {
    return res.status(400).json({
      error: 'Invalid article update'
    })
  }

  req.validatedUpdate = update
  next()
}

export function validateDatabaseBulkUpdate(req, res, next) {
  const body = req.body

  if (!isRecord(body) ||
      Object.keys(body).length !== 2 ||
      !Object.hasOwn(body, 'filter') ||
      !Object.hasOwn(body, 'update')) {
    return res.status(400).json({
      error: 'Expected filter and update objects'
    })
  }

  const filter = normalizeDatabaseFilter(body.filter)
  const update = normalizeSelectedFields(
    body.update,
    Object.keys(ARTICLE_FIELDS)
  )

  if (!filter || !update) {
    return res.status(400).json({
      error: 'Invalid filter or article update'
    })
  }

  req.validatedFilter = filter
  req.validatedUpdate = update
  next()
}

export function validateDatabaseBulkDelete(req, res, next) {
  const body = req.body

  if (!isRecord(body) ||
      Object.keys(body).length !== 1 ||
      !Object.hasOwn(body, 'filter')) {
    return res.status(400).json({
      error: 'Expected a filter object'
    })
  }

  const filter = normalizeDatabaseFilter(body.filter)

  if (!filter) {
    return res.status(400).json({
      error: 'Invalid deletion filter'
    })
  }

  req.validatedFilter = filter
  next()
}

export function validateDatabaseSingleDelete(req, res, next) {
  const body = req.body

  if (body !== undefined &&
      (!isRecord(body) || Object.keys(body).length !== 0)) {
    return res.status(400).json({
      error: 'Single document deletion does not accept a payload'
    })
  }

  next()
}

const DATABASE_READ_FIELDS = Object.freeze([
  '_id',
  ...Object.keys(ARTICLE_FIELDS)
])

function buildSafeProjection(fields) {
  let selected = [...DATABASE_READ_FIELDS]

  if (fields !== undefined) {
    if (typeof fields !== 'string' || !fields.trim()) {
      return null
    }

    const included = []
    const excluded = []
    const seen = new Set()

    for (const raw of fields.split(',')) {
      const token = raw.trim()
      const exclusion = token.startsWith('-')
      const field = exclusion ? token.slice(1) : token

      if (!DATABASE_READ_FIELDS.includes(field) ||
          seen.has(field)) {
        return null
      }

      seen.add(field)

      if (exclusion) {
        excluded.push(field)
      } else {
        included.push(field)
      }
    }

    // MongoDB allows excluding _id from an inclusion projection.
    if (included.length &&
        excluded.some(field => field !== '_id')) {
      return null
    }

    if (included.length) {
      selected = [...included]

      if (!selected.includes('_id') &&
          !excluded.includes('_id')) {
        selected.unshift('_id')
      }
    } else {
      selected = DATABASE_READ_FIELDS.filter(
        field => !excluded.includes(field)
      )
    }
  }

  // Never issue an empty projection: it could expose every field.
  if (selected.length === 0) return null

  const projection = Object.fromEntries(
    selected.map(field => [field, 1])
  )

  if (!selected.includes('_id')) {
    projection._id = 0
  }

  return { projection, selected }
}

export function validateDatabaseSearch(req, res, next) {
  const allowedQueryFields = [
    'title',
    'category',
    'author',
    'fields'
  ]

  const query = req.query

  if (Object.keys(query).some(
    key => !allowedQueryFields.includes(key)
  )) {
    return res.status(400).json({
      error: 'Invalid search parameter'
    })
  }

  const rawFilter = Object.fromEntries(
    Object.entries(query).filter(
      ([key]) => key !== 'fields'
    )
  )

  const filter = Object.keys(rawFilter).length
    ? normalizeDatabaseFilter(rawFilter)
    : {}

  if (!filter) {
    return res.status(400).json({
      error: 'Invalid search filter'
    })
  }

  const result = buildSafeProjection(query.fields)

  if (!result) {
    return res.status(400).json({
      error: 'Invalid field projection'
    })
  }

  req.validatedFilter = filter
  req.validatedProjection = result.projection
  req.selectedFields = result.selected

  next()
}

const DATABASE_SORT_FIELDS = Object.freeze([
  '_id', 'title', 'category', 'author'
])

function parseReadInteger(value, fallback, min, max) {
  if (value === undefined) return fallback

  if (typeof value !== 'string' ||
      !/^(0|[1-9][0-9]*)$/.test(value)) {
    return null
  }

  const number = Number(value)

  if (!Number.isSafeInteger(number) ||
      number < min || number > max) {
    return null
  }

  return number
}

function validateAdvancedRead(req, res, next, paginated) {
  const query = req.query

  const allowed = [
    'title', 'category', 'author', 'fields',
    'sort', 'order', 'limit'
  ]

  if (paginated) allowed.push('skip')

  if (Object.keys(query).some(key =>
    !allowed.includes(key) ||
    typeof query[key] !== 'string'
  )) {
    return res.status(400).json({
      error: 'Invalid read parameter'
    })
  }

  const rawFilter = Object.fromEntries(
    Object.entries(query).filter(([key]) =>
      ['title', 'category', 'author'].includes(key)
    )
  )

  const filter = Object.keys(rawFilter).length
    ? normalizeDatabaseFilter(rawFilter)
    : {}

  if (!filter) {
    return res.status(400).json({
      error: 'Invalid search filter'
    })
  }

  const projection = buildSafeProjection(query.fields)

  if (!projection) {
    return res.status(400).json({
      error: 'Invalid field projection'
    })
  }

  const sortField = query.sort ?? '_id'
  const order = query.order ?? 'asc'

  if (!DATABASE_SORT_FIELDS.includes(sortField) ||
      !['asc', 'desc'].includes(order)) {
    return res.status(400).json({
      error: 'Invalid sort parameter'
    })
  }

  const direction = order === 'asc' ? 1 : -1

  const sort = sortField === '_id'
    ? { _id: direction }
    : { [sortField]: direction, _id: direction }

  const limit = parseReadInteger(
    query.limit,
    paginated ? 20 : 100,
    1,
    paginated ? 100 : 10000
  )

  const skip = paginated
    ? parseReadInteger(query.skip, 0, 0, 10000)
    : 0

  if (limit === null || skip === null) {
    return res.status(400).json({
      error: 'Invalid limit or skip parameter'
    })
  }

  req.validatedFilter = filter
  req.validatedProjection = projection.projection
  req.selectedFields = projection.selected
  req.validatedSort = sort
  req.validatedLimit = limit
  req.validatedSkip = skip

  next()
}

export function validateDatabaseCursor(req, res, next) {
  return validateAdvancedRead(req, res, next, false)
}

export function validateDatabasePagination(req, res, next) {
  return validateAdvancedRead(req, res, next, true)
}

export function validateDatabaseStats(req, res, next) {
  const query = req.query
  const filter = Object.keys(query).length
    ? normalizeDatabaseFilter(query)
    : {}

  if (!filter) {
    return res.status(400).json({
      error: 'Invalid statistics filter'
    })
  }

  req.validatedFilter = filter
  next()
}
