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

test('plant exposure lifts green and amber edges selectively, leaving neutral debris alone', () => {
  const sample = new Uint8ClampedArray(20 * 4)
  for (let x = 0; x < 20; x++) {
    sample.set([255, 255, 255, 255], 4 * x)
  }
  sample.set([133, 133, 133, 255], 8)
  for (let x = 6; x < 11; x++) sample.set([70, 113, 24, 255], x * 4)
  for (let x = 12; x < 18; x++) sample.set([155, 103, 32, 255], x * 4)
  const original = sample.slice(), halo = new Uint8ClampedArray(sample.length)
  scatterPixels(original, 20, 1, 1, true)
  scatterPixels(sample, 20, 1, 1, true, halo)

  assert.deepEqual(sample.slice(0, 16), original.slice(0, 16))
  assert(halo.slice(0, 16).every((value) => value === 0))
  const green = 6 * 4, gold = 12 * 4
  assert(sample[green + 1] > original[green + 1])
  assert(sample[green + 1] > sample[green] && sample[green] > sample[green + 2])
  assert(sample[gold] > original[gold] && sample[gold] > sample[gold + 1])
  assert(halo[green + 1] > halo[green] && halo[gold] > halo[gold + 1])
  assert(sample[8 * 4 + 1] <= original[8 * 4 + 1], 'flat areas retain a darker body')
})
