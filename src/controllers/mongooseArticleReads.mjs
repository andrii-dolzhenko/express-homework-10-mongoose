import mongoose from 'mongoose'

export function serializeDatabaseArticle(record, selectedFields) {
  const document = {}

  for (const field of selectedFields) {
    if (!Object.hasOwn(record, field)) continue

    const value = record[field]

    if (field === '_id') {
      if (value instanceof mongoose.Types.ObjectId) {
        document[field] = value.toHexString()
      } else if (
        typeof value === 'string' &&
        /^[a-fA-F0-9]{24}$/.test(value)
      ) {
        document[field] = value
      }

      continue
    }

    if (typeof value === 'string') {
      document[field] = value
    }
  }

  return document
}

const SEARCH_LIMIT = 100
const READ_TIMEOUT_MS = 10000

function unavailable(res) {
  return res.status(503).json({ error: 'Database unavailable' })
}

export async function searchDatabaseArticles(req, res) {
  const Article = req.app.locals.database?.Article
  if (!Article) return unavailable(res)

  try {
    const records = await Article.find(req.validatedFilter, req.validatedProjection)
      .sort({ _id: 1 })
      .limit(SEARCH_LIMIT)
      .maxTimeMS(READ_TIMEOUT_MS)
      .lean()
      .exec()

    if (res.destroyed) return

    const documents = records.map(record =>
      serializeDatabaseArticle(record, req.selectedFields)
    )
    return res.status(200).json({ count: documents.length, documents })
  } catch {
    console.error('[DATABASE] Article search failed')
    if (res.destroyed) return
    return unavailable(res)
  }
}

export async function paginateDatabaseArticles(req, res) {
  const Article = req.app.locals.database?.Article
  if (!Article) return unavailable(res)

  try {
    const records = await Article.find(req.validatedFilter, req.validatedProjection)
      .sort(req.validatedSort)
      .skip(req.validatedSkip)
      .limit(req.validatedLimit)
      .maxTimeMS(READ_TIMEOUT_MS)
      .lean()
      .exec()

    if (res.destroyed) return

    const documents = records.map(record =>
      serializeDatabaseArticle(record, req.selectedFields)
    )
    return res.status(200).json({
      count: documents.length,
      skip: req.validatedSkip,
      limit: req.validatedLimit,
      documents
    })
  } catch {
    console.error('[DATABASE] Article pagination failed')
    if (res.destroyed) return
    return unavailable(res)
  }
}

const CURSOR_BATCH_SIZE = 100

async function closeReadCursor(cursor) {
  if (!cursor) return

  try {
    await cursor.close()
  } catch {
    console.error('[DATABASE] Cursor cleanup failed')
  }
}

function waitForDrain(res) {
  return new Promise(resolve => {
    function cleanup() {
      res.off('drain', onDrain)
      res.off('close', onClose)
      res.off('error', onClose)
    }

    function onDrain() {
      cleanup()
      resolve(true)
    }

    function onClose() {
      cleanup()
      resolve(false)
    }

    res.once('drain', onDrain)
    res.once('close', onClose)
    res.once('error', onClose)

    if (res.destroyed || res.writableEnded) {
      onClose()
    }
  })
}

export async function streamDatabaseArticles(req, res) {
  if (!req.app.locals.database?.Article) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  let cursor
  let disconnected = false

  function onClose() {
    disconnected = true
  }

  res.once('close', onClose)

  try {
    cursor = req.app.locals.database.Article
      .find(req.validatedFilter, req.validatedProjection)
      .sort(req.validatedSort)
      .skip(req.validatedSkip)
      .limit(req.validatedLimit)
      .maxTimeMS(READ_TIMEOUT_MS)
      .lean()
      .cursor({ batchSize: CURSOR_BATCH_SIZE })

    res.status(200)
    res.set('Content-Type', 'application/x-ndjson; charset=utf-8')
    res.set('Cache-Control', 'no-store')
    res.set('X-Content-Type-Options', 'nosniff')

    for await (const record of cursor) {
      if (disconnected || res.destroyed) break

      const document = serializeDatabaseArticle(
        record,
        req.selectedFields
      )

      const line = JSON.stringify(document) + '\n'

      if (!res.write(line)) {
        const writable = await waitForDrain(res)

        if (!writable) {
          disconnected = true
          if (!res.destroyed && !res.writableEnded) {
            res.destroy()
          }
          break
        }
      }
    }

    if (!disconnected && !res.destroyed) {
      res.end()
    }
  } catch {
    console.error('[DATABASE] Article cursor failed')

    if (disconnected || res.destroyed) return

    if (res.headersSent) {
      res.destroy()
      return
    }

    res.removeHeader('Content-Type')

    return res.status(503).json({
      error: 'Database unavailable'
    })
  } finally {
    res.off('close', onClose)
    await closeReadCursor(cursor)
  }
}

