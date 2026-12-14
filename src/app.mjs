// Express REST API with modular routes and educational middleware.
import express from 'express'
import { STATUS_CODES } from 'node:http'
import cookieParser from 'cookie-parser'
import { resolve } from 'node:path'
import { loadTheme } from './middlewares/theme.mjs'
import router from './routes/index.mjs'
import { logRequests } from './middlewares/logRequests.mjs'
import { sessionMiddleware } from './middlewares/session.mjs'
import passport from './config/passport.mjs'

const app = express()
app.set('views', resolve(process.cwd(), 'src/views'))
app.set('view engine', 'pug')

// Allow bounded MongoDB batches without changing legacy API limits.
app.use('/articles/database', express.json({ limit: '1mb' }))
app.use(express.json())
app.use(express.urlencoded({ extended: true }))
app.use(cookieParser())
app.use(loadTheme)
app.use(logRequests)

// Session must run before Passport's session middleware.
app.use(sessionMiddleware)
app.use(passport.initialize())
app.use(passport.session())

app.use('/assets', express.static(resolve(process.cwd(), 'src/public')))
app.use(express.static(resolve(process.cwd(), 'src/public'), { index: false }))
app.use(router)

app.use((req, res) => res.status(404).send('Not Found'))
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)

  const status = err.status ?? err.statusCode

  if (Number.isInteger(status) && status >= 400 && status < 500) {
    return res.status(status).send(
      STATUS_CODES[status] || 'Client Error'
    )
  }

  console.error(`[ERROR] ${new Date().toISOString()} - Internal server error`)
  return res.status(500).send('Internal Server Error')
})

export { app }
