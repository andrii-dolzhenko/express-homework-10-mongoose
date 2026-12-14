import mongoose from 'mongoose'
import { getArticleModel } from '../models/Article.mjs'

export async function connectMongooseDatabase() {
  const uri = process.env.MONGODB_URI
  const dbName = process.env.MONGODB_DB_NAME

  if (!uri?.trim() || !dbName?.trim()) {
    throw new Error('MongoDB configuration is missing')
  }

  const connection = mongoose.createConnection()

  // Never log connection strings or raw driver errors.
  connection.on('error', () => {
    console.error('[DATABASE] Mongoose connection error')
  })

  try {
    await connection.openUri(uri, {
      dbName,
      serverSelectionTimeoutMS: 10000,
      bufferCommands: false,
      autoCreate: true,
      autoIndex: true
    })

    const Article = getArticleModel(connection)
    await Article.init()

    // Keep the resource contract consumed by startServer().
    return {
      client: { close: () => connection.destroy() },
      db: { databaseName: connection.name, Article }
    }
  } catch (error) {
    try {
      await connection.destroy()
    } catch {
      console.error('[DATABASE] Mongoose connection cleanup failed')
    }
    throw error
  }
}
