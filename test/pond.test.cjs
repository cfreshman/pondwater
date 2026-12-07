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
  genes.jaw = form === 'worm' || form === 'tardigrade' ? 0.99 : 0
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
    assert(forms.every((form) => p.cells.some((c) => c.genes.form === form)))
    for (const c of p.cells) {
      assert.equal(c.tail.length > 0, c.genes.form === 'flagellate')
      if (c.tail.length) assert(c.adultLength <= 31)
    }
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

test('patch samples can omit, repeat or cluster each plant form', () => {
  const kinds = ['branch', 'sheet', 'colonies', 'thread', 'diatoms']
  const presence = new Map(kinds.map((k) => [k, 0]))
  const loose = new Set()
  let repeats = 0,
    bare = 0
  for (let seed = 0; seed < 120; seed++) {
    const p = new Pond(1000, 560, seed, { phone: true })
    const plants = p.beds.filter((b) => kinds.includes(b.kind)).map((b) => b.kind)
    for (const k of new Set(plants)) presence.set(k, presence.get(k) + 1)
    if (new Set(plants).size < plants.length) repeats++
    if (!plants.length) bare++
    loose.add(p.beds.filter((b) => b.loose).length)
    p.step(1 / 30)
  }
  for (const n of presence.values()) assert(n > 0 && n < 120)
  assert(repeats > 0 && bare > 0)
  assert.deepEqual([...loose].sort(), [0, 1, 2])
})

test('the phone keeps the large-scale fluid and food supply without tracking bacteria or dissolved nutrients', () => {
  const p = new Pond(500, 1120, 61, { phone: true })
  assert.equal(p.microbes, null)
  assert(p.food.length > 0)
  const first = p.cells[0],
    x = first.x,
    y = first.y
  for (let i = 0; i < 60; i++) p.step(1 / 30)
  assert(Math.hypot(first.x - x, first.y - y) > 0.01)
  p.resize(1120, 500)
  p.step(1 / 30)
  assert(p.cells.every((c) => Number.isFinite(c.x + c.y)))
})

test('a rare arrival and the guaranteed sighting use one water bear with four identical pairs', () => {
  const p = new Pond(1000, 560, 42, { phone: true, tardigrade: true }),
    c = p.cells.find((c) => c.plan.bear)
  assert(c)
  assert.equal(c.feet.length, 8)
  assert.equal(c.tail.length, 0)
  assert(Math.abs(c.x - p.width / 2) < p.width * 0.05 && Math.abs(c.y - p.height / 2) < p.height * 0.05)
  const dimensions = []
  for (let i = 0; i < 8; i++) {
    const pair = Math.floor(i / 2),
      side = i % 2 ? 1 : -1
    c.gait = Math.PI * 2 * (0.28 - pair * 0.34 - (side > 0 ? 0.5 : 0))
    shapeCell(c, 0)
    const toe = c.nodes[c.feet[i].tip],
      knee = c.nodes[toe.parent],
      root = c.nodes[knee.parent]
    dimensions.push([toe.x - root.x, (toe.y - root.y) * side, knee.r, root.r, toe.r])
    assert(c.feet[i].planted)
  }
  for (const leg of dimensions) leg.forEach((v, i) => assert(Math.abs(v - dimensions[0][i]) < 1e-6))
  // One guaranteed initial individual; later immigration can admit a second.
  p.nextBear = 0
  p.step(1 / 30)
  assert.equal(p.cells.filter((c) => c.plan.bear).length, 2)
  p.nextBear = 0
  p.step(1 / 30)
  assert.equal(p.cells.filter((c) => c.plan.bear).length, 2)
  let starts = 0,
    example
  for (let seed = 0; seed < 420; seed++) {
    const drop = new Pond(1000, 560, seed, { phone: true })
    if (drop.cells.some((c) => c.plan.bear)) starts++
    else example = drop
  }
  assert(starts > 105 && starts < 174)
  example.nextBear = 0
  example.step(1 / 30)
  assert.equal(example.cells.filter((c) => c.plan.bear).length, 1)
})

