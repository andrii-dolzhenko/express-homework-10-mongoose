// Export server-rendered pages as a read-only GitHub Pages preview.
// Real authentication, cookies, CRUD mutations and sessions require local Express.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { JSDOM } from 'jsdom'
import { app } from '../src/app.mjs'

const OUTPUT = resolve('.pages-dist')
const BASE = (process.env.PAGES_BASE_PATH || '/express-homework-10-mongoose').replace(/\/$/, '')


if (!/^\/[a-zA-Z0-9/_-]+$/.test(BASE)) {
  throw new Error('Invalid PAGES_BASE_PATH')
}

// Preview fixtures only. No MongoDB connection or credentials required.
const previewArticles = [
  {
    _id: '000000000000000000000001',
    title: 'Getting Started with Mongoose',
    description: 'Using Mongoose schemas and models with MongoDB.',
    category: 'Database',
    author: 'Express Studio'
  },
  {
    _id: '000000000000000000000002',
    title: 'Building REST APIs with Express',
    description: 'Creating modular routes, controllers, and middleware.',
    category: 'Backend',
    author: 'Express Studio'
  },
  {
    _id: '000000000000000000000003',
    title: 'Authentication with Passport.js',
    description: 'Managing user authentication and server-side sessions.',
    category: 'Security',
    author: 'Express Studio'
  }
]

app.locals.database = {
  databaseName: 'express_studio_hw10',
  // Static fixtures implement only the read query used by the workspace.
  Article: {
    find() {
      return {
        sort() { return this },
        limit() { return this },
        maxTimeMS() { return this },
        lean() { return this },
        async exec() { return previewArticles }
      }
    }
  }
}

const server = app.listen(0, '127.0.0.1')

function waitForServer() {
  if (server.listening) return Promise.resolve()
  return new Promise((done, fail) => {
    server.once('listening', done)
    server.once('error', fail)
  })
}

async function get(route, accept = 'text/html') {
  const origin = 'http://127.0.0.1:' + server.address().port
  const response = await fetch(origin + route, { headers: { Accept: accept } })
  if (!response.ok) throw new Error(route + ': HTTP ' + response.status)
  return response
}

function safeSegment(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(value)) {
    throw new Error('Unsafe static path segment: ' + JSON.stringify(value))
  }
  return value
}

