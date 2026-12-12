const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { compileFunction } = require('node:vm')

const source = ['mechanics', 'microbes', 'plants', 'volvox', 'water', 'frames', 'inspection']
  .map((name) => readFileSync(join(__dirname, '..', name + '.js'), 'utf8'))
  .join('\n')
const { Pond, SlideFrames, findSpecimen, specimenKind, specimens, cardCorner } = compileFunction(
  source + '\nreturn {Pond, SlideFrames, findSpecimen, specimenKind, specimens, cardCorner}',
)()

test('organisms and plant material have names and descriptions, excluding bare sediment', () => {
  const seen = new Set()
  for (let seed = 0; seed < 64; seed++) {
    const p = new Pond(1000, 560, seed)
    for (const c of [...p.cells, ...p.volvox, ...p.microbes.agents, ...p.beds]) {
      const kind = specimenKind(c)
      if (c.kind === 'floc' && !c.shape.shells.length) {
        assert.equal(kind, null)
        continue
      }
      seen.add(kind)
      assert.equal(specimens[kind]?.length, 3)
      assert(specimens[kind].every((text) => text.trim()))
    }
  }
  assert.deepEqual(seen, new Set(Object.keys(specimens)))
})

test('the card starts at the top right and stays put until it would obstruct the selection', () => {
  assert.equal(cardCorner(null, 10, 250), 'top')
  assert.equal(cardCorner(null, -25, 80), 'bottom')
  assert.equal(cardCorner('top', -10, 70), 'bottom')
  assert.equal(cardCorner('bottom', 100, 20), 'bottom')
  assert.equal(cardCorner('bottom', 60, -10), 'top')
  for (const side of ['top', 'bottom']) assert.equal(cardCorner(side, -15, -13), side)
})

test('plant selection is click-only and a colony in front takes precedence', () => {
  // Use two round silhouettes with the same centre, one planted and one free.
  class Circle {
    ellipse(x, y, r) {
      Object.assign(this, { x, y, r })
    }
  }
  const Inspection = compileFunction(source + '\nreturn Inspection', ['Path2D'])(Circle)
  const shape = {
    left: -15, top: -15, right: 15, bottom: 15,
    colonies: [{ x: 0, y: 0, radius: 15, aspect: 1, angle: 0 }],
  }
  const plant = { shape, kind: 'colonies', x: 70, y: 50, z: 0, dzdx: 0, dzdy: 0, angle: 0 }
  const scene = { width: 200, height: 100, cells: [], volvox: [], beds: [plant] }
  const ctx = {
    isPointInPath: (path, x, y) => Math.hypot(x - path.x, y - path.y) < path.r,
    isPointInStroke: () => false,
  }
  const rect = { left: 0, top: 0, width: 200, height: 100 }
  const hit = Inspection.prototype.hit.bind({ ctx, scene, rect, view: rect })
  assert.equal(hit(70, 50, false), null)
  assert.equal(hit(70, 50, false, true).plant, plant)
  assert.equal(hit(70, 50, true, true).plant, plant)
  const volvox = { x: 70, y: 50, radius: 20, angle: 0 }
  scene.volvox.push(volvox)
  assert.equal(hit(70, 50, false), volvox)
  assert.equal(hit(70, 50, false, true), volvox)
  assert.equal(hit(70, 50, true, true), volvox)
})

test('inspection keeps the same plant across drift, wrap and interpolated frames', () => {
  const p = new Pond(1000, 560, 4)
  const plant = p.beds.find((b) => b.loose)
  const target = { plant }
  const frames = new SlideFrames()
  plant.x = 999
  frames.capture(p)
  plant.x = 1
  const pose = findSpecimen(frames.sample(p, 0.5), target)
  assert.equal(pose.x, 0)
  assert.equal(pose.shape, plant.shape)
  assert.equal(findSpecimen(p, target), plant)
  p.beds = []
  assert.equal(findSpecimen(p, target), undefined)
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
