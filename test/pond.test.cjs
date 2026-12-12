const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { compileFunction } = require('node:vm')

// Load the same buildless scripts used by the offline page.
const source = ['mechanics', 'microbes', 'plants', 'volvox', 'water', 'frames', 'optics']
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
  SlideFrames,
  slideView,
  aroundEdges,
  sharesBoundary,
  sampleBeds,
  bedPoint,
  bedImages,
  plantDistance,
  plantHeight,
  makePlant,
  bedToWorld,
  focusedPlant,
  offset,
  wormSpineTangents,
  traceWormOutline,
  appendages,
  opticalNodeCount,
  opticalNode,
  opticalReach,
  MAX_NODES,
  streamCytoplasm,
  seedVolvox,
  swimVolvox,
  settleVolvoxContact,
  separateVolvox,
  volvoxBasis,
} = compileFunction(
  source +
    ';return {Pond,Fluid,founderGenes,randomStream,updateHull,shapeCell,swim,anchor,attach,contact,edibleTrunk,mouthSide,forms,SPINE,SlideFrames,slideView,aroundEdges,sharesBoundary,sampleBeds,bedPoint,bedImages,plantDistance,plantHeight,makePlant,bedToWorld,focusedPlant,offset,wormSpineTangents,traceWormOutline,appendages,opticalNodeCount,opticalNode,opticalReach,MAX_NODES,streamCytoplasm,seedVolvox,swimVolvox,settleVolvoxContact,separateVolvox,volvoxBasis}',
)()

function specimen(pond, form, heading, lineage) {
  const genes = founderGenes(randomStream(260 + lineage), form)
  genes.size = 0.55
  genes.jaw = form === 'worm' || form === 'tardigrade' ? 0.99 : 0
  const bed = form === 'bell' ? makePlant('fragment', 400, 250, 64, 0, false, randomStream(1)) : null
  if (bed) {
    bed.z = bed.dzdx = bed.dzdy = 0
    pond.beds.push(bed)
  }
  const c = pond.spawn(genes, 400, 250, 0, lineage, 32, undefined, bed)
  c.angle = heading
  shapeCell(c, 0)
  updateHull(c)
  c.energy = 0.25 * c.reserve
  return c
}

test('Volvox patches include lone colonies, groups and dense blooms near the fixed focal plane', () => {
  const sample = { width: 1000, height: 560, shelter: () => 0.1 }
  let count = 0,
    lone = 0,
    groups = 0,
    blooms = 0,
    centered = 0,
    total = 0,
    hollow = 0,
    mature = 0
  for (let seed = 0; seed < 320; seed++) {
    const colonies = seedVolvox({ ...sample, seed })
    if (!colonies.length) continue
    count++
    if (colonies.length === 1) lone++
    else if (colonies.length >= 10) blooms++
    else groups++
    for (const c of colonies) {
      total++
      if (Math.abs(c.z) < c.radius * 0.2) centered++
      if (c.daughters.length) mature++
      else hollow++
      for (const d of c.daughters) assert(Math.hypot(d.x, d.y, d.z) + d.radius < c.radius)
    }
  }
  assert(count > 30 && count < 90)
  assert(lone > 0 && groups > 0 && blooms > 0 && hollow > 0 && mature > 0)
  assert(centered > 0.6 * total)
})

test('a Volvox rolls rigidly, follows the water and displaces a swimmer touching its gel', () => {
  const pond = new Pond(1000, 560, 26),
    c = pond.volvox[0]
  assert(c)
  const d = { ...c },
    other = {
      ...pond,
      beds: [],
      fluid: {
        sample(x, y, v) {
          v.x = 3
          v.y = -2
          return v
        },
        push() {},
      },
    }
  pond.beds = []
  const start = volvoxBasis(c, new Float64Array(9))
  for (let i = 0; i < 45; i++) {
    swimVolvox(c, pond, 1 / 30)
    pond.fluid.u.fill(0)
    pond.fluid.v.fill(0)
    swimVolvox(d, other, 1 / 30)
  }
  assert(Math.abs(d.x - c.x - 4.5) < 1e-7 && Math.abs(d.y - c.y + 3) < 1e-7)
  const end = volvoxBasis(c, new Float64Array(9))
  assert(Math.hypot(end[3] - start[3], end[4] - start[4], end[5] - start[5]) > 0.3)
  for (const i of [0, 3, 6]) assert(Math.abs(Math.hypot(end[i], end[i + 1], end[i + 2]) - 1) < 1e-9)
  const cell = specimen(pond, 'ciliate', Math.PI / 2, 88)
  cell.x = c.x + Math.sqrt(c.radius * c.radius - c.z * c.z)
  cell.y = c.y
  pond.cells = [cell]
  const before = cell.x - c.x
  settleVolvoxContact(c, pond, 1 / 30)
  assert(cell.x - c.x > before)
  const frames = new SlideFrames()
  c.x = 999
  frames.capture(pond)
  c.x = 1
  c.roll += 0.4
  const view = frames.sample(pond, 0.5).volvox[0]
  assert.equal(view.x, 0)
  assert(Math.abs(view.roll - (c.roll - 0.2)) < 1e-9 && view.vertices === c.vertices)
})

test('neighboring Volvox separate on contact and can pass at different depths', () => {
  const p = { width: 1000, height: 560 },
    a = { x: 500, y: 200, z: 0, radius: 30, angle: 0 },
    b = { ...a, x: 546 }
  separateVolvox([a, b], p, 1 / 30)
  assert(b.x - a.x > 46)
  const gap = b.x - a.x
  b.z = 65
  separateVolvox([a, b], p, 1 / 30)
  assert.equal(b.x - a.x, gap)
})

