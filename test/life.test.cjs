const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { compileFunction } = require('node:vm')

const source = ['mechanics', 'microbes', 'plants', 'volvox', 'water', 'frames', 'optics']
  .map((file) => readFileSync(join(__dirname, '..', file + '.js'), 'utf8'))
  .join('\n')
const { Pond, SlideFrames, founderGenes, randomStream, shapeCell, updateHull, divisionTime,
  vacuoleRadius, offset, SPINE } = compileFunction(source + `
  return {Pond, SlideFrames, founderGenes, randomStream, shapeCell, updateHull, divisionTime,
    vacuoleRadius, offset, SPINE}`)()

const dt = 1 / 30
function isolate(form) {
  const p = new Pond(1000, 560, 3)
  const bell = p.cells.find((c) => c.stalk)
  p.cells = []
  p.volvox = []
  p.food = []
  p.silt = []
  p.microbes = null
  p.nextBear = p.nextSediment = Infinity
  p.foodClock = -100
  const c = form === 'bell' ? bell : p.spawn(founderGenes(randomStream(275), form), 500, 280, 0, 1, 40)
  p.cells = [c]
  p.beds = c.stalk ? [c.stalk.bed] : []
  c.senseIn = 100
  c.energy = c.reserve * 1.24
  return { p, c }
}

test('division follows the furrow, preserves projected size and starts two independent poses', () => {
  for (const form of ['ciliate', 'amoeba', 'desmid', 'flagellate', 'diatom']) {
    const { p, c } = isolate(form)
    c.x = 1
    c.splitIn = divisionTime
    shapeCell(c, 0)
    updateHull(c)
    const frames = new SlideFrames()
    frames.capture(p)
    const { x, y, length, width, cos, sin, bound } = c
    const axis = c.membrane?.axis
    assert(p.divide(c, Infinity) > 0)
    const d = p.cells[1]
    const dx = offset(c.x - d.x, p.width), dy = offset(c.y - d.y, p.height)
    const along = dx * cos + dy * sin, across = dy * cos - dx * sin
    if (axis) assert(Math.abs(along * axis.y - across * axis.x) < 1e-6)
    else if (c.plan.glass || c.plan.flag) assert(Math.abs(along) < 1e-6)
    else assert(Math.abs(across) < 1e-6)
    assert(Math.abs(offset(c.x - x, p.width) + offset(d.x - x, p.width)) < 1e-6)
    assert(Math.abs(c.y + d.y - 2 * y) < 1e-6)
    assert(Math.abs(c.length * c.width + d.length * d.width - length * width) < 1e-6)
    assert(Math.hypot(dx, dy) / 2 < bound)
    const halves = frames.sample(p, 0.3).cells
    assert.equal(halves[0].x, c.x, 'no whole-parent ghost after separation')
    assert.equal(halves[1].x, d.x)
    assert(c.nodes.concat(d.nodes).every((n) => !n.vx && !n.vy))
  }
})

test('amoeba constriction conserves the area enclosed by its actual membrane', () => {
  const { c } = isolate('amoeba')
  const ring = c.membrane.sectors
  function area() {
    return ring.reduce((sum, s, i) => {
      const a = s.surface, b = ring[(i + 1) % ring.length].surface
      return sum + a.x * b.y - a.y * b.x
    }, 0) * 0.5
  }
  const initial = area()
  for (let step = 1; step <= 90; step++) {
    c.splitIn = step * dt
    shapeCell(c, dt)
    assert(Math.abs(area() / initial - 1) < 1e-6)
  }
  const radii = ring.map((s) => Math.hypot(s.surface.x, s.surface.y))
  assert(Math.max(...radii) > 6 * Math.min(...radii))
})

