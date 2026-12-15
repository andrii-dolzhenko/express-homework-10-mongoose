import mongoose from 'mongoose'

function isValidationError(error) {
  return error instanceof mongoose.Error.ValidationError ||
    error instanceof mongoose.Error.CastError ||
    error instanceof mongoose.Error.StrictModeError
}

function handleDatabaseError(error, res) {
  if (isValidationError(error)) {
    return res.status(400).json({ error: 'Invalid article data' })
  }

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
  const Article = req.app.locals.database?.Article

  if (!Article) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await Article
      .insertOne(req.validatedArticle, { w: 1 })

    if (!result?._id) {
      throw new Error('Insert was not acknowledged')
    }

    return res.status(201).json({
      acknowledged: true,
      insertedId: result._id.toString()
    })
  } catch (error) {
    return handleDatabaseError(error, res)
  }
}

export async function insertArticles(req, res) {
  const Article = req.app.locals.database?.Article

  if (!Article) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await Article
      .insertMany(req.validatedArticles, { ordered: true, rawResult: true, w: 1 })

    if (!result.acknowledged ||
        result.insertedCount !== req.validatedArticles.length ||
        Object.keys(result.insertedIds ?? {}).length !== result.insertedCount) {
      throw new Error('Batch insert was not fully acknowledged')
    }

    return res.status(201).json({
      acknowledged: result.acknowledged,
      insertedCount: result.insertedCount,
      insertedIds: Object.values(result.insertedIds)
        .map(id => id.toString())
    })
  } catch (error) {
    if (isValidationError(error)) {
      return handleDatabaseError(error, res)
    }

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
  const Article = req.app.locals.database?.Article

  if (!Article) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await Article
      .updateOne(
        { _id: req.databaseId },
        { $set: req.validatedUpdate },
        { upsert: false, runValidators: true, w: 1 }
      )

    return sendUpdateResult(result, res, true)
  } catch (error) {
    return handleDatabaseError(error, res)
  }
}

export async function updateDatabaseArticles(req, res) {
  const Article = req.app.locals.database?.Article

  if (!Article) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await Article
      .updateMany(
        req.validatedFilter,
        { $set: req.validatedUpdate },
        { upsert: false, runValidators: true, w: 1 }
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
  const Article = req.app.locals.database?.Article

  if (!Article) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await Article
      .replaceOne(
        { _id: req.databaseId },
        req.validatedArticle,
        { upsert: false, runValidators: true, w: 1 }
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
  const Article = req.app.locals.database?.Article

  if (!Article) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await Article
      .deleteOne({ _id: req.databaseId }, { w: 1 })

    return sendDeleteResult(result, res, true)
  } catch (error) {
    return handleDatabaseError(error, res)
  }
}

export async function deleteDatabaseArticles(req, res) {
  const Article = req.app.locals.database?.Article

  if (!Article) {
    return res.status(503).json({
      error: 'Database unavailable'
    })
  }

  try {
    const result = await Article
      .deleteMany(req.validatedFilter, { w: 1 })

    return sendDeleteResult(result, res, false)
  } catch (error) {
    return handleDatabaseError(error, res)
  }
}