test('a bending worm has tangent-continuous skin all the way around its tapered ends', () => {
  const worm = specimen(new Pond(1000, 560, 18), 'worm', 0, 7)
  for (const gait of [0.8, 2.6, 4.3]) {
    worm.gait = gait
    worm.steer = -0.42
    worm.tissue[5] = 0.6
    shapeCell(worm, 0)
    const tangents = wormSpineTangents(worm.nodes, new Float32Array(3 * SPINE))
    const segments = []
    let x, y
    const path = {
      moveTo(px, py) {
        x = px
        y = py
      },
      bezierCurveTo(ax, ay, bx, by, px, py) {
        segments.push({ start: [x, y], end: [px, py], enter: [ax - x, ay - y], leave: [px - bx, py - by] })
        x = px
        y = py
      },
      arc(cx, cy, r, a, b, anticlockwise) {
        assert(anticlockwise)
        x = cx + r * Math.cos(b)
        y = cy + r * Math.sin(b)
        segments.push({
          start: [cx + r * Math.cos(a), cy + r * Math.sin(a)],
          end: [x, y],
          enter: [Math.sin(a), -Math.cos(a)],
          leave: [Math.sin(b), -Math.cos(b)],
        })
      },
      closePath() {},
    }
    traceWormOutline(path, worm, tangents)
    assert.equal(segments.length, 2 * SPINE)
    for (let i = 0; i < segments.length; i++) {
      const a = segments[i],
        b = segments[(i + 1) % segments.length]
      assert(Math.hypot(a.end[0] - b.start[0], a.end[1] - b.start[1]) < 1e-6)
      const dot = a.leave[0] * b.enter[0] + a.leave[1] * b.enter[1]
      assert(dot / (Math.hypot(...a.leave) * Math.hypot(...b.enter)) > 0.999999)
    }
  }
})

test('drops sample distinct communities, with every common form sometimes absent and sometimes abundant', () => {
  for (const [width, height] of [[1000, 560], [468, 766]]) {
    const present = new Map(forms.map((f) => [f, 0])),
      dominant = new Set(),
      mixtures = new Set(),
      richness = new Set()
    const density = []
    for (let seed = 0; seed < 180; seed++) {
      const p = new Pond(width, height, seed),
        counts = new Map()
      let area = 0
      for (const c of p.cells) {
        const form = c.genes.form
        assert.equal(c.tail.length > 0, form === 'flagellate')
        if (c.tail.length) assert(c.adultLength <= 31)
        if (c.plan.bear) continue
        if (c.plan.bell) assertFocusedBell(p, c)
        assert.equal(p.sourceLineages[c.lineage].genes.form, form)
        counts.set(form, (counts.get(form) || 0) + 1)
        area += c.area
      }
      assert(area > 0 && area <= p.populationBudget(0.034))
      density.push({
        count: p.cells.length,
        cover:
          p.beds.reduce((sum, b) => sum + (!b.loose && b.kind !== 'floc' ? b.shape.area : 0), 0) /
          (width * height),
        bacteria: p.microbes.agents.length,
      })
      const total = [...counts.values()].reduce((sum, n) => sum + n, 0)
      for (const [form, n] of counts) {
        present.set(form, present.get(form) + 1)
        if (n >= total * 0.5 && n >= 3) dominant.add(form)
      }
      mixtures.add([...counts.keys()].sort().join(','))
      richness.add(counts.size)
    }
    for (const n of present.values()) assert(n > 10 && n < 165)
    assert.equal(dominant.size, forms.length)
    assert(mixtures.size > 40 && Math.min(...richness) <= 3 && Math.max(...richness) >= 6)
    for (const key of ['count', 'cover', 'bacteria']) {
      const ranked = density.map((d) => d[key]).sort((a, b) => a - b)
      assert(
        ranked[Math.floor(0.9 * ranked.length)] > 4 * ranked[Math.floor(0.1 * ranked.length)],
        key + ' varies across drops',
      )
    }
    assert(density.filter((d) => d.cover > 0.08 && d.cover < 0.34).length > density.length * 0.38)
    const ordered = density.map((d) => d.count).sort((a, b) => a - b)
    const fewer = ordered[Math.floor(0.32 * ordered.length)],
      more = ordered[Math.floor(0.7 * ordered.length)]
    assert(
      density.some((d) => d.cover > 0.2 && d.count <= fewer) &&
        density.some((d) => d.cover < 0.12 && d.count >= more),
      'vegetation and swimmers can vary independently',
    )
  }
})

function assertFocusedBell(pond, cell) {
  const { bed, localX, localY, x, y } = cell.stalk
  assert(pond.beds.includes(bed))
  assert(['branch', 'thread', 'fragment', 'colonies', 'sheet'].includes(bed.kind))
  assert(plantDistance(bed.shape, localX, localY, 1) <= 1e-7)
  const site = bedToWorld(bed, localX, localY)
  assert(Math.abs(site.z) <= 4 + 1e-8)
  assert(Math.abs(offset(x - site.x, pond.width)) < 1e-7)
  assert(Math.abs(offset(y - site.y, pond.height)) < 1e-7)
}

test('a tilted plant supports bells only along the portion crossing the focal plane', () => {
  const pond = new Pond(1000, 560, 3)
  const r = randomStream(169), genes = founderGenes(r, 'bell')
  const bed = makePlant('fragment', 6, 15, 200, 0.32, true, r)
  Object.assign(bed, { z: 9, dzdx: 0.12, dzdy: 0 })
  pond.beds = [bed]
  assert(focusedPlant(bed))
  for (let i = 0; i < 20; i++) {
    const point = bedPoint(bed, r, true)
    const cell = pond.spawn(genes, point.x, point.y, 0, 0, 30, undefined, bed)
    assertFocusedBell(pond, cell)
  }
  const other = { ...bed, z: 25 }
  assert.equal(bedPoint(other, r, true), null)
  assert(bedPoint(other, r), 'the background remains available for ordinary sampling')
  for (const invalid of [null, other, { ...bed, kind: 'floc' }, { ...bed, kind: 'diatoms' }])
    assert.equal(pond.spawn(genes, 6, 15, 0, 0, 0, undefined, invalid), null)
})

