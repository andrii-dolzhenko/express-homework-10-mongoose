// Validate the generated preview without running a browser or calling APIs.
import { readdir, readFile, stat } from 'node:fs/promises'
import { resolve, join, extname } from 'node:path'
import { JSDOM } from 'jsdom'

const ROOT = resolve('.pages-dist')
const BASE = (process.env.PAGES_BASE_PATH || '/express-homework-10-mongoose').replace(/\/$/, '')
const ORIGIN = 'https://andrii-dolzhenko.github.io'
const pages = []

async function crawl(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) await crawl(full)
    else if (entry.name === 'index.html') pages.push(full)
  }
}

async function exists(file) {
  try { return (await stat(file)).isFile() } catch { return false }
}

async function main() {
  await crawl(ROOT)
  if (pages.length !== 10) throw new Error('Expected 10 HTML preview pages: ' + pages.length)

  for (const file of pages) {
    const html = await readFile(file, 'utf8')
    const dom = new JSDOM(html)
    const doc = dom.window.document

    if (!doc.querySelector('.preview-banner')) {
      throw new Error('Missing static preview disclaimer: ' + file)
    }
    if (doc.querySelectorAll('script').length !== 1 ||
        doc.querySelector('script')?.getAttribute('src') !== BASE + '/assets/js/pages-preview.js') {
      throw new Error('Live API script found in static preview: ' + file)
    }
    if (doc.querySelector('form.theme-form')) {
      throw new Error('Server-dependent theme form found: ' + file)
    }

    // Only browser-side theme buttons may be interactive in this export.
    for (const control of doc.querySelectorAll('button, input, select, textarea, fieldset')) {
      const themeButton = control.matches('button[type="button"][data-preview-theme], button[type="button"][data-theme-choice]')
      if (themeButton ? control.disabled : !control.disabled) {
        throw new Error('Unexpected control state in ' + file + ': ' + control.outerHTML)
      }
    }

    for (const element of doc.querySelectorAll('[href], [src]')) {
      for (const attr of ['href', 'src']) {
        const value = element.getAttribute(attr)
        if (!value?.startsWith('/') || value.startsWith('//')) continue
        if (!value.startsWith(BASE + '/')) {
          throw new Error('Incorrect preview base path: ' + value)
        }

        const url = new URL(value, ORIGIN)
        const rel = decodeURIComponent(url.pathname.slice(BASE.length + 1))
        const target = join(ROOT, rel)
        const path = rel.endsWith('/') || !extname(rel) ? join(target, 'index.html') : target
        if (!(await exists(path))) {
          throw new Error('Broken preview URL in ' + file + ': ' + value)
        }
      }
    }
  }

  for (const page of ['index.html', 'demo/index.html']) {
    const dashboard = new JSDOM(await readFile(join(ROOT, page), 'utf8')).window.document
    for (const id of ['#auth-submit', '#demo-email', '#demo-password', '#check-access', '#demo-logout', '#session-check', '#session-reset']) {
      if (!dashboard.querySelector(id)?.disabled) {
        throw new Error('Missing or enabled live control in ' + page + ': ' + id)
      }
    }
    if (dashboard.querySelectorAll('.demo-tabs button:disabled').length !== 2 ||
        !dashboard.querySelector('a[href="' + BASE + '/articles/database/"]')) {
      throw new Error('Invalid dashboard preview: ' + page)
    }
  }
  for (const path of ['demo/index.html', 'demo/icon/index.html', 'users/index.html', 'articles/index.html', 'articles/database/index.html']) {
    if (!(await exists(join(ROOT, path)))) throw new Error('Missing static page: ' + path)
  }

  const databasePage = new JSDOM(
    await readFile(join(ROOT, 'articles/database/index.html'), 'utf8')
  ).window.document

  if (databasePage.querySelector('.database-status')?.textContent.trim() !== 'Static sample data') {
    throw new Error('Database preview must identify sample data')
  }

  if (databasePage.querySelectorAll('.database-card').length !== 3) {
    throw new Error('Expected three sample database documents')
  }

  if (!databasePage.querySelector('.database-meta')?.textContent.includes('express_studio_hw10') ||
      databasePage.querySelector('.database-meta')?.textContent.includes('express_studio_hw09')) {
    throw new Error('Expected HW10 sample database name')
  }

  if (!databasePage.body.textContent.includes('Getting Started with Mongoose')) {
    throw new Error('Missing Mongoose sample document')
  }

  if (databasePage.body.textContent.includes('Read successful')) {
    throw new Error('Database preview must not claim a successful live query')
  }

  for (const id of ['db-check-auth', 'db-query-fields', 'db-operation-fields', 'db-execute', 'db-example', 'db-operation', 'db-payload']) {
    if (!databasePage.getElementById(id)?.disabled) {
      throw new Error('Missing or enabled database control: ' + id)
    }
  }
  if (databasePage.querySelector('#db-operation')?.options.length !== 7 ||
      databasePage.querySelector('#db-response')?.textContent !== 'Static preview: no live API response.' ||
      databasePage.querySelector('.db-session .db-hint')?.textContent !== 'Session renewal is available only in the local application.') {
    throw new Error('Invalid database preview content')
  }

  const requireElement = id => {
    const element = databasePage.getElementById(id)

    if (!element) {
      throw new Error('Missing HW10 preview element: ' + id)
    }

    return element
  }

  const expectText = (id, expected) => {
    const actual = requireElement(id).textContent.trim()

    if (actual !== String(expected)) {
      throw new Error(
        'Unexpected preview content for ' + id +
        ': expected ' + expected + ', received ' + actual
      )
    }
  }

  const cards = [...databasePage.querySelectorAll('.database-card')]
  const authors = new Set()
  const categories = new Map()

  for (const card of cards) {
    const author = card.querySelector('.database-author')
      ?.textContent.trim().replace(/^By /, '')

    const category = card.querySelector('.record-kicker')
      ?.textContent.trim()

    if (author) authors.add(author)

    if (category) {
      categories.set(
        category,
        (categories.get(category) || 0) + 1
      )
    }

    if (!card.querySelector('.record-id')
      ?.textContent.startsWith('Sample ObjectId:')) {
      throw new Error('Sample document ID is not identified')
    }
  }

  const categorized = [...categories.values()]
    .reduce((sum, count) => sum + count, 0)

  const average = categories.size
    ? categorized / categories.size
    : 0

  const format = value => new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2
  }).format(value)

  expectText('db-stats-total', format(cards.length))
  expectText('db-stats-authors', format(authors.size))
  expectText('db-stats-categories', format(categories.size))
  expectText('db-stats-average', format(average))

  expectText(
    'db-stats-status',
    'Sample statistics calculated during the static build. No live MongoDB aggregation was executed.'
  )

  const expectedCategories = [...categories.entries()]
    .sort((left, right) =>
      right[1] - left[1] ||
      left[0].localeCompare(right[0], 'en')
    )
    .slice(0, 20)

  const list = requireElement('db-category-list')
  const rows = [...list.children]

  if (rows.length !== expectedCategories.length ||
      list.hidden !== (rows.length === 0)) {
    throw new Error('Invalid static category breakdown')
  }

  if (requireElement('db-stats-empty').hidden !== (rows.length > 0)) {
    throw new Error('Invalid analytics empty state')
  }

  for (const [index, [category, count]] of expectedCategories.entries()) {
    const row = rows[index]
    const meter = row.querySelector('progress')

    if (row.tagName !== 'LI' ||
        row.querySelector('.db-category-meta span')
          ?.textContent !== category ||
        row.querySelector('.db-category-meta strong')
          ?.textContent !== format(count) ||
        !meter ||
        meter.max !== cards.length ||
        meter.value !== count ||
        meter.getAttribute('aria-label') !==
          category + ': ' + count + ' of ' + cards.length + ' sample articles') {
      throw new Error('Invalid static category statistics: ' + category)
    }
  }

  for (const id of [
    'db-load-stats',
    'db-cursor-fields',
    'db-sort',
    'db-order',
    'db-limit',
    'db-skip',
    'db-stream',
    'db-load-page',
    'db-prev-page',
    'db-next-page',
    'db-cancel-stream'
  ]) {
    if (!requireElement(id).disabled) {
      throw new Error('Enabled server-dependent HW10 control: ' + id)
    }
  }

  expectText('db-stream-count', '0')
  expectText('db-preview-count', '0')

  expectText(
    'db-cursor-status',
    'Static preview. Live cursor operations are disabled.'
  )

  expectText(
    'db-stream-output',
    'Static preview: no NDJSON stream executed. Start the local Express server to receive documents incrementally.'
  )

  expectText(
    'db-request',
    'Example: GET /articles/database/cursor?sort=_id&order=asc&limit=20'
  )

  expectText(
    'db-response',
    'Static preview: no live API response.'
  )

  for (const page of ['index.html', 'demo/index.html']) {
    const dom = new JSDOM(
      await readFile(join(ROOT, page), 'utf8')
    )

    try {
      const dashboard = dom.window.document

      if (dashboard.querySelector('.decoration-center')
          ?.textContent.trim() !== 'E10') {
        throw new Error('Incorrect hero branding: ' + page)
      }

      const features = dashboard.querySelector('.demo-tags')
        ?.textContent || ''

      for (const feature of [
        'Docker Compose',
        'Mongoose ODM',
        'Schema Validation',
        'Schema Indexes',
        'NDJSON Streaming',
        'Sort / Limit / Skip',
        'Aggregation Pipeline'
      ]) {
        if (!features.includes(feature)) {
          throw new Error('Missing HW10 feature: ' + feature)
        }
      }
    } finally {
      dom.window.close()
    }
  }

  const previewClient = await readFile(
    join(ROOT, 'assets/js/pages-preview.js'),
    'utf8'
  )

  for (const file of pages) {
    const dom = new JSDOM(await readFile(file, 'utf8'), {
      url: ORIGIN + BASE + '/',
      runScripts: 'outside-only'
    })

    try {
      const doc = dom.window.document

      let networkCalls = 0

      const rejectNetwork = () => {
        networkCalls += 1
        throw new Error('Network request is forbidden in static preview')
      }

      dom.window.fetch = rejectNetwork
      dom.window.XMLHttpRequest = rejectNetwork
      dom.window.WebSocket = rejectNetwork
      dom.window.EventSource = rejectNetwork

      Object.defineProperty(dom.window.navigator, 'sendBeacon', {
        configurable: true,
        value: rejectNetwork
      })

      dom.window.eval(previewClient)

      const controls = [...doc.querySelectorAll(
        '[data-preview-theme], [data-theme-choice]'
      )]

      if (controls.length === 0) {
        throw new Error('Missing preview theme controls: ' + file)
      }

      for (const theme of ['dark', 'light']) {
        const button = controls.find(control =>
          (control.dataset.previewTheme ||
           control.dataset.themeChoice) === theme
        )

        if (!button || button.disabled) {
          throw new Error('Missing enabled theme button: ' + file)
        }

        button.click()

        if (doc.documentElement.dataset.theme !== theme) {
          throw new Error('Theme switching failed: ' + file)
        }

        for (const control of controls) {
          const selected = (control.dataset.previewTheme ||
            control.dataset.themeChoice) === theme

          if (control.getAttribute('aria-pressed') !== String(selected)) {
            throw new Error('Invalid theme accessibility state: ' + file)
          }
        }
      }

      if (networkCalls !== 0 || doc.cookie !== '') {
        throw new Error('Static theme attempted server access: ' + file)
      }
    } finally {
      dom.window.close()
    }
  }

  console.log('Verified fixture-derived analytics and category statistics.')
  console.log('Verified disabled cursor, pagination and aggregation controls.')
  console.log('Verified zero streaming counters and static HTTP inspector.')
  console.log('Verified E10 hero branding and HW10 feature descriptions.')
  console.log('Verified light/dark switching without API calls or cookies.')

  const originalIcon = await readFile(resolve('src/public/favicon.ico'))
  for (const file of ['favicon.ico', 'assets/favicon.ico']) {
    if (!originalIcon.equals(await readFile(join(ROOT, file)))) {
      throw new Error('Favicon differs from source: ' + file)
    }
  }
  for (const file of ['assets/js/demo.js', 'assets/js/database.js']) {
    if (await exists(join(ROOT, file))) throw new Error('Live client exported: ' + file)
  }
  console.log('Verified both dashboards, database controls and favicon integrity.')

  console.log('Verified MongoDB static sample documents.')
  console.log('Verified ' + pages.length + ' HTML pages, disclaimers, disabled actions, and local links.')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
