import { randomUUID } from 'node:crypto'
import { articles } from '../data/articles.mjs'
import { wantsHtml } from '../utils/wantsHtml.mjs'

export function listArticles(req, res) {
  const allArticles = Array.from(articles.entries()).map(([id, article]) => ({ id, ...article }))
  if (wantsHtml(req)) {
    return res.status(200).render('articles/list.ejs', { articles: allArticles })
  }

  res.status(200).json(allArticles)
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

  if (!database) {
    return res.status(503).send('Database unavailable')
  }

  try {
    const documents = await database.collection('articles')
      .find({}, {
        sort: { _id: 1 },
        limit: 100,
        projection: {
          _id: 1,
          title: 1,
          description: 1,
          category: 1,
          author: 1
        }
      })
      .toArray()

    const articles = documents.map(normalizeDatabaseArticle)

    return res.status(200).render('articles/database.ejs', {
      articles,
      databaseName: database.databaseName
    })
  } catch {
    console.error('[DATABASE] Failed to read articles')
    return res.status(503).send('Database unavailable')
  }
}

export function createArticle(req, res) {
  const { title } = req.body
  if (!title || typeof title !== 'string' || title.trim() === '') {
    return res.status(400).send('Bad Request')
  }

  const articleId = randomUUID()
  articles.set(articleId, { title: title.trim() })

  res.status(201).json({ id: articleId, title: title.trim() })
}

export function getArticle(req, res) {
  const article = articles.get(req.params.articleId)
  if (!article) {
    return res.status(404).send('Not Found')
  }
  const articleDetails = { id: req.params.articleId, ...article }
  if (wantsHtml(req)) {
    return res.status(200).render('articles/details.ejs', { article: articleDetails })
  }

  res.status(200).json(articleDetails)
}

export function updateArticle(req, res) {
  const article = articles.get(req.params.articleId)
  if (!article) {
    return res.status(404).send('Not Found')
  }

  const { title } = req.body
  if (!title || typeof title !== 'string' || title.trim() === '') {
    return res.status(400).send('Bad Request')
  }

  articles.set(req.params.articleId, { title: title.trim() })
  res.status(200).json({ id: req.params.articleId, title: title.trim() })
}

export function deleteArticle(req, res) {
  if (!articles.has(req.params.articleId)) {
    return res.status(404).send('Not Found')
  }
  articles.delete(req.params.articleId)
  res.status(204).send()
}