test('water bears make forward progress and their stance claws support their weight', () => {
  const p = new Pond(1000, 560, 31, { phone: true, tardigrade: true }),
    c = p.cells.find((c) => c.plan.bear)
  p.cells = [c]
  p.food = []
  c.senseIn = 1e6
  c.mode = 'drifting'
  let previous = [],
    bodyDistance = 0,
    slip = 0,
    contacts = 0
  const bearing = Array(8).fill(0)
  for (let i = 0; i < 270; i++) {
    c.target = { x: c.x + c.cos * 150, y: c.y + c.sin * 150, value: 1 }
    p.move(c, 1 / 30)
    p.fluid.step(1 / 30)
    if (i > 30) bodyDistance += (c.vx * c.cos + c.vy * c.sin) / 30
    previous = c.feet.map((leg, j) => {
      const toe = c.nodes[leg.tip],
        x = c.x + toe.wx,
        y = c.y + toe.wy
      if (leg.planted) bearing[j]++
      if (i > 30 && leg.planted && previous[j].on) {
        slip += Math.hypot(x - previous[j].x, y - previous[j].y)
        contacts++
      }
      return { x, y, on: leg.planted }
    })
  }
  assert(bodyDistance > 0.4 * c.length)
  assert(slip / contacts < (bodyDistance / 239) * 0.6)
  assert(bearing.every((n) => n > 90 && n < 230))
})

test('free-running predators sustain real trunk meals on desktop and phone', () => {
  for (const phone of [true, false]) {
    const p = new Pond(1000, 560, 42, { phone }),
      watched = new Set()
    let witnessedGain = false,
      witnessedRupture = false
    for (let i = 0; i < 7200 && !(witnessedGain && witnessedRupture); i++) {
      for (const g of p.grips) if (g.feedingContact) watched.add(g.prey)
      p.step(1 / 30)
      for (const g of p.grips) if (g.intake > 0.12 && g.feedingContact) witnessedGain = true
      for (const c of watched) if (c.ruptured) witnessedRupture = true
    }
    assert(witnessedGain && witnessedRupture, 'a natural, physically attached feeding event')
  }
})

test('resting stages can replenish a depleted field or be eaten before hatching', () => {
  for (const phone of [true, false]) {
    const p = new Pond(900, 620, 38, { phone })
    p.cells = []
    p.food = []
    p.receiveRestingStage()
    const stage = p.food[0],
      stored = stage.value,
      cost = stage.resting.plan.reserve * 0.44
    p.time = stage.resting.hatchAt + 1
    p.hatchRestingStages(0, p.width * p.height * 0.046)
    assert.equal(p.cells.length, 1)
    assert.equal(stage.value, 0)
    assert(Math.abs(p.cells[0].energy - (stored - cost)) < 1e-8)
    p.receiveRestingStage()
    const damaged = p.food.at(-1)
    damaged.value = 0.01
    p.time = damaged.resting.hatchAt + 1
    p.hatchRestingStages(0, p.width * p.height * 0.046)
    assert.equal(p.cells.length, 1)
    assert.equal(damaged.resting, null)
  }
})

test('a tardigrade follows a shifting prey surface and remembers a genuine escape', () => {
  const p = new Pond(1000, 560, 21, { phone: true })
  const a = specimen(p, 'tardigrade', Math.PI / 2, 801),
    b = specimen(p, 'ciliate', 0, 802)
  const from = attach(a, 1, 0, 0, 1),
    to = attach(b, 5, 0.5, 0, -1)
  const mouth = anchor(a, from),
    preySite = anchor(b, to)
  a.x = b.x + preySite.x - mouth.x
  a.y = b.y + preySite.y - mouth.y
  const link = { hunter: a, prey: b, from, to, strain: 0, miss: 0, intake: 0 }
  a.grip = b.grip = link
  a.mode = 'feeding'
  a.target = b
  assert(p.grapple(link, 1 / 30))
  const before = b.health
  b.x += 3.2
  b.y += 1.6
  b.angle += 0.17
  updateHull(b)
  for (let i = 0; i < 8; i++) {
    p.move(a, 1 / 30)
    assert(p.grapple(link, 1 / 30), 'small movement kept the same attachment')
  }
  assert(b.health < before && a.grip === link && a.target === b)
  b.x += a.length * 0.85
  const remaining = b.health
  assert.equal(p.grapple(link, 1 / 30), false)
  assert.equal(b.health, remaining)
  assert.equal(a.target, b)
  assert.equal(a.mode, 'hunting')
  assert.equal(a.grip, null)
})