test('bell hatchlings and daughters stay on a focused plant through drift, resizing and wrapping', () => {
  const pond = new Pond(1000, 560, 13)
  const r = randomStream(72), genes = founderGenes(r, 'bell')
  const bed = makePlant('fragment', 990, 555, 180, 0.35, true, r)
  Object.assign(bed, { z: -6, dzdx: 0.12, dzdy: 0 })
  pond.beds = [bed]
  pond.cells = []
  pond.food = []
  pond.volvox = []
  pond.sourceLineages = [{ genes, lineage: 0, bed, weight: 1 }]
  pond.receiveRestingStage()
  const f = pond.food[0]
  bed.angle += 0.5
  pond.step(1 / 30)
  pond.resize(460, 800)
  const site = bedToWorld(bed, f.resting.anchor.localX, f.resting.anchor.localY)
  assert(Math.abs(offset(f.x - site.x, pond.width)) < 1e-7)
  assert(Math.abs(offset(f.y - site.y, pond.height)) < 1e-7)
  pond.time = f.resting.hatchAt + 1
  pond.hatchRestingStages(0, Infinity)
  const parent = pond.cells[0]
  assertFocusedBell(pond, parent)
  assert(Math.hypot(parent.stalk.x - f.x, parent.stalk.y - f.y) < 1e-7)
  parent.energy = parent.reserve * 1.25
  assert(pond.divide(parent, Infinity) > 0)
  const daughter = pond.cells[1]
  assertFocusedBell(pond, daughter)
  assert.equal(daughter.stalk.bed, parent.stalk.bed)
})

test('neighboring bells can share a filament, and later hatchlings sample local lineages', () => {
  let p, strand
  for (let seed = 0; seed < 80 && !strand; seed++) {
    p = new Pond(1000, 560, seed)
    strand = p.beds.find((b) => b.kind === 'thread' && p.cells.filter((c) => c.stalk?.bed === b).length >= 2)
  }
  assert(strand)
  const anchored = p.cells.filter((c) => c.stalk?.bed === strand)
  assert(new Set(anchored.map((c) => c.stalk.x)).size > 1)
  for (const c of anchored) {
    assert.equal(p.sourceLineages[c.lineage].bed, strand)
    assert(plantDistance(strand.shape, c.stalk.localX, c.stalk.localY, 3) <= 0)
  }
  p.resize(490, 850)
  for (const { stalk } of anchored) {
    const { localX, localY } = stalk, co = Math.cos(strand.angle), si = Math.sin(strand.angle)
    const x = strand.x + co * localX - si * localY, y = strand.y + si * localX + co * localY
    assert(Math.abs(stalk.x - (x - p.width * Math.floor(x / p.width))) < 1e-8)
    assert(Math.abs(stalk.y - (y - p.height * Math.floor(y / p.height))) < 1e-8)
  }
  const arrivals = new Map()
  for (let i = 0; i < 500; i++) {
    p.food.length = 0
    p.receiveRestingStage()
    const { genes, lineage } = p.food[0].resting
    assert.equal(genes.form, p.sourceLineages[lineage].genes.form)
    arrivals.set(lineage, (arrivals.get(lineage) || 0) + 1)
  }
  const sorted = p.sourceLineages.slice().sort((a, b) => a.weight - b.weight)
  assert(arrivals.get(sorted.at(-1).lineage) > 2 * arrivals.get(sorted[0].lineage))
})

function extendedBell(pond, x = 400) {
  const bell = specimen(pond, 'bell', 0, 903)
  bell.x = x
  bell.y = 250
  const base = bell.nodes[SPINE - 1]
  Object.assign(bell.stalk, { x: x + base.wx - bell.stalk.length, y: bell.y, restAngle: 0 })
  return bell
}

test('a tardigrade can walk across a bell without displacing, targeting or gripping it', () => {
  const p = new Pond(1000, 560, 90)
  const bell = extendedBell(p)
  const bear = specimen(p, 'tardigrade', 0, 904)
  p.food = []
  const pose = (c) => [c.x, c.y, c.angle]
  for (const pair of [[bell, bear], [bear, bell]]) {
    p.cells = pair
    bell.stalk.contract = 0
    const before = pair.map(pose)
    p.sense(bear)
    assert.notEqual(bear.target, bell)
    assert.equal(p.appetite(bear, bell), 0)
    p.collide()
    assert.equal(bell.stalk.contract, 1)
    assert.deepEqual(pair.map(pose), before)
    assert.equal(p.grips.length, 0)
  }
})

test('a bell stays coiled while its extended crown is covered and reopens once clear', () => {
  const p = new Pond(1000, 560, 19)
  const bell = extendedBell(p)
  const visitor = specimen(p, 'flagellate', 0, 905)
  p.cells = [visitor, bell]
  const start = bell.x, anchor = bell.stalk.x
  visitor.x = start + bell.nodes[0].wx
  for (let i = 0; i < 150; i++) {
    const previous = bell.x
    p.holdBell(bell, 1 / 30)
    p.collide()
    assert.equal(bell.stalk.contract, 1)
    assert(bell.x <= previous + 1e-8)
    assert.equal(bell.stalk.x, anchor)
  }
  assert(visitor.x - bell.x > visitor.bound + bell.bound, 'crown has cleared the visitor')
  assert(Math.abs(start - bell.x - 0.79 * bell.stalk.length) < 1e-6)
  visitor.y += 120
  for (let i = 0; i < 160; i++) {
    const previous = bell.x
    p.holdBell(bell, 1 / 30)
    p.collide()
    assert(bell.x >= previous - 1e-8)
  }
  assert.equal(bell.stalk.contract, 0)
  assert(Math.abs(start - bell.x) < 0.01)
  assert(p.fluid.u.some((v) => v !== 0), 'the feeding current resumes')
})

