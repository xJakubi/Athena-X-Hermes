// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { isFree } from './ground'

const FIGURE = { height: 90, width: 60 }
const AT = { x: 400, y: 500 }

beforeEach(() => {
  vi.stubGlobal('innerWidth', 1200)
  vi.stubGlobal('innerHeight', 900)
})

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'elementFromPoint')
})

function under(html: string, hit: string) {
  document.body.innerHTML = html
  document.elementFromPoint = () => document.querySelector(hit)
}

it('stands on an empty page', () => {
  under('<main></main>', 'main')
  expect(isFree(AT, FIGURE)).toBe(true)
})

// The words of the thinking wall let the pointer through, so only the stage under them is found.
it('keeps off the live stage, even where only its ground answers', () => {
  under('<div class="live-stage"><div class="wall"></div></div>', '.live-stage')
  expect(isFree(AT, FIGURE)).toBe(false)
  under('<div class="live-stage"><div class="wall"></div></div>', '.wall')
  expect(isFree(AT, FIGURE)).toBe(false)
})
