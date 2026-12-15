import mongoose from 'mongoose'
import { ARTICLE_FIELDS } from '../constants/articleFields.mjs'

const fields = Object.fromEntries(
  Object.entries(ARTICLE_FIELDS).map(([name, maxLength]) => [name, {
    type: String,
    required: true,
    trim: true,
    maxlength: maxLength,
    set(value) {
      if (value != null && typeof value !== 'string') {
        throw new mongoose.Error.CastError('String', value, name)
      }
      return value
    }
  }])
)

export const articleSchema = new mongoose.Schema(fields, {
  collection: 'articles',
  versionKey: false,
  strict: 'throw',
  bufferCommands: false
})

articleSchema.index({ title: 1, _id: 1 })
articleSchema.index({ category: 1, _id: 1 })
articleSchema.index({ author: 1, _id: 1 })

export function getArticleModel(connection) {
  return connection.models.Article || connection.model('Article', articleSchema)
}