test('bells react to the stalk being brushed, respect slide edges and ignore other bells', () => {
  const p = new Pond(1000, 560, 3)
  const bell = extendedBell(p, 65)
  const neighbor = extendedBell(p, 65)
  const swimmer = specimen(p, 'flagellate', 0, 906)
  p.cells = [bell, neighbor]
  p.collide()
  assert.equal(bell.stalk.contract, 0)
  assert.equal(neighbor.stalk.contract, 0)
  p.cells = [bell, swimmer]
  swimmer.x = bell.stalk.x
  assert(bell.x - swimmer.x > bell.bound + swimmer.bound)
  p.collide()
  assert.equal(bell.stalk.contract, 1)
  const wrapped = extendedBell(p, p.width - 2)
  swimmer.x = 1
  p.cells = [wrapped, swimmer]
  swimmer.entry = { axis: 'x' }
  p.collide()
  assert.equal(wrapped.stalk.contract, 0)
  swimmer.entry = null
  p.collide()
  assert.equal(wrapped.stalk.contract, 1)
})

test('Volvox can brush a bell without bouncing off its tether', () => {
  const p = new Pond(1000, 560, 26)
  const bell = extendedBell(p)
  p.cells = [bell]
  const colony = p.volvox[0]
  colony.x = bell.x + colony.radius
  colony.y = bell.y
  colony.z = colony.radius + 1
  settleVolvoxContact(colony, p, 1 / 30)
  assert.equal(bell.stalk.contract, 0)
  colony.z = 0
  const before = [colony.x, colony.y, colony.angle]
  settleVolvoxContact(colony, p, 1 / 30)
  assert.equal(bell.stalk.contract, 1)
  assert.deepEqual([colony.x, colony.y, colony.angle], before)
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

test('plant-rich drops have broad counts and sizes on both phone and desktop', () => {
  const kinds = ['branch', 'sheet', 'colonies', 'thread', 'diatoms']
  for (const [width, height] of [
    [1000, 560],
    [468, 766],
  ]) {
    const counts = [],
      covers = [],
      loose = new Set()
    const present = new Map(kinds.map((k) => [k, 0]))
    const extents = new Map(kinds.map((k) => [k, []]))
    const parts = new Map(kinds.map((k) => [k, []]))
    for (let seed = 0; seed < 256; seed++) {
      const beds = sampleBeds(width, height, randomStream(seed))
      const green = beds.filter((b) => b.kind !== 'floc' && b.kind !== 'diatoms' && b.kind !== 'fragment')
      counts.push(green.length)
      covers.push(green.reduce((n, b) => n + b.shape.area, 0) / (width * height))
      loose.add(beds.filter((b) => b.loose).length)
      for (const k of new Set(beds.map((b) => b.kind))) if (present.has(k)) present.set(k, present.get(k) + 1)
      for (const b of beds) {
        if (!parts.has(b.kind)) continue
        extents.get(b.kind).push(b.extent)
        const g = b.shape
        parts
          .get(b.kind)
          .push(g.shoots ?? g.strands?.length ?? g.cells?.length ?? g.colonies?.length ?? g.shells.length)
        const p = bedPoint(b, randomStream(seed + 92)),
          dx = p.x - b.x,
          dy = p.y - b.y
        const co = Math.cos(b.angle),
          si = Math.sin(b.angle)
        assert(plantDistance(g, dx * co + dy * si, dy * co - dx * si, 2) <= 1e-7)
      }
    }
    counts.sort((a, b) => a - b)
    covers.sort((a, b) => a - b)
    assert(counts[25] >= 4 && counts[128] >= 14 && counts[230] > 23)
    assert(covers[128] > 0.075 && covers[240] > covers[24] * 2)
    assert(loose.has(0) && Math.max(...loose) >= 4)
    for (const k of kinds) {
      assert(present.get(k) > 0 && present.get(k) < 256)
      assert(Math.max(...extents.get(k)) > Math.min(...extents.get(k)) * 10)
      assert(Math.min(...parts.get(k)) === 1)
    }
    assert(Math.max(...extents.get('thread')) > Math.min(width, height))
    const branches = parts.get('branch').sort((a, b) => a - b)
    assert(branches[Math.floor(branches.length / 2)] >= 4)
    assert(Math.max(...parts.get('branch')) > 14 && Math.max(...parts.get('sheet')) > 100)
    assert(Math.max(...parts.get('colonies')) >= 8 && Math.max(...parts.get('diatoms')) >= 15)
    assert(Math.max(...parts.get('thread')) >= 4)
  }
})

test('plant material clusters around the fixed focal plane and tapers off on both sides', () => {
  let total = 0,
    near = 0,
    above = 0,
    below = 0,
    tilted = 0
  for (let seed = 0; seed < 96; seed++) {
    for (const b of sampleBeds(468, 766, randomStream(seed))) {
      if (b.kind === 'diatoms' || b.kind === 'floc') continue
      let min = Infinity,
        max = -Infinity
      for (const s of b.shape.spans) {
        const z = plantHeight(b, s.x + s.dx / 2, s.y + s.dy / 2)
        min = Math.min(min, z)
        max = Math.max(max, z)
        total++
        near += Number(Math.abs(z) < 8)
        above += Number(z > 15)
        below += Number(z < -15)
      }
      if (min < 0 && max > 0 && max - min > 3) tilted++
    }
  }
  assert(near / total > 0.6)
  assert(above / total > 0.035 && below / total > 0.035)
  assert(tilted > 10)
})

test('laterals begin at existing cross walls and can themselves branch', () => {
  const key = (x, y) => Math.round(x * 1e6) + ',' + Math.round(y * 1e6)
  let maxOrder = 0
  for (let seed = 0; seed < 32; seed++) {
    for (const b of sampleBeds(1000, 560, randomStream(seed)).filter((b) => b.kind === 'branch')) {
      const tips = new Map(),
        continued = new Set()
      for (const [i, s] of b.shape.spans.entries()) {
        const from = key(s.x, s.y),
          to = key(s.x + s.dx, s.y + s.dy)
        assert(i === 0 || tips.has(from))
        const order = (tips.get(from) || 0) + Number(continued.has(from))
        tips.set(to, order)
        continued.add(from)
        maxOrder = Math.max(maxOrder, order)
      }
    }
  }
  assert(maxOrder >= 2)
})

test('a long plant is drawn on every intersecting side of the periodic field', () => {
  const b = { x: 50, y: 50, angle: 0, shape: { left: -125, right: 125, top: -4, bottom: 4 } }
  const copies = () => {
    const points = []
    bedImages(b, 100, 100, 0, 0, 100, 100, (x, y) => points.push([x, y]))
    return points
  }
  assert.deepEqual(copies(), [
    [-50, 50],
    [50, 50],
    [150, 50],
  ])
  b.angle = Math.PI / 2
  assert.deepEqual(copies(), [
    [50, -50],
    [50, 50],
    [50, 150],
  ])
})

test('the zoomed phone field retains microscopic detail at the same population density', () => {
  const mobileArea = 560000 / (1.25 * 1.25),
    w = Math.sqrt((mobileArea * 402) / 676)
  const p = new Pond(w, mobileArea / w, 61),
    desktop = new Pond(1000, 560, 61)
  assert.equal(p.microbes.agents.length, Math.round(desktop.microbes.agents.length / 1.25 ** 2))
  assert.equal(p.microbes.capacity, Math.round(desktop.microbes.capacity / 1.25 ** 2))
  assert.equal(p.silt.length, Math.round(desktop.silt.length / 1.25 ** 2))
  const first = p.cells[0],
    x = first.x,
    y = first.y
  for (let i = 0; i < 60; i++) p.step(1 / 30)
  assert(Math.hypot(first.x - x, first.y - y) > 0.01)
  p.resize(p.height, p.width)
  p.step(1 / 30)
  assert(p.cells.every((c) => Number.isFinite(c.x + c.y)))
})

test('phones show the full pond at the original scale and wrap at the visible edges', () => {
  for (const [sw, sh, phone] of [[390, 844, true], [844, 390, true], [1200, 740, false]]) {
    const view = slideView(sw, sh, phone)
    assert.equal(view.left, 0)
    assert.equal(view.top, 0)
    assert(Math.abs(view.width * view.height - 560000 / (phone ? 1.25 ** 2 : 1)) < 1e-6)
    assert(Math.abs(view.width / view.height - sw / sh) < 1e-9)
    const copies = []
    aroundEdges(1, view.height / 2, 2, view.width, view.height, (x) => copies.push(x), undefined, view)
    assert.deepEqual(copies, [1, view.width + 1])
  }
})

test('a bacteria lookup includes wrapped neighbours once and discards old positions', () => {
  const p = new Pond(500, 800, 194),
    m = p.microbes
  const a = m.found(p, 1, 18),
    b = m.found(p, 499, 17),
    c = m.found(p, 262, 403)
  m.agents = [a, b, c]
  const local = m.nearby(0, 18, 15).slice()
  assert(local.includes(a) && local.includes(b) && !local.includes(c))
  const all = m.nearby(40, 14, 1600)
  assert.equal(new Set(all).size, 3)
  assert.equal(all.length, 3)
  m.agents = [c]
  assert.equal(m.nearby(0, 18, 15).length, 0)
})

test('a rare arrival and the guaranteed sighting use one water bear with four identical pairs', () => {
  const p = new Pond(1000, 560, 42, { tardigrade: true }),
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
  assert.equal(p.nextBear, Infinity)
  assert.equal(p.addWaterBear('edge'), null)
  // An overdue arrival also leaves the current individual in place.
  p.nextBear = 0
  p.step(1 / 30)
  assert.deepEqual(p.cells.filter((c) => c.plan.bear), [c])
  assert.equal(p.nextBear, Infinity)
  let starts = 0,
    example
  for (let seed = 0; seed < 420; seed++) {
    const drop = new Pond(1000, 560, seed)
    if (drop.cells.some((c) => c.plan.bear)) {
      starts++
      assert.equal(drop.nextBear, Infinity)
    } else {
      example = drop
      assert(Number.isFinite(drop.nextBear) && drop.nextBear >= 20)
    }
  }
  assert(starts > 105 && starts < 174)
  example.time = example.nextBear
  example.step(1 / 30)
  const [visitor] = example.cells.filter((c) => c.plan.bear)
  assert(visitor.entry)
  assert.equal(example.nextBear, Infinity)
  assert.equal(example.addWaterBear('edge'), null)

  visitor.health = 0
  visitor.energy = 0
  visitor.ruptured = true
  example.step(1 / 30)
  assert(!example.cells.includes(visitor))
  assert(Number.isFinite(example.nextBear) && example.nextBear >= example.time + 20)
  example.time = example.nextBear
  example.step(1 / 30)
  assert.equal(example.cells.filter((c) => c.plan.bear).length, 1)
  assert.equal(example.nextBear, Infinity)
})

test('all eight feet carry the same splayed hooks and stay outward through a turning stride', () => {
  const pond = new Pond(1000, 560, 42, { tardigrade: true })
  const bear = pond.cells.find((c) => c.plan.bear)
  const stack = [],
    hooks = []
  let transform = [0, 0, 0],
    path
  function point(x, y) {
    const [tx, ty, a] = transform
    return [tx + x * Math.cos(a) - y * Math.sin(a), ty + x * Math.sin(a) + y * Math.cos(a)]
  }
  const ctx = {
    save() {
      stack.push([...transform])
    },
    restore() {
      transform = stack.pop()
    },
    rotate(a) {
      transform[2] += a
    },
    translate(x, y) {
      transform = [...point(x, y), transform[2]]
    },
    beginPath() {
      path = {}
    },
    moveTo(x, y) {
      path.root = point(x, y)
    },
    bezierCurveTo(_cx, _cy, _dx, _dy, x, y) {
      path.tip = point(x, y)
    },
    lineTo(x, y) {
      path.spur = point(x, y)
    },
    quadraticCurveTo() {},
    fill() {},
    stroke() {
      hooks.push(path)
    },
  }
  for (const steer of [-1, -0.5, 0, 0.5, 1])
    for (const gripping of [false, true]) {
      bear.steer = steer
      bear.angle = 0
      bear.grip = gripping ? { hunter: bear } : null
      const excursion = []
      for (let step = 0; step <= 256; step++) {
        bear.gait = (2 * Math.PI * step) / 256
        shapeCell(bear, 0)
        hooks.length = 0
        appendages(ctx, bear, 0, 0, pond)
        assert.equal(hooks.length, 16)
        assert.equal(stack.length, 0)
        for (let i = 0; i < bear.feet.length; i++) {
          const foot = bear.feet[i]
          const tip = bear.nodes[foot.tip],
            shin = bear.nodes[tip.parent]
          for (let j = 0; j < 2; j++) {
            const hook = hooks[2 * i + j]
            assert(Math.hypot(hook.root[0] - tip.x, hook.root[1] - tip.y) < tip.r)
            const a = Math.atan2(tip.y - shin.y, tip.x - shin.x)
            for (const [end, length, spread] of [[hook.tip, .89, 2], [hook.spur, .55, 1.59]]) {
              const x = length * .039 * bear.length, y = (j ? 1 : -1) * spread * tip.r
              assert(
                Math.hypot(
                  end[0] - tip.x - Math.cos(a) * x + Math.sin(a) * y,
                  end[1] - tip.y - Math.sin(a) * x - Math.cos(a) * y,
                ) < 1e-8,
                'each hook has its original span and follows the actual lower leg',
              )
            }
            const hip = bear.nodes[shin.parent].parent,
              front = bear.nodes[hip - 1],
              back = bear.nodes[hip + 1]
            const fx = front.x - back.x,
              fy = front.y - back.y,
              side = i % 2 ? 1 : -1
            for (const [x, y] of [hook.tip, hook.spur]) {
              assert(side * ((y - tip.y) * fx - (x - tip.x) * fy) > 0, 'hook points away from the body')
              for (let k = 1; k < SPINE; k++) {
                const a = bear.nodes[k - 1],
                  b = bear.nodes[k],
                  dx = b.x - a.x,
                  dy = b.y - a.y
                const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)))
                assert(
                  Math.hypot(x - a.x - t * dx, y - a.y - t * dy) > a.r + t * (b.r - a.r),
                  'hook remains outside the trunk',
                )
              }
            }
            if (i === 0 && j === 0) excursion.push(Math.atan2(hook.tip[1] - tip.y, hook.tip[0] - tip.x))
          }
        }
      }
      assert(
        Math.max(...excursion) - Math.min(...excursion) > (gripping ? 0.04 : 0.12),
        'forefoot still articulates',
      )
      for (let i = 1; i < excursion.length; i++)
        assert(Math.abs(excursion[i] - excursion[i - 1]) < 0.1, 'smooth recovery')
    }
})

