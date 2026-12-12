const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { compileFunction } = require('node:vm')

const source = ['water', 'brightfield', 'darkfield']
  .map((name) => readFileSync(resolve(__dirname, '..', name + '.js'), 'utf8'))
  .join('\n')
const scatterPixels = compileFunction(source + '; return scatterPixels')()

test('darkfield leaves open water black and resolves a brighter edge on the specimen', () => {
  const pixels = new Uint8ClampedArray(15 * 4)
  for (let x = 0; x < 15; x++) pixels.set(x < 6 ? [216, 232, 223, 255] : [74, 120, 32, 255], x * 4)
  scatterPixels(pixels, 15, 1, 1, false)
  assert.deepEqual(Array.from(pixels.slice(0, 4)), [0, 0, 0, 255])
  const edge = pixels[6 * 4 + 1],
    interior = pixels[10 * 4 + 1]
  assert(edge > interior && interior > pixels[10 * 4] && pixels[10 * 4] > pixels[10 * 4 + 2])
})

test('a clear material adds no light and a golden plastid scatters warm light', () => {
  const pixels = new Uint8ClampedArray([
    255, 255, 255, 255, 255, 255, 255, 255, 171, 111, 30, 255, 171, 111, 30, 255,
  ])
  scatterPixels(pixels, 4, 1, 1, true)
  assert.deepEqual(Array.from(pixels.slice(0, 4)), [0, 0, 0, 255])
  assert(pixels[12] > pixels[13] && pixels[13] > pixels[14] && pixels[14] > 0)
})