test('a searching water bear has a fasting reserve and actively feeds in an unchoreographed drop', () => {
  const isolated = new Pond(900, 620, 318, { phone: true, tardigrade: true })
  const bear = isolated.cells.find((c) => c.plan.bear)
  isolated.cells = [bear]
  isolated.food = []
  bear.energy = bear.reserve * 0.6
  const initial = bear.energy
  for (let i = 0; i < 9000; i++) {
    isolated.time += 1 / 30
    isolated.move(bear, 1 / 30)
    isolated.fluid.step(1 / 30)
  }
  const loss = (initial - bear.energy) / bear.reserve
  assert(loss > 0.04 && loss < 0.23, 'bounded, nonzero five-minute fasting cost')
  assert(bear.health > 0.99 && bear.mode === 'foraging')
  const p = new Pond(1000, 560, 318, { phone: true, tardigrade: true }),
    watch = p.cells.find((c) => c.plan.bear)
  let intake = 0
  for (let i = 0; i < 7200 && intake < 0.1; i++) {
    p.step(1 / 30)
    if (watch.grip?.hunter === watch) intake = Math.max(intake, watch.grip.intake)
  }
  assert(intake >= 0.1, 'a free bear found, grasped and fed from prey')
})

test('one tardigrade swallows mouth-sized prey in one tick and pumps larger meals by volume', () => {
  function meal(size) {
    const p = new Pond(800, 700, 54)
    const a = specimen(p, 'tardigrade', Math.PI / 2, 901)
    const genes = { ...founderGenes(randomStream(902), 'ciliate'), size, breadth: 0.7, shell: 0.35 }
    const b = p.spawn(genes, 400, 250, 0, 902, 32)
    b.angle = 0
    updateHull(b)
    a.energy = a.reserve * 0.12
    b.energy = b.reserve * 0.5
    const before = a.energy,
      preyEnergy = b.energy + 0.44 * b.reserve * b.health
    const from = attach(a, 1, 0, 0, 1),
      to = attach(b, 5, 0.5, 0, -1)
    const mouth = anchor(a, from),
      flank = anchor(b, to)
    a.x = b.x + flank.x - mouth.x
    a.y = b.y + flank.y - mouth.y
    const grip = { hunter: a, prey: b, from, to, strain: 0, miss: 0, intake: 0 }
    a.grip = b.grip = grip
    a.mode = 'feeding'
    a.target = b
    p.cells = [a, b]
    p.grips = [grip]
    let ticks = 0
    // Keep a sealed flank contact to measure handling time independently of pursuit and escape.
    while (b.health > 0 && ticks < 3600) {
      p.time += 1 / 30
      if (b.ruptured) p.move(b, 1 / 30)
      const held = p.grapple(grip, 1 / 30)
      ticks++
      if (!held) break
    }
    assert.equal(b.health, 0, 'the meal finished')
    if (ticks === 1) {
      assert.equal(b.energy, 0)
      assert.equal(b.remains, 0)
      assert(Array.from(b.tissue).every((v) => v === 0))
      assert(Math.abs(a.energy - before - 0.82 * preyEnergy) < 1e-8)
      assert.equal(a.grip, null)
      assert.equal(b.grip, null)
      p.step(1 / 30)
      assert(!p.cells.includes(b) && !p.remnants.includes(b))
    }
    return ticks
  }
  const small = meal(0),
    medium = meal(0.48),
    large = meal(1)
  assert.equal(small, 1)
  assert(medium > 30)
  assert(large > medium * 2.25)
})

test('a tiny organism outside a mouth seal cannot be swallowed', () => {
  const p = new Pond(1000, 560, 42)
  const a = specimen(p, 'tardigrade', 0, 901),
    b = specimen(p, 'flagellate', 0, 902)
  const from = attach(a, 1, 0, 1, 0),
    to = attach(b, 5, 0.5, -1, 0)
  b.x = a.x + a.length * 2
  const grip = { hunter: a, prey: b, from, to, strain: 0, miss: 0, intake: 0 }
  a.grip = b.grip = grip
  const energy = a.energy,
    reserve = b.energy
  assert.equal(p.grapple(grip, 1 / 30), false)
  assert.equal(a.energy, energy)
  assert.equal(b.energy, reserve)
  assert.equal(b.health, 1)
})

test('a sealed, slowly draining prey cell outlasts the decay time of an abandoned wound', () => {
  const p = new Pond(1000, 560, 42)
  const b = specimen(p, 'ciliate', 0, 902)
  b.ruptured = true
  b.unsealedTime = 0
  b.grip = { prey: b, feedingContact: true }
  for (let i = 0; i < 720; i++) p.move(b, 1 / 30)
  assert(b.health > 0)
  b.grip = null
  for (let i = 0; i < 183; i++) p.move(b, 1 / 30)
  assert.equal(b.health, 0)
})
