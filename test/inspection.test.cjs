const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { compileFunction } = require('node:vm')

const source = ['mechanics', 'microbes', 'plants', 'volvox', 'water', 'frames', 'inspection']
  .map((name) => readFileSync(join(__dirname, '..', name + '.js'), 'utf8'))
  .join('\n')
const { Pond, SlideFrames, findSpecimen, specimenKind, specimens } = compileFunction(
  source + '\nreturn {Pond, SlideFrames, findSpecimen, specimenKind, specimens}',
)()

test('all living forms have a name, taxon and description, including both flagellate forms', () => {
  const seen = new Set()
  for (let seed = 0; seed < 64; seed++) {
    const p = new Pond(1000, 560, seed)
    for (const c of [...p.cells, ...p.volvox, ...p.microbes.agents]) {
      const kind = specimenKind(c)
      seen.add(kind)
      assert.equal(specimens[kind]?.length, 3)
      assert(specimens[kind].every((text) => text.trim()))
    }
  }
  assert.deepEqual(seen, new Set(Object.keys(specimens)))
})

test('inspection tracks an individual across frame interpolation, wrapping and removal', () => {
  const p = new Pond(1000, 560, 26, { tardigrade: true })
  const frames = new SlideFrames()
  for (const group of [p.cells, p.volvox, p.microbes.agents]) {
    const selected = group[0]
    selected.x = p.width - 1
    frames.capture(p)
    selected.x = 1
    group.reverse()
    const current = findSpecimen(frames.sample(p, 0.5), selected)
    assert.equal(current.source, selected)
    assert.equal(current.x, 0)
    assert.equal(findSpecimen(frames.sample(p, 1), selected), selected)
    group.pop()
    assert.equal(findSpecimen(frames.sample(p, 0.5), selected), undefined)
  }
  const microbe = p.microbes.agents[0]
  microbe.value = 0
  assert.equal(findSpecimen(p, microbe), undefined)
})
