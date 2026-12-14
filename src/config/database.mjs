import { MongoClient } from 'mongodb'

export async function connectToDatabase() {
  const uri = process.env.MONGODB_URI
  const dbName = process.env.MONGODB_DB_NAME

  if (!uri || !dbName) {
    throw new Error('MongoDB configuration is missing')
  }

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000
  })

  try {
    await client.connect()

    return {
      client,
      db: client.db(dbName)
    }
  } catch (error) {
    await client.close()
    throw error
  }
}
