// @vitest-environment node
import mongoose from 'mongoose'
import { getArticleModel } from '../models/Article.mjs'

const connect = vi.hoisted(() => vi.fn())
vi.mock('../config/mongooseDatabase.mjs', () => ({
  connectMongooseDatabase: connect
}))

const connection = mongoose.createConnection()
const Article = getArticleModel(connection)
const close = vi.fn()
const runSeed = () => import('../../scripts/seed-database.mjs')

beforeEach(() => {
  vi.resetModules()
  connect.mockReset()
  close.mockReset().mockResolvedValue(undefined)
  vi.stubEnv('MONGODB_URI', 'mongodb://mongo:27017')
  vi.stubEnv('MONGODB_DB_NAME', 'express_studio_hw10')
  connect.mockResolvedValue({ client: { close }, db: { Article } })
  vi.spyOn(Article, 'bulkWrite').mockResolvedValue({ upsertedCount: 20, matchedCount: 0 })
  vi.spyOn(Article, 'countDocuments').mockResolvedValue(20)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

afterAll(async () => {
  await connection.destroy()
})

describe('HW10 Mongoose seed', () => {
  test.each([
    ['MONGODB_URI', 'mongodb+srv://example.invalid'],
    ['MONGODB_DB_NAME', 'express_studio_hw09']
  ])('rejects an unsafe %s before connecting', async (key, value) => {
    vi.stubEnv(key, value)
    await expect(runSeed()).rejects.toThrow('Seed script requires the HW10 Docker database')
    expect(connect).not.toHaveBeenCalled()
  })

  test('validates 20 documents and uses insert-only model upserts', async () => {
    const validate = vi.spyOn(Article.prototype, 'validate')
    await runSeed()
    expect(validate).toHaveBeenCalledTimes(20)
    expect(Article.bulkWrite).toHaveBeenCalledExactlyOnceWith(
      expect.any(Array), { ordered: true }
    )
    const operations = Article.bulkWrite.mock.calls[0][0]
    expect(operations).toHaveLength(20)
    const ids = operations.map(({ updateOne }) => {
      expect(updateOne.upsert).toBe(true)
      expect(Object.keys(updateOne.update)).toEqual(['$setOnInsert'])
      expect(updateOne.filter._id).toEqual(updateOne.update.$setOnInsert._id)
      return updateOne.filter._id.toString()
    })
    expect(new Set(ids).size).toBe(20)
    expect(ids[0]).toBe('090000000000000000000001')
    expect(Article.countDocuments).toHaveBeenCalledWith({})
    expect(close).toHaveBeenCalledTimes(1)
  })

  test('reports existing documents when no new records are inserted', async () => {
    Article.bulkWrite.mockResolvedValue({ upsertedCount: 0, matchedCount: 20 })
    await runSeed()
    expect(JSON.parse(console.log.mock.calls[0][0])).toEqual({
      database: 'express_studio_hw10', seedDocuments: 20,
      inserted: 0, existing: 20, totalArticles: 20
    })
    expect(close).toHaveBeenCalledTimes(1)
  })

  test('does not write when document validation fails', async () => {
    vi.spyOn(Article.prototype, 'validate').mockRejectedValue(new Error('Invalid document'))
    await expect(runSeed()).rejects.toThrow('Invalid document')
    expect(Article.bulkWrite).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledTimes(1)
  })

  test('closes the connection when the write fails', async () => {
    Article.bulkWrite.mockRejectedValue(new Error('Write failed'))
    await expect(runSeed()).rejects.toThrow('Write failed')
    expect(close).toHaveBeenCalledTimes(1)
  })
})
