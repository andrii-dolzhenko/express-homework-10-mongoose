import { describe, expect, test } from 'vitest'
import request from 'supertest'
import { app } from '../app.mjs'

const pages = ['/users', '/users/test-user-1', '/articles', '/articles/test-article-1']

describe('HW04 static favicon', () => {
  test.each(pages)('GET %s references /favicon.ico', async (url) => {
    const response = await request(app).get(url).set('Accept', 'text/html')
    expect(response.status).toBe(200)
    expect(response.text).toContain('href="/favicon.ico"')
    expect(response.text).toContain('href="/assets/favicon.svg"')
  })

  test('favicon.ico is served as a nonempty ICO file', async () => {
    const response = await request(app).get('/favicon.ico')
    expect(response.status).toBe(200)
    expect(response.headers['content-type']).toMatch(/^image\/(vnd\.microsoft\.icon|x-icon)/)
    expect(response.body.length).toBeGreaterThan(100)
    expect(response.body.readUInt16LE(0)).toBe(0)
    expect(response.body.readUInt16LE(2)).toBe(1)
    const count = response.body.readUInt16LE(4)
    const sizes = Array.from({ length: count }, (_, index) => {
      const offset = 6 + index * 16
      const width = response.body[offset] || 256
      const height = response.body[offset + 1] || 256
      expect(width).toBe(height)
      return width
    })
    expect(sizes.sort((a, b) => a - b)).toEqual([16, 32, 48, 64, 128, 256])
  })
})
