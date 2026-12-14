import {
  describe, expect, test,
  beforeEach, afterEach, vi
} from 'vitest'
import request from 'supertest'
import { app } from '../app.mjs'

const ROUTE = '/articles/database'

let document

function get(id) {
  return document.getElementById(id)
}

beforeEach(async () => {
  app.locals.database = {
    databaseName: 'express_studio_hw09',
    collection: vi.fn().mockReturnValue({
      find: vi.fn().mockReturnValue({
        toArray: vi.fn().mockResolvedValue([])
      })
    })
  }

  const response = await request(app)
    .get(ROUTE)
    .expect(200)

  document = new DOMParser().parseFromString(
    response.text,
    'text/html'
  )
})

afterEach(() => {
  delete app.locals.database
})

describe('HW09 workspace branding and structure', () => {
  test('renders the HW09 page title', () => {
    expect(document.title)
      .toBe('MongoDB | Express Homework 09')
  })

  test('renders the E9 brand mark', () => {
    expect(document.querySelector('.brand-mark').textContent)
      .toBe('E9')
  })

  test('renders the HW09 database name', () => {
    expect(document.querySelector('.database-meta').textContent)
      .toContain('express_studio_hw09')
  })

  test('provides a single main landmark and page heading', () => {
    expect(document.querySelectorAll('main')).toHaveLength(1)
    expect(document.querySelectorAll('h1')).toHaveLength(1)
  })

  test('does not contain duplicate element IDs', () => {
    const ids = [...document.querySelectorAll('[id]')]
      .map(element => element.id)

    expect(new Set(ids).size).toBe(ids.length)
  })

  test('preserves the existing query and CRUD forms', () => {
    expect(get('db-query-form')).not.toBeNull()
    expect(get('db-operation-form')).not.toBeNull()

    expect(get('db-operation').options).toHaveLength(7)
  })
})

describe('HW08 cursor explorer accessibility', () => {
  test('provides an accessible cursor section', () => {
    const section = get('db-cursor-title').closest('section')

    expect(section.getAttribute('aria-labelledby'))
      .toBe('db-cursor-title')
  })

  test.each([
    'db-sort',
    'db-order',
    'db-limit',
    'db-skip'
  ])('provides a label for %s', id => {
    expect(document.querySelector(`label[for="${id}"]`))
      .not.toBeNull()
  })

  test('provides all supported sort fields', () => {
    const values = [...get('db-sort').options]
      .map(option => option.value)

    expect(values).toEqual([
      '_id', 'title', 'category', 'author'
    ])
  })

  test('provides ascending and descending order', () => {
    const values = [...get('db-order').options]
      .map(option => option.value)

    expect(values).toEqual(['asc', 'desc'])
  })

  test('configures bounded integer limit input', () => {
    const limit = get('db-limit')

    expect(limit.type).toBe('number')
    expect(limit.min).toBe('1')
    expect(limit.max).toBe('10000')
    expect(limit.step).toBe('1')
    expect(limit.value).toBe('20')
    expect(limit.required).toBe(true)
  })

  test('configures bounded integer skip input', () => {
    const skip = get('db-skip')

    expect(skip.type).toBe('number')
    expect(skip.min).toBe('0')
    expect(skip.max).toBe('10000')
    expect(skip.step).toBe('1')
    expect(skip.value).toBe('0')
    expect(skip.required).toBe(true)
  })

  test('explains different streaming and pagination limits', () => {
    const hintId = get('db-limit')
      .getAttribute('aria-describedby')

    const hint = get(hintId)

    expect(hint).not.toBeNull()
    expect(hint.textContent).toContain('1–10,000')
    expect(hint.textContent).toContain('1–100')
  })

  test('disables cursor controls before initialization', () => {
    expect(get('db-cursor-fields').disabled).toBe(true)
    expect(get('db-stream').matches(':disabled')).toBe(true)
    expect(get('db-load-page').matches(':disabled')).toBe(true)
  })

  test('disables initial page navigation', () => {
    expect(get('db-prev-page').disabled).toBe(true)
    expect(get('db-next-page').disabled).toBe(true)
  })

  test('keeps the cancellation button outside the busy fieldset', () => {
    const cancel = get('db-cancel-stream')

    expect(cancel.disabled).toBe(true)
    expect(cancel.type).toBe('button')
    expect(cancel.closest('fieldset')).toBeNull()
  })

  test('uses explicit button types', () => {
    expect(get('db-load-page').type).toBe('submit')

    for (const id of [
      'db-stream',
      'db-prev-page',
      'db-next-page',
      'db-cancel-stream'
    ]) {
      expect(get(id).type).toBe('button')
    }
  })

  test('provides accessible streaming status', () => {
    expect(get('db-cursor-status').getAttribute('role'))
      .toBe('status')
  })

  test('initializes streaming counters to zero', () => {
    expect(get('db-stream-count').textContent).toBe('0')
    expect(get('db-preview-count').textContent).toBe('0')
  })

  test('provides a keyboard-focusable streaming preview', () => {
    const output = get('db-stream-output')

    expect(output.tagName).toBe('PRE')
    expect(output.tabIndex).toBe(0)
    expect(output.textContent)
      .toBe('No stream executed yet.')
  })
})

