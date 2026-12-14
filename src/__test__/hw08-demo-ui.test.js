import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { JSDOM } from 'jsdom'

const css = readFileSync(
  resolve(process.cwd(), 'src/public/css/demo.css'),
  'utf8'
)

const styles = readFileSync(
  resolve(process.cwd(), 'src/public/css/styles.css'),
  'utf8'
)

const client = readFileSync(
  resolve(process.cwd(), 'src/public/js/demo.js'),
  'utf8'
)

function luminance(hex) {
  const channels = hex.replace('#', '')
    .match(/.{2}/g)
    .map(value => parseInt(value, 16) / 255)
    .map(value => value <= 0.04045
      ? value / 12.92
      : ((value + 0.055) / 1.055) ** 2.4
    )

  return (
    channels[0] * 0.2126 +
    channels[1] * 0.7152 +
    channels[2] * 0.0722
  )
}

function contrast(first, second) {
  const values = [
    luminance(first),
    luminance(second)
  ].sort((a, b) => b - a)

  return (values[0] + 0.05) / (values[1] + 0.05)
}

const dom = new JSDOM('<!doctype html><html></html>')

const sheet = dom.window.document.createElement('style')

sheet.textContent = css

dom.window.document.head.append(sheet)

function rule(selector) {
  const result = [...sheet.sheet.cssRules]
    .find(item => item.selectorText === selector)

  expect(result).toBeDefined()

  return result.style
}

function token(block, name) {
  const match = block.match(
    new RegExp(`${name}:\\s*(#[a-f0-9]{6})`, 'i')
  )

  expect(match).not.toBeNull()

  return match[1]
}

const light = styles.match(/:root\s*\{([^}]+)\}/)[1]

const dark = styles.match(
  /html\[data-theme="dark"\]\s*\{([^}]+)\}/
)[1]

describe('HW08 metadata contrast', () => {
  it('uses theme-aware metadata label colors', () => {
    expect(rule('.status-meta dt').color)
      .toBe('var(--muted)')
  })

  it('uses theme-aware metadata value colors', () => {
    expect(rule('.status-meta dd').color)
      .toBe('var(--ink)')
  })

  for (const [theme, block] of [
    ['light', light],
    ['dark', dark]
  ]) {
    for (const name of ['--muted', '--ink']) {
      it(`${theme}: ${name} meets AA text contrast`, () => {
        expect(
          contrast(
            token(block, name),
            token(block, '--surface')
          )
        ).toBeGreaterThanOrEqual(4.5)
      })
    }
  }

  it('preserves session card label colors', () => {
    expect(rule('.status-card .status-meta dt').color)
      .toBe('#bbd2df')
  })

  it('preserves session card value colors', () => {
    expect(rule('.status-card .status-meta dd').color)
      .toBe('#f4fcff')
  })

  it('allows long metadata values to wrap', () => {
    const style = rule('.status-meta dd')

    expect(style.getPropertyValue('min-width')).toBe('0')
    expect(style.getPropertyValue('overflow-wrap'))
      .toBe('anywhere')
  })
})

describe('HW08 authenticated email typography', () => {
  it('uses compact authenticated typography', () => {
    const style = rule(
      '.auth-state-label.is-authenticated'
    )

    expect(style.getPropertyValue('font-size'))
      .toBe('clamp(0.95rem, 2vw, 1.1rem)')
  })

  it('preserves wrapping for long email addresses', () => {
    expect(
      rule('.auth-state-label')
        .getPropertyValue('overflow-wrap')
    ).toBe('anywhere')
  })

  it('toggles authenticated typography with session state', () => {
    expect(client).toContain(
      "authState.classList.toggle('is-authenticated', authorized)"
    )
  })
})