test('golden flagellates have a broader cell at the same tissue area as their green counterparts', () => {
  const pond = new Pond(600, 700, 21),
    genes = founderGenes(randomStream(72), 'flagellate')
  const make = (light) => pond.spawn({ ...genes, light }, 200, 200, 0, 1, 31)
  const gold = make(0.36),
    middle = make(0.57),
    green = make(0.8)
  assert.equal(gold.plan.golden, 1)
  assert.equal(green.plan.golden, 0)
  assert(gold.breadth > middle.breadth && middle.breadth > green.breadth)
  assert(gold.adultLength < middle.adultLength && middle.adultLength < green.adultLength)
  assert(Math.abs(gold.area - green.area) < 1e-9)
})

test('the flagellum extends the visible body from its root to its wrapped tip', () => {
  const pond = new Pond(1000, 560, 12),
    cell = specimen(pond, 'flagellate', 0, 2)
  const count = opticalNodeCount(cell)
  assert.equal(count, cell.nodeCount + cell.tail.length - 1)
  assert(count <= MAX_NODES)
  assert.equal(opticalNode(cell, cell.nodeCount - 1).x, cell.tail[0].x)
  assert.equal(opticalNode(cell, cell.nodeCount - 1).y, cell.tail[0].y)
  for (let i = 1; i < cell.tail.length; i++)
    assert.equal(opticalNode(cell, cell.nodeCount - 1 + i), cell.tail[i])
  const reach = opticalReach(cell)
  assert(reach > cell.bound)
  for (const n of cell.tail) assert(reach >= Math.hypot(n.x, n.y) + n.r)
  const copies = []
  aroundEdges(reach - 1, 100, reach, pond.width, pond.height, (x) => copies.push(x))
  assert.deepEqual(copies, [reach - 1, pond.width + reach - 1])
  const frames = new SlideFrames(),
    tip = cell.tail.at(-1),
    before = tip.z
  pond.cells = [cell]
  frames.capture(pond)
  tip.z += 2
  assert(Math.abs(frames.sample(pond, 0.5).cells[0].tail.at(-1).z - (before + 1)) < 1e-5)
})