function staticUrl(url) {
  const match = /^(\/[^?#]*)([?#].*)?$/.exec(url)
  if (!match) return url
  const route = match[1]
  const suffix = match[2] || ''
  if (route === '/') return BASE + '/' + suffix
  if (route.startsWith('/assets/') || route === '/favicon.ico') {
    return BASE + route + suffix
  }
  if (/^\/(?:demo|users|articles)(?:\/|$)/.test(route)) {
    return BASE + route.replace(/\/$/, '') + '/' + suffix
  }
  throw new Error('Unsupported root-relative static preview URL: ' + url)
}

function makeThemeControlsClientOnly(document) {
  for (const form of [...document.querySelectorAll('form.theme-form')]) {
    const wrapper = document.createElement('div')
    wrapper.className = form.className
    wrapper.setAttribute('role', 'group')
    wrapper.setAttribute('aria-label', 'Preview-only color scheme')
    for (const button of form.querySelectorAll('button.theme-btn')) {
      button.type = 'button'
      button.dataset.previewTheme = button.value
      button.removeAttribute('name')
      wrapper.append(button)
    }
    form.replaceWith(wrapper)
  }
}

function disableServerControls(document) {
  const selectors = [
    '#auth-form input', '#auth-form button', '.demo-tabs button',
    '#check-access', '#demo-logout', '#session-check', '#session-reset',
  ]
  for (const element of document.querySelectorAll(selectors.join(', '))) {
    element.disabled = true
    element.title = 'Requires the locally running Express server'
  }

  const update = (selector, message) => {
    const node = document.querySelector(selector)
    if (node) node.textContent = message
  }
  update('.demo-intro .eyebrow', 'STATIC PREVIEW · GITHUB PAGES')
  update('.demo-intro .lead',
    'Explore sample collection analytics, MongoDB cursor controls, pagination and document operations. Live database queries, authentication and sessions require the locally running Express application.')
  update('#database-title', 'MongoDB preview')
  update('#database-title ~ .status-meta div:last-child dd', 'Static read-only preview')
  update('#database-title + p',
    'Sample documents and calculated collection statistics demonstrate the database workspace. Live cursor streaming, pagination, aggregation and CRUD require local Express.')
  update('a.quick-link[href="/articles/database"] small',
    'Sample analytics and cursor interface')
  update('#access-title', 'Protected access preview')
  update('#session-title', 'Visit counter preview')
  update('#session-title + p', 'The live visit counter requires local Express.')
  update('#auth-state-label', 'Preview mode — not signed in')
  update('#auth-state-detail',
    'No authentication request is sent in this preview. Start Express locally to register, sign in, or verify your Passport session.')
  update('#auth-response', 'Static preview: no live API response.\nRun docker compose up --build locally to test GET /auth/me.')
  update('#access-feedback', 'Authentication and protected routes require local Express.')
  update('#auth-feedback', 'Registration and sign-in are disabled on GitHub Pages.')
  update('#session-feedback', 'The visit counter requires an Express server.')
  update('.status-topline span:last-child', 'STATIC PREVIEW')
  update('.demo-disclaimer',
    'Static visual preview. Local Express is required for live cursor streaming, pagination, aggregation, Passport authentication, sessions and REST mutations.')

  const dot = document.querySelector('.status-live-dot')
  if (dot) dot.remove()

  const themeDescription = document.querySelector('#theme-title')?.closest('section')?.querySelector('.panel-description')
  if (themeDescription) {
    themeDescription.textContent =
      'This preview changes the color scheme only in your browser. Saving a theme in an Express cookie requires the local server.'
  }

  const authPanel = document.querySelector('#auth-title')?.closest('section')
  if (authPanel) {
    const note = document.createElement('p')
    note.className = 'preview-disabled-note'
    note.textContent = 'Live registration and login are available after running docker compose up --build.'
    authPanel.append(note)
  }
}

function previewBanner(document) {
  const main = document.querySelector('main')
  if (!main) throw new Error('Expected a semantic main element')
  const banner = document.createElement('aside')
  banner.className = 'preview-banner'
  banner.setAttribute('aria-label', 'Static preview limitations')
  const strong = document.createElement('strong')
  strong.textContent = 'Static preview'
  const span = document.createElement('span')
  span.textContent =
    'These pages were rendered by Express during the build using sample data. Theme colors work in this browser. Live MongoDB cursors, pagination, aggregation, authentication, sessions and API changes require docker compose up --build locally.'
  banner.append(strong, span)
  main.prepend(banner)
}

function renderPreviewStatistics(document) {
  const authors = new Set()
  const categories = new Map()

  for (const article of previewArticles) {
    if (typeof article.author === 'string' && article.author.trim()) {
      authors.add(article.author)
    }

    if (typeof article.category === 'string' && article.category.trim()) {
      categories.set(
        article.category,
        (categories.get(article.category) || 0) + 1
      )
    }
  }

  const total = previewArticles.length

  const categorized = [...categories.values()]
    .reduce((sum, count) => sum + count, 0)

  const average = categories.size
    ? categorized / categories.size
    : 0

  const metrics = {
    'db-stats-total': total,
    'db-stats-authors': authors.size,
    'db-stats-categories': categories.size,
    'db-stats-average': average
  }

  const format = value => new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2
  }).format(value)

  const get = id => {
    const element = document.getElementById(id)

    if (!element) {
      throw new Error('Missing analytics preview element: ' + id)
    }

    return element
  }

  for (const [id, value] of Object.entries(metrics)) {
    get(id).textContent = format(value)
  }

  get('db-stats-status').textContent =
    'Sample statistics calculated during the static build. No live MongoDB aggregation was executed.'

  const list = get('db-category-list')
  list.replaceChildren()

  const entries = [...categories.entries()]
    .sort((left, right) =>
      right[1] - left[1] ||
      left[0].localeCompare(right[0], 'en')
    )
    .slice(0, 20)

  for (const [category, count] of entries) {
    const row = document.createElement('li')
    row.className = 'db-category-row'

    const meta = document.createElement('div')
    meta.className = 'db-category-meta'

    const label = document.createElement('span')
    label.textContent = category

    const value = document.createElement('strong')
    value.textContent = format(count)

    const meter = document.createElement('progress')
    meter.className = 'db-category-meter'
    meter.max = total
    meter.value = count

    meter.setAttribute(
      'aria-label',
      category + ': ' + count + ' of ' + total + ' sample articles'
    )

    meta.append(label, value)
    row.append(meta, meter)
    list.append(row)
  }

  list.hidden = entries.length === 0

  const empty = get('db-stats-empty')
  empty.hidden = entries.length > 0
  empty.textContent = 'No sample categories available.'
}

