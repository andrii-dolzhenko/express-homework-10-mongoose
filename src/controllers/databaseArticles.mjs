import { ObjectId } from 'mongodb'

function handleDatabaseError(error, res) {
  console.error('[DATABASE] Article write operation failed')

  if (error?.code === 11000) {
    return res.status(409).json({
      error: 'Duplicate document conflict'
    })
  }

  return res.status(503).json({
    error: 'Database unavailable',
    warning: 'Write outcome may be uncertain. Check the database before retrying.'
  })
}

export async function insertArticle(req, res) {
  const database = req.app.locals.database

  if (!database) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await database.collection('articles')
      .insertOne(req.validatedArticle)

    if (!result.acknowledged || !result.insertedId) {
      throw new Error('Insert was not acknowledged')
    }

    return res.status(201).json({
      acknowledged: result.acknowledged,
      insertedId: result.insertedId.toString()
    })
  } catch (error) {
    return handleDatabaseError(error, res)
  }
}

export async function insertArticles(req, res) {
  const database = req.app.locals.database

  if (!database) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await database.collection('articles')
      .insertMany(req.validatedArticles, { ordered: true })

    if (!result.acknowledged ||
        result.insertedCount !== req.validatedArticles.length) {
      throw new Error('Batch insert was not fully acknowledged')
    }

    return res.status(201).json({
      acknowledged: result.acknowledged,
      insertedCount: result.insertedCount,
      insertedIds: Object.values(result.insertedIds)
        .map(id => id.toString())
    })
  } catch (error) {
    // A failed ordered batch may already contain committed documents.
    // Never retry automatically or expose internal database error details.
    console.error('[DATABASE] Article batch insertion failed')

    const duplicate = error?.code === 11000

    return res.status(duplicate ? 409 : 503).json({
      error: duplicate
        ? 'Duplicate document conflict'
        : 'Database unavailable',
      warning: 'Some documents may have been inserted. Check the database before retrying.'
    })
  }
}

function sendUpdateResult(result, res, singleDocument) {
  if (!result.acknowledged) {
    throw new Error('Update was not acknowledged')
  }

  if (singleDocument && result.matchedCount === 0) {
    return res.status(404).json({
      error: 'Article not found'
    })
  }

  return res.status(200).json({
    acknowledged: result.acknowledged,
    matchedCount: result.matchedCount,
    modifiedCount: result.modifiedCount
  })
}

export async function updateDatabaseArticle(req, res) {
  const database = req.app.locals.database

  if (!database) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await database.collection('articles')
      .updateOne(
        { _id: req.databaseId },
        { $set: req.validatedUpdate },
        { upsert: false }
      )

    return sendUpdateResult(result, res, true)
  } catch (error) {
    return handleDatabaseError(error, res)
  }
}

export async function updateDatabaseArticles(req, res) {
  const database = req.app.locals.database

  if (!database) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await database.collection('articles')
      .updateMany(
        req.validatedFilter,
        { $set: req.validatedUpdate },
        { upsert: false }
      )

    return sendUpdateResult(result, res, false)
  } catch (error) {
    if (error?.code === 11000) {
      console.error('[DATABASE] Article bulk update conflict')

      return res.status(409).json({
        error: 'Duplicate document conflict',
        warning: 'Some documents may have been updated. Check the database before retrying.'
      })
    }

    return handleDatabaseError(error, res)
  }
}

export async function replaceDatabaseArticle(req, res) {
  const database = req.app.locals.database

  if (!database) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await database.collection('articles')
      .replaceOne(
        { _id: req.databaseId },
        req.validatedArticle,
        { upsert: false }
      )

    return sendUpdateResult(result, res, true)
  } catch (error) {
    return handleDatabaseError(error, res)
  }
}

function sendDeleteResult(result, res, singleDocument) {
  if (!result.acknowledged) {
    throw new Error('Deletion was not acknowledged')
  }

  if (singleDocument && result.deletedCount === 0) {
    return res.status(404).json({
      error: 'Article not found'
    })
  }

  return res.status(200).json({
    acknowledged: result.acknowledged,
    deletedCount: result.deletedCount
  })
}

export async function deleteDatabaseArticle(req, res) {
  const database = req.app.locals.database

  if (!database) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await database.collection('articles')
      .deleteOne({ _id: req.databaseId })

    return sendDeleteResult(result, res, true)
  } catch (error) {
    return handleDatabaseError(error, res)
  }
}

export async function deleteDatabaseArticles(req, res) {
  const database = req.app.locals.database

  if (!database) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await database.collection('articles')
      .deleteMany(req.validatedFilter)

    return sendDeleteResult(result, res, false)
  } catch (error) {
    return handleDatabaseError(error, res)
  }
}

export function serializeDatabaseArticle(record, selectedFields) {
  const document = {}

  for (const field of selectedFields) {
    if (!Object.hasOwn(record, field)) continue

    const value = record[field]

    if (field === '_id') {
      if (value instanceof ObjectId) {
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

export async function searchDatabaseArticles(req, res) {
  const database = req.app.locals.database

  if (!database) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const records = await database.collection('articles')
      .find(req.validatedFilter, {
        sort: { _id: 1 },
        projection: req.validatedProjection
      })
      .limit(SEARCH_LIMIT)
      .toArray()

    // Return only selected fields with safe scalar values.
    const documents = records.map(record =>
      serializeDatabaseArticle(record, req.selectedFields)
    )

    return res.status(200).json({
      count: documents.length,
      documents
    })
  } catch {
    console.error('[DATABASE] Article search failed')

    return res.status(503).json({
      error: 'Database unavailable'
    })
  }
}

const READ_TIMEOUT_MS = 10000
const CURSOR_BATCH_SIZE = 100

function createReadCursor(req) {
  return req.app.locals.database.collection('articles').find(
    req.validatedFilter,
    {
      projection: req.validatedProjection,
      sort: req.validatedSort,
      skip: req.validatedSkip,
      limit: req.validatedLimit,
      batchSize: CURSOR_BATCH_SIZE,
      maxTimeMS: READ_TIMEOUT_MS
    }
  )
}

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
  if (!req.app.locals.database) {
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
    cursor = createReadCursor(req)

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

export async function paginateDatabaseArticles(req, res) {
  if (!req.app.locals.database) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  let cursor

  try {
    cursor = createReadCursor(req)

    const documents = []

    for await (const record of cursor) {
      if (res.destroyed) return

      documents.push(
        serializeDatabaseArticle(record, req.selectedFields)
      )
    }

    return res.status(200).json({
      count: documents.length,
      skip: req.validatedSkip,
      limit: req.validatedLimit,
      documents
    })
  } catch {
    console.error('[DATABASE] Article pagination failed')

    if (res.destroyed) return

    return res.status(503).json({
      error: 'Database unavailable'
    })
  } finally {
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
  const database = req.app.locals.database

  if (!database) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  let cursor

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

    cursor = database.collection('articles').aggregate(
      pipeline,
      {
        maxTimeMS: READ_TIMEOUT_MS,
        allowDiskUse: true
      }
    )

    const result = await cursor.next()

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
  } finally {
    await closeReadCursor(cursor)
  }
}