test('a hatchling starts at shell scale, extends smoothly and cannot divide as a worm', () => {
  const { p, c } = isolate('worm')
  p.cells = []
  const plan = c.plan
  const f = {
    value: plan.reserve * 0.86, x: 230, y: 170, angle: 0.87,
    resting: { hatchAt: 0, genes: c.genes, plan, lineage: c.lineage },
  }
  p.food = [f]
  const size = 2.2 + 1.3 * Math.sqrt(f.value)
  p.hatchRestingStages(0, Infinity)
  const child = p.cells[0]
  assert.equal(child.angle, f.angle)
  assert(child.length <= size * 1.16 && child.width <= size * 0.87)
  for (let i = 0; i < 100; i++) {
    const previous = child.length
    p.step(dt)
    assert(child.length >= previous && child.length - previous < child.adultLength * 0.02)
  }
  assert(child.length > plan.length * 0.63)
  child.age = 40
  child.energy = child.reserve * 1.25
  for (let i = 0; i < 100; i++) p.step(dt)
  assert.equal(p.cells.length, 1)
  assert.equal(child.splitIn, 0)
})

test('a closed bell cannot eat, and its open current draws in the centre and discharges sideways', () => {
  const { p, c } = isolate('bell')
  const s = c.stalk, head = c.nodes[0], base = c.nodes[SPINE - 1]
  s.contract = 1
  c.x = s.x + c.cos * s.length * 0.21 - base.wx
  c.y = s.y + c.sin * s.length * 0.21 - base.wy
  c.energy = c.reserve * 0.4
  p.addFood(c.x + head.wx + c.cos * head.r, c.y + head.wy + c.sin * head.r, 0.4, c.genes.diet)
  p.step(dt)
  assert.equal(p.food[0].value, 0.4)
  assert(p.feedingColumns.every((column) => !column.length))
  s.contract = 0
  p.step(dt)
  p.fluid.u.fill(0)
  p.fluid.v.fill(0)
  function speed(v) {
    const flow = p.particleFlow(s.flowX - v * c.sin * s.reach, s.flowY + v * c.cos * s.reach, {})
    return flow.x * c.cos + flow.y * c.sin
  }
  assert(speed(0) < 0)
  assert(speed(0.73) > 0 && speed(-0.73) > 0)
  assert.equal(speed(1.5), 0)
  const centre = p.particleFlow(s.flowX, s.flowY, {})
  const copy = p.particleFlow(s.flowX - p.width, s.flowY + p.height, {})
  assert(Math.hypot(centre.x - copy.x, centre.y - copy.y) < 1e-8)
})

test('vacuoles pulse alternately and interpolate at inspection speed', () => {
  const { p, c } = isolate('ciliate')
  const frames = new SlideFrames()
  c.phase = c.age = 0
  const cycle = 5.5 + 4.5 * c.genes.markings
  assert(vacuoleRadius(c, 0) < vacuoleRadius(c, 1))
  c.age = cycle / 2
  assert(vacuoleRadius(c, 0) > vacuoleRadius(c, 1))
  frames.capture(p)
  c.age += dt
  assert(Math.abs(frames.sample(p, 0.25).cells[0].age - (cycle / 2 + dt * 0.25)) < 1e-10)
})

test('a small cell squeezed against a larger one separates over several steps', () => {
  const { p, c } = isolate('flagellate')
  const other = p.spawn(founderGenes(randomStream(201), 'ciliate'), c.x, c.y + 1, 0, 2, 40)
  c.angle = other.angle = 0
  c.cooldown = other.cooldown = 1
  updateHull(c)
  updateHull(other)
  const { x, y } = c
  p.collide()
  const first = Math.hypot(c.x - x, c.y - y)
  assert(first > 0 && first <= c.length * 0.1)
  for (let i = 0; i < 15; i++) p.collide()
  assert(Math.hypot(c.x - x, c.y - y) > first * 2)
})

test('a gliding diatom slows to a stop before reversing along its own axis', () => {
  const { p, c } = isolate('diatom')
  let stopped = false, backwards = false, previous = 1
  for (let i = 0; i < 1800; i++) {
    p.step(dt)
    const speed = c.vx * c.cos + c.vy * c.sin
    if (Math.abs(speed) < 0.1) stopped = true
    if (speed < -1) backwards = true
    assert(Math.abs(c.glide.drive - previous) < 0.25)
    previous = c.glide.drive
  }
  assert(stopped && backwards)
})
