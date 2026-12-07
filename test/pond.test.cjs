const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { compileFunction } = require('node:vm')

// Load the same buildless scripts used by the offline page.
const source = ['mechanics', 'microbes', 'water']
  .map((name) => readFileSync(resolve(__dirname, '..', name + '.js'), 'utf8'))
  .join('\n')
const {
  Pond,
  Fluid,
  founderGenes,
  randomStream,
  updateHull,
  shapeCell,
  swim,
  anchor,
  attach,
  contact,
  edibleTrunk,
  mouthSide,
  forms,
  SPINE,
} = compileFunction(
  source +
    ';return {Pond,Fluid,founderGenes,randomStream,updateHull,shapeCell,swim,anchor,attach,contact,edibleTrunk,mouthSide,forms,SPINE}',
)()

function specimen(pond, form, heading, lineage) {
  const genes = founderGenes(randomStream(260 + lineage), form)
  genes.size = 0.55
  genes.jaw = form === 'worm' ? 0.99 : 0
  const c = pond.spawn(genes, 400, 250, 0, lineage, 32)
  c.angle = heading
  shapeCell(c, 0)
  updateHull(c)
  c.energy = 0.25 * c.reserve
  return c
}

test('all seven forms seed a drop, only the small flagellates have a propulsive filament', () => {
  for (const seed of [1, 24, 318, 8001]) {
    const p = new Pond(1000, 560, seed)
    assert.equal(new Set(p.cells.map((c) => c.genes.form)).size, forms.length)
    for (const c of p.cells) {
      assert.equal(c.tail.length > 0, c.genes.form === 'flagellate')
      if (c.tail.length) assert(c.adultLength <= 31)
    }
    assert.equal(p.beds.filter((b) => b.loose).length, 2)
  }
})

test('nose-to-nose contact is solid but cannot be a feeding site', () => {
  const p = new Pond(1000, 560, 4)
  const a = specimen(p, 'worm', 0, 901),
    b = specimen(p, 'diatom', Math.PI, 902)
  const ha = a.nodes[0],
    hb = b.nodes[0]
  b.x = a.x + ha.wx - hb.wx + ha.r + hb.r - 0.28
  b.y = a.y + ha.wy - hb.wy
  const hit = contact(a, b, b.x - a.x, b.y - a.y)
  assert(hit?.separation)
  assert.equal(hit.mealA, null)
})

test('a flesh contact removes tissue locally and an outward-facing mouth stops feeding', () => {
  const p = new Pond(1000, 560, 23)
  const a = specimen(p, 'worm', Math.PI / 2, 901),
    b = specimen(p, 'diatom', 0, 902)
  const i = 5,
    t = 0.5
  const from = attach(a, 1, 0, 0, 1),
    to = attach(b, i, t, 0, -1)
  const pa = anchor(a, from),
    pb = anchor(b, to)
  a.x = b.x + pb.x - pa.x
  a.y = b.y + pb.y - pa.y
  assert(edibleTrunk(b, i, t))
  assert(mouthSide(a, 1, 0, 0, 1))
  const link = { hunter: a, prey: b, from, to, strain: 0, miss: 0 }
  a.grip = b.grip = link
  const start = a.energy
  assert(p.grapple(link, 1 / 30))
  assert(a.energy > start)
  assert(b.tissue[4] < 1 && b.tissue[5] < 1)
  for (const j of [0, 1, 8, 9, 10]) assert.equal(b.tissue[j], 1)
  const health = b.health
  a.angle += Math.PI
  updateHull(a)
  const turned = anchor(a, from)
  a.x = b.x + pb.x - turned.x
  a.y = b.y + pb.y - turned.y
  for (let tick = 0; tick < 5; tick++) {
    if (!p.grapple(link, 1 / 30)) break
  }
  assert.equal(b.health, health)
  assert.equal(a.grip, null)
  for (let tick = 0; tick < 500; tick++) p.consume(a, b, 0.033, to)
  assert(b.health > 0.5, 'a stationary attachment cannot drain the entire animal')
})

test('flagellar strokes make forward progress between frames of a free run', () => {
  for (const seed of [901, 1404, 2409]) {
    const p = new Pond(1300, 750, 3),
      c = specimen(p, 'flagellate', 0, seed)
    p.food = []
    p.microbes.agents = []
    p.cells = [c]
    c.mode = 'grazing'
    c.senseIn = 1e6
    const center = () =>
      c.nodes
        .slice(0, c.nodeCount)
        .reduce((s, n, i) => [s[0] + (c.x + n.wx) * c.weights[i], s[1] + (c.y + n.wy) * c.weights[i]], [0, 0])
    let previous = center(),
      progress = 0
    for (let i = 0; i < 180; i++) {
      const co = c.cos,
        si = c.sin
      c.target = { x: c.x + co * 150, y: c.y + si * 150, value: 1 }
      p.move(c, 1 / 30)
      p.fluid.step(1 / 30)
      const pos = center(),
        advance = ((pos[0] - previous[0]) * co + (pos[1] - previous[1]) * si) / c.length
      if (i >= 30) {
        assert(advance >= -0.0005)
        progress += advance
      }
      previous = pos
    }
    assert(progress / 5 > 0.4)
  }
})

test('passive cells advect with uniform water, without propelling themselves', () => {
  const p = new Pond(1000, 560, 102),
    c = specimen(p, 'desmid', 0.37, 5),
    fluid = new Fluid(1000, 560)
  fluid.u.fill(2.5)
  fluid.v.fill(-1.6)
  shapeCell(c, 0)
  swim(c, fluid, 0, 1 / 30)
  assert(Math.abs(c.vx - 2.5) < 1e-5 && Math.abs(c.vy + 1.6) < 1e-5 && Math.abs(c.spin) < 1e-7)
})

test('dissolved material is conserved in transport and bacteria divide by consuming it', () => {
  const p = new Pond(1000, 560, 8),
    m = p.microbes
  p.beds = []
  const total = () => m.solute.reduce((a, b) => a + b, 0)
  const before = total()
  p.fluid.u.fill(4)
  p.fluid.v.fill(-1.2)
  m.transport(p, 0.13)
  assert(Math.abs(total() - before) < 1e-4)
  assert(Math.min(...m.solute) >= 0)
  const bug = m.agents[0]
  m.agents = [bug]
  m.solute.fill(1)
  bug.value = bug.base * 1.81
  m.step(p, 1 / 30)
  assert.equal(m.agents.length, 2)
  assert(total() < m.solute.length)
  const stock = total(),
    count = m.agents.length
  p.resize(500, 1120)
  assert.equal(m.agents.length, count)
  assert(Math.abs(total() - stock) < 0.002)
  assert.equal(crossedBounds(p), false)
})

function crossedBounds(p) {
  return [p.cells, p.food, p.silt, p.microbes.agents, p.beds].some((group) =>
    group.some((c) => !Number.isFinite(c.x + c.y) || c.x < 0 || c.x >= p.width || c.y < 0 || c.y >= p.height),
  )
}