function prepare(html, isDashboard = false) {
  const dom = new JSDOM(html)
  const document = dom.window.document

  makeThemeControlsClientOnly(document)
  if (isDashboard) disableServerControls(document)

  const databaseOverview = document.querySelector('.database-overview')
  if (databaseOverview) {
    document.querySelector('.page-heading .eyebrow').textContent =
      'MONGODB · STATIC PREVIEW'
    document.querySelector('.page-heading .lead').textContent =
      'Explore sample collection statistics, cursor controls and document cards. Live MongoDB queries require the local Express application.'
    document.querySelector('.database-status').textContent =
      'Static sample data'
    const access = document.querySelector('#database-access')
    if (access) access.textContent = 'Static read-only preview'

    const authStatus = document.querySelector('#db-auth-status')
    if (authStatus) {
      authStatus.textContent = 'Static preview. Local Express is required for authentication.'
    }

    const feedback = document.querySelector('#db-feedback')
    if (feedback) {
      feedback.textContent = 'Live queries, cursor streaming, pagination, aggregation and writes require the local server.'
    }

    renderPreviewStatistics(document)

    const staticText = {
      '.db-session .db-hint': 'Session renewal is available only in the local application.',
      '.db-session a.db-button': 'View authentication preview',
      '#db-analytics-title + .db-hint': 'These statistics are calculated from sample documents during the static build.',
      '#db-cursor-title + .db-hint': 'The cursor interface is shown for demonstration. Start Express locally to stream documents and load paginated results.',
      '#db-cursor-status': 'Static preview. Live cursor operations are disabled.',
      '#db-stream-output': 'Static preview: no NDJSON stream executed. Start the local Express server to receive documents incrementally.',
      '#db-limit-hint': 'Live streaming supports 1–10,000 documents. Pagination supports 1–100 documents per page. These controls are disabled in the static preview.',
      '#db-query-title + .db-hint': 'Search and projection require local Express.',
      '#db-operation-title + .db-hint': 'Document operations are disabled in this static preview.',
      '#db-operation-hint': 'Run docker compose up --build locally to load and execute example requests.',
      '#db-request': 'Example: GET /articles/database/cursor?sort=_id&order=asc&limit=20',
      '#db-response': 'Static preview: no live API response.',
      '.db-inspector a.db-button': 'Reload sample documents',
      '.db-inspector a.db-button + .db-hint': 'These sample cards do not reflect live database changes.',
      '[aria-labelledby="records-title"] > .db-hint': 'Showing ' + previewArticles.length + ' sample documents.'
    }
    for (const [selector, message] of Object.entries(staticText)) {
      const node = document.querySelector(selector)
      if (!node) throw new Error('Missing database preview element: ' + selector)
      node.textContent = message
    }

    for (const element of document.querySelectorAll(
      '#database-workspace input, #database-workspace select, #database-workspace textarea, #database-workspace button'
    )) {
      element.disabled = true
      element.title = 'Requires the locally running Express server'
    }
    document.querySelectorAll('.database-card .record-id').forEach(node => {
      node.textContent = node.textContent.replace('ObjectId:', 'Sample ObjectId:')
    })
  }

  // Never load the live demo client: its fetch calls would target GitHub Pages.
  for (const script of document.querySelectorAll('script[src]')) {
    if ([
      '/assets/js/demo.js',
      '/assets/js/database.js'
    ].includes(script.getAttribute('src'))) script.remove()
  }
  previewBanner(document)

  for (const element of document.querySelectorAll('[href], [src]')) {
    for (const attribute of ['href', 'src']) {
      const url = element.getAttribute(attribute)
      if (url?.startsWith('/') && !url.startsWith('//')) {
        element.setAttribute(attribute, staticUrl(url))
      }
    }
  }

  const script = document.createElement('script')
  script.src = BASE + '/assets/js/pages-preview.js'
  script.defer = true
  document.head.append(script)

  if (document.querySelector(
    'script[src$="/assets/js/demo.js"], script[src$="/assets/js/database.js"]'
  )) {
    throw new Error('Live backend JavaScript must not be loaded in static preview')
  }
  return '<!DOCTYPE html>\n' + document.documentElement.outerHTML + '\n'
}

