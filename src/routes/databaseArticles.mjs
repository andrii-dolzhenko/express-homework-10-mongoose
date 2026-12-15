import { Router } from 'express'
import {
  insertArticle,
  insertArticles,
  updateDatabaseArticle,
  updateDatabaseArticles,
  replaceDatabaseArticle,
  deleteDatabaseArticle,
  deleteDatabaseArticles
} from '../controllers/mongooseArticleWrites.mjs'
import {
  listDatabaseArticles,
  searchDatabaseArticles,
  streamDatabaseArticles,
  paginateDatabaseArticles,
  getDatabaseArticleStats
} from '../controllers/mongooseArticleReads.mjs'
import { requireAuth } from '../middlewares/requireAuth.mjs'
import {
  requireDatabaseWriteRequest,
  validateDatabaseArticle,
  validateDatabaseArticles,
  validateDatabaseId,
  validateDatabaseUpdate,
  validateDatabaseBulkUpdate,
  validateDatabaseSingleDelete,
  validateDatabaseBulkDelete,
  validateDatabaseSearch,
  validateDatabaseCursor,
  validateDatabasePagination,
  validateDatabaseStats
} from '../middlewares/databaseValidation.mjs'

const router = Router()

router.get('/', listDatabaseArticles)

router.get(
  '/cursor',
  validateDatabaseCursor,
  streamDatabaseArticles
)

router.get(
  '/paginated',
  validateDatabasePagination,
  paginateDatabaseArticles
)

router.get(
  '/stats',
  validateDatabaseStats,
  getDatabaseArticleStats
)

router.get(
  '/search',
  validateDatabaseSearch,
  searchDatabaseArticles
)

router.post(
  '/',
  requireAuth,
  requireDatabaseWriteRequest,
  validateDatabaseArticle,
  insertArticle
)

router.post(
  '/many',
  requireAuth,
  requireDatabaseWriteRequest,
  validateDatabaseArticles,
  insertArticles
)

// Register static bulk routes before parameterized routes.
router.patch(
  '/many',
  requireAuth,
  requireDatabaseWriteRequest,
  validateDatabaseBulkUpdate,
  updateDatabaseArticles
)

router.patch(
  '/:id',
  requireAuth,
  requireDatabaseWriteRequest,
  validateDatabaseId,
  validateDatabaseUpdate,
  updateDatabaseArticle
)

router.put(
  '/:id',
  requireAuth,
  requireDatabaseWriteRequest,
  validateDatabaseId,
  validateDatabaseArticle,
  replaceDatabaseArticle
)

router.delete(
  '/many',
  requireAuth,
  requireDatabaseWriteRequest,
  validateDatabaseBulkDelete,
  deleteDatabaseArticles
)

router.delete(
  '/:id',
  requireAuth,
  requireDatabaseWriteRequest,
  validateDatabaseId,
  validateDatabaseSingleDelete,
  deleteDatabaseArticle
)

router.use((req, res) => {
  res.status(404).json({ error: 'Database route not found' })
})

export default router