test('water bears make forward progress and their stance claws support their weight', () => {
  const p = new Pond(1000, 560, 31, { tardigrade: true }),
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
  for (const [width, height] of [[1000, 560], [468, 766]]) {
    const p = new Pond(width, height, 42),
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
  for (const [width, height] of [[900, 620], [468, 766]]) {
    const p = new Pond(width, height, 38)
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
  const p = new Pond(1000, 560, 21)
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
  const isolated = new Pond(900, 620, 318, { tardigrade: true })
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
  const p = new Pond(1000, 560, 318, { tardigrade: true }),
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

test('an exhausted reserve never removes healthy tissue, including microscopic cells', () => {
  const p = new Pond(1000, 560, 53)
  p.food = []
  p.beds = []
  p.microbes.agents = []
  for (const kind of [...forms, 'tardigrade']) {
    const c = specimen(p, kind, 0, 71)
    p.cells = [c]
    c.genes.light = 0
    c.energy = 0
    const before = Array.from(c.tissue),
      health = c.health
    for (let i = 0; i < 180; i++) {
      p.time += 1 / 30
      p.move(c, 1 / 30)
    }
    assert.equal(c.energy, 0, kind)
    assert.equal(c.health, health, kind)
    assert.deepEqual(Array.from(c.tissue), before)
  }
  // Remove the bell's support before testing bacteria in water without nutrients.
  p.beds = []
  const tiny = p.microbes.found(p, 10, 10)
  tiny.value = tiny.base * 0.55
  const reserve = tiny.value
  p.microbes.agents = [tiny]
  p.microbes.solute.fill(0)
  for (let i = 0; i < 450; i++) p.microbes.step(p, 1 / 30)
  assert.equal(tiny.value, reserve)
  assert.equal(p.microbes.agents[0], tiny)
  tiny.value = 0
  p.microbes.step(p, 1 / 30)
  assert.equal(p.microbes.agents.length, 0)
})

test('immigrating bears walk in progressively, with no opposite-edge copy or contact', () => {
  const checked = new Set()
  for (let seed = 0; seed < 60 && checked.size < 4; seed++) {
    const p = new Pond(450, 800, seed)
    p.cells = []
    p.food = []
    p.nextBear = 0
    p.step(1 / 30)
    const c = p.cells.find((x) => x.plan.bear),
      entry = c.entry,
      key = entry.axis + entry.sign
    if (checked.has(key)) continue
    checked.add(key)
    const span = entry.axis === 'x' ? p.width : p.height,
      axis = entry.axis
    const depth = () => (entry.sign > 0 ? c[axis] : span - c[axis])
    assert(depth() < -c.bound)
    const opposite = { x: c.x, y: c.y }
    opposite[axis] += span * entry.sign
    assert(!sharesBoundary(c, opposite, p))
    let partial = false
    for (let i = 0; i < 2200 && c.entry; i++) {
      aroundEdges(
        c.x,
        c.y,
        c.bound + 4,
        p.width,
        p.height,
        (x, y) => {
          assert.equal(axis === 'x' ? x : y, c[axis])
        },
        c.entry.axis,
      )
      const previous = c[axis]
      p.time += 1 / 30
      p.move(c, 1 / 30)
      p.fluid.step(1 / 30)
      assert(Math.abs(c[axis] - previous) < 3)
      if (depth() > -c.bound && depth() < c.bound) partial = true
    }
    assert(partial && !c.entry)
    assert(depth() > c.bound)
  }
  assert.equal(checked.size, 4)
})

test('an amoeba starts compact, rounds up at rest and resumes crawling toward food', () => {
  const p = new Pond(1000, 560, 88)
  p.random = randomStream(24)
  const a = p.spawn(founderGenes(randomStream(71), 'amoeba'), 450, 280, 0, 71, 34)
  p.cells = [a]
  p.beds = []
  p.food = []
  p.microbes.agents = []
  const outlineRatio = () => {
    const radii = a.nodes.slice(1).map((n) => Math.hypot(n.x, n.y) + n.r)
    return Math.max(...radii) / Math.min(...radii)
  }
  const step = () => {
    p.time += 1 / 30
    p.move(a, 1 / 30)
    p.fluid.step(1 / 30)
  }
  assert(outlineRatio() > 1.01 && outlineRatio() < 1.15)
  a.senseIn = 1e7
  a.mode = 'grazing'
  a.energy = a.reserve * 0.35
  for (let i = 0; i < 180; i++) {
    a.target = { x: a.x + 65, y: a.y + 23, value: 1 }
    step()
    assert.equal(a.membrane.restLeft, 0)
  }
  assert(outlineRatio() > 1.5)

  a.target = null
  a.mode = 'drifting'
  a.energy = a.reserve * 1.15
  for (let i = 0; i < 3600 && a.membrane.quiet < 0.99; i++) step()
  assert(a.membrane.restLeft > 0 && outlineRatio() < 1.15)
  assert(Math.hypot(a.vx, a.vy) < a.length * 0.01)

  a.senseIn = 0
  a.energy = a.reserve * 0.33
  p.addFood(a.x + 0.8 * a.length, a.y, 3, 0.47)
  step()
  assert.equal(a.target, p.food[0])
  assert.equal(a.membrane.restLeft, 0)
  const x = a.x
  for (let i = 0; i < 80; i++) step()
  assert(a.x > x + a.length * 0.1 && outlineRatio() > 1.5)
})

test('amoebae stream continuously toward off-axis cues with simultaneous local advance and recession', () => {
  for (const angle of [0.37, 1.43, 2.66, -0.93, -2.48]) {
    const p = new Pond(1000, 560, 88)
    // Keep the isolated specimen independent of how many residents the drop sampled.
    p.random = randomStream(88)
    const a = specimen(p, 'amoeba', 0, 71)
    p.cells = [a]
    p.food = []
    p.microbes.agents = []
    a.senseIn = 1e6
    a.mode = 'grazing'
    const dx = Math.cos(angle),
      dy = Math.sin(angle),
      x = a.x,
      y = a.y
    let advancingWindows = 0,
      both = 0,
      tracerTravel = 0,
      previous = 0
    for (let tick = 0; tick < 450; tick++) {
      a.target = { x: a.x + 100 * dx, y: a.y + 100 * dy, value: 1 }
      const grain = a.membrane.grains[0],
        u = grain.u,
        v = grain.v
      p.time += 1 / 30
      p.move(a, 1 / 30)
      p.fluid.step(1 / 30)
      const ring = a.membrane.sectors,
        flux = ring.map((s) => s.flux)
      if (Math.min(...flux) < -a.length * 0.03 && Math.max(...flux) > a.length * 0.03) both++
      const area = ring.reduce((sum, s, i) => sum + s.radius * ring[(i + 1) % ring.length].radius, 0)
      assert(Math.abs(area / a.membrane.area - 1) < 1e-6)
      tracerTravel += Math.hypot(grain.u - u, grain.v - v)
      assert(a.membrane.grains.every((g) => Math.hypot(g.u, g.v) <= 0.966))
      if (tick % 15 === 14) {
        const distance = (a.x - x) * dx + (a.y - y) * dy
        if (distance - previous > a.length * 0.006) advancingWindows++
        previous = distance
      }
    }
    assert(advancingWindows >= 24, 'continued progress across consecutive half-second windows')
    assert(both > 400 && tracerTravel > 0.15)
    assert(previous > a.length * 0.55)
  }
})

test('an extended arm receives cytoplasm in proportion to its cross-sectional area', () => {
  const cell = specimen(new Pond(1000, 560, 2), 'amoeba', 0, 71)
  const m = cell.membrane,
    n = m.sectors.length
  for (const s of m.sectors) {
    const radius = 15 * (1 + 1.25 * Math.max(0, s.dx) ** 2)
    s.surface.x = s.dx * radius
    s.surface.y = s.dy * radius
    s.flux = 0
  }
  m.grains = Array.from({ length: 256 }, (_, i) => {
    const a = (2 * Math.PI * (i + 0.5)) / 256
    return { u: 0.65 * Math.cos(a), v: 0.65 * Math.sin(a), size: 0.025 }
  })
  streamCytoplasm(cell, 0, 15)
  const areas = m.wedgeAreas
  const expected = (areas[n / 4] + areas[n] - areas[(3 * n) / 4]) / areas[n]
  const observed = m.grains.filter((g) => g.x > 0).length / m.grains.length
  assert(expected > 0.7)
  assert(Math.abs(observed - expected) <= 2 / m.grains.length)
})

test('free amoebae capture living prey with their deforming surface', () => {
  let engulfed = false
  for (const [width, height, seed] of [
    [1000, 560, 2],
    [468, 766, 3],
  ]) {
    const p = new Pond(width, height, seed),
      grapple = p.grapple.bind(p)
    assert(p.cells.some((c) => c.membrane))
    let extracted = 0
    p.grapple = (link, dt) => {
      const before = link.intake,
        energy = link.hunter.energy,
        held = grapple(link, dt)
      if (link.hunter.membrane && link.feedingContact && link.hunter.energy > energy) {
        if (link.hunter.gulp?.time === p.time && link.prey.health === 0) engulfed = true
        else extracted += link.intake - before
      }
      return held
    }
    for (let i = 0; i < 7200 && !(engulfed && extracted > 0.1); i++) p.step(1 / 30)
    assert(extracted > 0.1, 'actual prey tissue feeds an amoeba in each field')
  }
  assert(engulfed, 'a mouth-sized prey cell is engulfed whole')
})

test('display interpolation preserves the solver, blends joints, and respects real and periodic edges', () => {
  const p = new Pond(500, 900, 21),
    frames = new SlideFrames(),
    c = p.cells[0]
  p.cells = [c]
  c.x = 499
  c.y = 30
  c.angle = 3.13
  updateHull(c)
  const n = c.nodes[1],
    x = n.x
  const b = p.addWaterBear('edge')
  b.entry = { axis: 'x', sign: 1, heading: 0 }
  b.x = -10
  const grain = p.food[0]
  grain.y = 899
  frames.capture(p)
  c.x = 1
  c.y = 34
  c.angle = -3.13
  n.x += 2
  b.x = -8
  grain.y = 1
  p.time += 1 / 30
  const rendered = frames.sample(p, 0.5),
    v = rendered.cells[0]
  assert.equal(v.x, 0)
  assert.equal(v.y, 32)
  assert(Math.abs(Math.abs(v.angle) - Math.PI) < 1e-8)
  assert(Math.abs(v.nodes[1].x - (x + 1)) < 1e-5)
  assert.equal(rendered.cells.at(-1).x, -9)
  assert.equal(rendered.food[0].y, 0)
  assert.equal(c.x, 1)
  assert.equal(n.x, x + 2)
  assert.equal(v.source, c)
  assert.equal(frames.sample(p, 1), p)
})
