// @vitest-environment node
import mongoose from 'mongoose'
import { ARTICLE_FIELDS } from '../constants/articleFields.mjs'
import { articleSchema, getArticleModel } from '../models/Article.mjs'

const connection = mongoose.createConnection()
const Article = getArticleModel(connection)
const valid = {
  title: 'Mongoose introduction',
  description: 'Schema validation',
  category: 'Database',
  author: 'Express Studio'
}

afterAll(async () => {
  await connection.destroy()
})

describe('HW10 Article schema', () => {
  test('binds the model to the supplied connection and collection', () => {
    expect(getArticleModel(connection)).toBe(Article)
    expect(Article.db).toBe(connection)
    expect(Article.collection.name).toBe('articles')
  })

  test('trims strings and preserves the existing document shape', async () => {
    const article = new Article({ ...valid, title: '  Mongoose  ' })
    await expect(article.validate()).resolves.toBeUndefined()
    expect(article.title).toBe('Mongoose')
    expect(article._id).toBeInstanceOf(mongoose.Types.ObjectId)
    expect(Object.keys(article.toObject()).sort()).toEqual(
      ['_id', ...Object.keys(valid)].sort()
    )
  })

  test.each(Object.entries(ARTICLE_FIELDS))('%s enforces its length boundary', async (field, max) => {
    await expect(new Article({ ...valid, [field]: 'a'.repeat(max) }).validate()).resolves.toBeUndefined()
    await expect(new Article({ ...valid, [field]: 'a'.repeat(max + 1) }).validate()).rejects.toMatchObject({
      name: 'ValidationError',
      errors: { [field]: expect.any(Error) }
    })
  })

  test.each(Object.keys(ARTICLE_FIELDS))('%s rejects missing, null and blank values', async field => {
    for (const value of [undefined, null, '', '   ']) {
      await expect(new Article({ ...valid, [field]: value }).validate()).rejects.toMatchObject({
        name: 'ValidationError',
        errors: { [field]: expect.any(Error) }
      })
    }
  })

  test.each([123, true, [], {}, ['text']])('rejects non-string title: %j', async value => {
    await expect(new Article({ ...valid, title: value }).validate()).rejects.toMatchObject({
      name: 'ValidationError',
      errors: { title: expect.any(Error) }
    })
  })

  test('rejects unknown fields', () => {
    expect(() => new Article({ ...valid, extra: 'unexpected' })).toThrow(mongoose.Error.StrictModeError)
  })

  test('allows repeated titles without declaring a unique title index', () => {
    expect(articleSchema.indexes().map(([keys]) => keys)).toEqual([
      { title: 1, _id: 1 },
      { category: 1, _id: 1 },
      { author: 1, _id: 1 }
    ])
    expect(articleSchema.indexes().every(([, options]) => !options.unique)).toBe(true)
  })
})