const STATS_CATEGORY_LIMIT = 20

function validStatsField(field) {
  return {
    $match: {
      $expr: {
        $cond: [
          { $eq: [{ $type: `$${field}` }, 'string'] },
          { $ne: [{ $trim: { input: `$${field}` } }, ''] },
          false
        ]
      }
    }
  }
}

export async function getDatabaseArticleStats(req, res) {
  const Article = req.app.locals.database?.Article

  if (!Article) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const pipeline = [
      { $match: req.validatedFilter },
      {
        $project: {
          _id: 0,
          author: 1,
          category: 1
        }
      },
      {
        $facet: {
          totals: [
            { $count: 'count' }
          ],
          authors: [
            validStatsField('author'),
            { $group: { _id: '$author' } },
            { $count: 'count' }
          ],
          categorySummary: [
            validStatsField('category'),
            {
              $group: {
                _id: '$category',
                count: { $sum: 1 }
              }
            },
            {
              $group: {
                _id: null,
                count: { $sum: 1 },
                average: { $avg: '$count' }
              }
            }
          ],
          categories: [
            validStatsField('category'),
            {
              $group: {
                _id: '$category',
                count: { $sum: 1 }
              }
            },
            { $sort: { count: -1, _id: 1 } },
            { $limit: STATS_CATEGORY_LIMIT },
            {
              $project: {
                _id: 0,
                category: '$_id',
                count: 1
              }
            }
          ]
        }
      }
    ]

    const [result] = await Article.aggregate(pipeline)
      .option({ maxTimeMS: READ_TIMEOUT_MS, allowDiskUse: true })
      .exec()

    if (res.destroyed) return

    return res.status(200).json({
      totalArticles: result?.totals?.[0]?.count ?? 0,
      uniqueAuthors: result?.authors?.[0]?.count ?? 0,
      uniqueCategories: result?.categorySummary?.[0]?.count ?? 0,
      averageArticlesPerCategory:
        result?.categorySummary?.[0]?.average ?? 0,
      categories: result?.categories ?? []
    })
  } catch {
    console.error('[DATABASE] Article aggregation failed')

    if (res.destroyed) return

    return res.status(503).json({
      error: 'Database unavailable'
    })
  }
}

function normalizeText(value, fallback = '') {
  if (typeof value !== 'string') return fallback
  return value.trim() || fallback
}

function normalizeDatabaseArticle(article) {
  return {
    _id: article._id,
    title: normalizeText(article.title, 'Untitled article'),
    description: normalizeText(article.description),
    category: normalizeText(article.category, 'ARTICLE'),
    author: normalizeText(article.author)
  }
}

export async function listDatabaseArticles(req, res) {
  const database = req.app.locals.database
  if (!database?.Article) {
    return res.status(503).send('Database unavailable')
  }

  try {
    const documents = await database.Article.find({}, {
      _id: 1,
      title: 1,
      description: 1,
      category: 1,
      author: 1
    })
      .sort({ _id: 1 })
      .limit(SEARCH_LIMIT)
      .maxTimeMS(READ_TIMEOUT_MS)
      .lean()
      .exec()

    if (res.destroyed) return

    return res.status(200).render('articles/database.ejs', {
      articles: documents.map(normalizeDatabaseArticle),
      databaseName: database.databaseName
    })
  } catch {
    console.error('[DATABASE] Failed to read articles')
    if (res.destroyed) return
    return res.status(503).send('Database unavailable')
  }
}