describe('HW08 aggregation dashboard accessibility', () => {
  test('provides an accessible analytics section', () => {
    const section = get('db-analytics-title').closest('section')

    expect(section.getAttribute('aria-labelledby'))
      .toBe('db-analytics-title')
  })

  test('disables aggregation before client initialization', () => {
    expect(get('db-load-stats').disabled).toBe(true)
    expect(get('db-load-stats').type).toBe('button')
  })

  test.each([
    'db-stats-total',
    'db-stats-authors',
    'db-stats-categories',
    'db-stats-average'
  ])('provides an uninitialized KPI for %s', id => {
    const metric = get(id)

    expect(metric.tagName).toBe('DD')
    expect(metric.closest('dl')).not.toBeNull()
    expect(metric.previousElementSibling.tagName).toBe('DT')
    expect(metric.textContent).toBe('—')
  })

  test('provides accessible aggregation feedback', () => {
    expect(get('db-stats-status').getAttribute('role'))
      .toBe('status')
  })

  test('does not display fabricated initial statistics', () => {
    const list = get('db-category-list')

    expect(list.hidden).toBe(true)
    expect(list.children).toHaveLength(0)
    expect(get('db-stats-empty').textContent)
      .toBe('No aggregation executed yet.')
  })

  test('provides an accessible category breakdown list', () => {
    const list = get('db-category-list')

    expect(list.tagName).toBe('UL')
    expect(list.getAttribute('aria-label'))
      .toBe('Category statistics')
  })
})

describe('HW08 workspace semantic integrity', () => {
  test.each([
    'aria-labelledby',
    'aria-describedby'
  ])('resolves every %s reference', attribute => {
    for (const element of document.querySelectorAll(
      `[${attribute}]`
    )) {
      const references = element
        .getAttribute(attribute)
        .trim()
        .split(/\s+/)

      for (const id of references) {
        expect(get(id), `Missing reference: ${id}`)
          .not.toBeNull()
      }
    }
  })

  test('associates every explicit label with a control', () => {
    for (const label of document.querySelectorAll('label[for]')) {
      expect(get(label.htmlFor)).not.toBeNull()
    }
  })

  test('does not contain nested forms', () => {
    expect(document.querySelector('form form')).toBeNull()
  })

  test('preserves the HTTP inspector', () => {
    expect(get('db-request').tagName).toBe('PRE')
    expect(get('db-response').tagName).toBe('PRE')
    expect(get('db-response').tabIndex).toBe(0)
    expect(get('db-feedback').getAttribute('role'))
      .toBe('status')
  })
})