async function savePage(relative, html, isDashboard = false) {
  const file = join(OUTPUT, relative, 'index.html')
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, prepare(html, isDashboard), 'utf8')
}

const previewCss = String.raw`
/* Static GitHub Pages preview; never applied to the local Express app. */
.preview-banner {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  margin: 0 0 24px;
  padding: 15px 18px;
  border: 1px solid var(--line);
  border-left: 4px solid var(--brand);
  border-radius: 12px;
  background: var(--surface);
  color: var(--ink);
  line-height: 1.55;
  font-size: 0.9rem;
}
.preview-banner strong { flex: 0 0 auto; color: var(--brand-dark); }
.preview-banner span { color: var(--muted); }
.preview-disabled-note {
  margin-top: 16px;
  color: var(--muted);
  font-size: 0.89rem;
}
#auth-form :disabled, .demo-tabs button:disabled,
#check-access:disabled, #session-check:disabled, #session-reset:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
@media (max-width: 650px) {
  .preview-banner { flex-direction: column; gap: 4px; }
}
`;

let exitCode = 0
try {
  await waitForServer()
  await rm(OUTPUT, { recursive: true, force: true })
  await mkdir(OUTPUT, { recursive: true })
  await cp(resolve('src/public'), join(OUTPUT, 'assets'), { recursive: true })
  await cp(resolve('src/public/favicon.ico'), join(OUTPUT, 'favicon.ico'))
  for (const name of ['demo.js', 'database.js']) {
    await rm(join(OUTPUT, 'assets/js', name))
  }

  const cssFile = join(OUTPUT, 'assets/css/styles.css')
  await writeFile(cssFile, (await readFile(cssFile, 'utf8')) + previewCss, 'utf8')

  const client = await readFile(resolve('scripts/pages-preview.js'), 'utf8')
  await writeFile(join(OUTPUT, 'assets/js/pages-preview.js'), client, 'utf8')

  const dashboard = await (await get('/demo')).text()
  await savePage('', dashboard, true)
  await savePage('demo', dashboard, true)
  await savePage('demo/icon', await (await get('/demo/icon')).text())

  const users = await (await get('/users', 'application/json')).json()
  const articles = await (await get('/articles', 'application/json')).json()
  if (!Array.isArray(users) || !Array.isArray(articles)) {
    throw new Error('Expected JSON collections from Express')
  }

  await savePage('users', await (await get('/users')).text())
  await savePage('articles', await (await get('/articles')).text())
  await savePage('articles/database', await (await get('/articles/database')).text())

  for (const user of users) {
    const id = safeSegment(user.id)
    await savePage('users/' + id, await (await get('/users/' + id)).text())
  }
  for (const article of articles) {
    const id = safeSegment(article.id)
    await savePage('articles/' + id, await (await get('/articles/' + id)).text())
  }

  console.log('Exported static dashboard, icon, and ' +
    (3 + users.length + articles.length) + ' PUG/EJS pages into .pages-dist')
  console.log('MongoDB statistics use sample documents; live database and auth/session actions are disabled; themes are client-only.')
} catch (error) {
  exitCode = 1
  console.error('Static Pages export failed:', error)
} finally {
  await new Promise((done) => server.close(() => done()))
}
process.exitCode = exitCode
