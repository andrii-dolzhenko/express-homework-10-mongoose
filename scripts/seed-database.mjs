import mongoose from 'mongoose'
import { connectMongooseDatabase } from '../src/config/mongooseDatabase.mjs'

const uri = process.env.MONGODB_URI
const databaseName = process.env.MONGODB_DB_NAME

if (
  uri !== 'mongodb://mongo:27017' ||
  databaseName !== 'express_studio_hw10'
) {
  throw new Error('Seed script requires the HW10 Docker database')
}

const groups = [
  ['Docker', [
    ['Docker Fundamentals', 'Understanding images and containers.'],
    ['Writing a Dockerfile', 'Building reproducible application images.'],
    ['Docker Compose Services', 'Managing multi-container applications.'],
    ['Docker Networking', 'Connecting services through a shared network.'],
    ['Persistent Docker Volumes', 'Preserving database data across containers.'],
    ['Development Bind Mounts', 'Synchronizing local source files with containers.']
  ]],
  ['MongoDB', [
    ['MongoDB Documents', 'Working with BSON documents and collections.'],
    ['MongoDB CRUD Operations', 'Creating, reading, updating and deleting documents.'],
    ['MongoDB Cursors', 'Processing query results incrementally.'],
    ['Aggregation Pipelines', 'Calculating collection statistics.'],
    ['MongoDB Pagination', 'Using sort, limit and skip for bounded queries.']
  ]],
  ['Express', [
    ['Express Application Structure', 'Organizing routes and controllers.'],
    ['Express Middleware', 'Processing requests through middleware functions.'],
    ['Server-rendered Templates', 'Rendering pages with PUG and EJS.'],
    ['Express REST APIs', 'Implementing HTTP endpoints and status codes.']
  ]],
  ['Backend', [
    ['Node.js Watch Mode', 'Restarting the application after source changes.'],
    ['Graceful Shutdown', 'Closing HTTP and database resources safely.'],
    ['Automated Regression Testing', 'Verifying application behavior with Vitest.']
  ]],
  ['Security', [
    ['Passport Authentication', 'Authenticating users through Passport Local.'],
    ['Secure Session Management', 'Managing sessions with HttpOnly cookies.']
  ]]
]

const authors = [
  'Alex Morgan',
  'Emma Wilson',
  'Daniel Brooks',
  'Olivia Chen',
  'James Parker',
  'Sofia Miller'
]

let index = 0

const documents = groups.flatMap(([category, articles]) =>
  articles.map(([title, description]) => {
    const position = index++

    return {
      _id: new mongoose.Types.ObjectId(
        '090000000000000000' +
        (position + 1).toString(16).padStart(6, '0')
      ),
      title,
      description,
      category,
      author: authors[position % authors.length]
    }
  })
)

const { client, db: { Article } } = await connectMongooseDatabase()

try {
  // bulkWrite updateOne operations do not run document validators.
  // Validate every seed document before issuing any writes.
  for (const document of documents) {
    await new Article(document).validate()
  }

  const result = await Article.bulkWrite(
    documents.map(document => ({
      updateOne: {
        filter: { _id: document._id },
        update: { $setOnInsert: document },
        upsert: true
      }
    })),
    { ordered: true }
  )

  console.log(JSON.stringify({
    database: databaseName,
    seedDocuments: documents.length,
    inserted: result.upsertedCount,
    existing: result.matchedCount,
    totalArticles: await Article.countDocuments({})
  }, null, 2))
} finally {
  await client.close()
}
