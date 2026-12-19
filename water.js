'use strict'

const TAU = Math.PI * 2
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const wrap = (v, size) => v - size * Math.floor(v / size)
const offset = (v, size) => v - size * Math.round(v / size)
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const TISSUE = 0.44
const FOOD_LIMIT = 205
const REFERENCE_AREA = 560000

function randomStream(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let n = Math.imul(state ^ (state >>> 15), 1 | state)
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}

// The pipette can pick up clear water or a concentrated patch. Separate
// loads also allow a green field with few swimmers or open water thick with plankton.
function sampleConditions(seed) {
  const r = randomStream(seed ^ 0x832cf1a7)
  const position = 2 * r() - 1
  const departure = position * Math.abs(position) ** 0.72
  const load = 2 ** (departure * (position < 0 ? 2.95 : 1.56))
  const variation = (spread) => 2 ** ((r() - r()) * spread)
  const vegetation = clamp(1.12 * load * variation(1.22), 0.085, 3.15)
  const plankton = clamp(1.08 * load * variation(1.08), 0.11, 2.85)
  const sediment = clamp(load ** 0.75 * variation(1.48), 0.105, 2.85)
  const bacteria = clamp(Math.sqrt(plankton * sediment) * variation(0.59), 0.16, 2.15)
  return { vegetation, plankton, sediment, bacteria }
}

function poisson(mean, random) {
  let count = 0,
    product = Math.exp(mean)
  while (product > 1) {
    product *= random()
    count++
  }
  return Math.max(0, count - 1)
}

function weightedSample(entries, random) {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0)
  let draw = random() * total
  for (const entry of entries) {
    draw -= entry.weight
    if (draw <= 0) return entry
  }
  return entries[entries.length - 1]
}

function founderGenes(r, form) {
  const hunter = form === 'worm' || form === 'ciliate' || form === 'tardigrade'
  const grazer = form === 'flagellate' || form === 'amoeba'
  const autotroph = form === 'desmid' || form === 'diatom'
  return {
    form,
    size: r(),
    breadth: r(),
    taper: r(),
    flagellum: r(),
    cilia: r(),
    shell: r(),
    jaw:
      form === 'tardigrade'
        ? 0.92 + 0.08 * r()
        : form === 'worm'
        ? 0.73 + 0.26 * r()
        : form === 'amoeba'
        ? 0.55 + 0.38 * r()
        : hunter
        ? 0.48 + 0.51 * r()
        : grazer
        ? 0.14 + 0.46 * r()
        : 0,
    light: autotroph ? 0.84 + 0.16 * r() : form === 'flagellate' ? 0.34 + 0.61 * r() : 0.025 * r(),
    diet: r(),
    markings: r(),
  }
}

function inherit(genes, r) {
  const child = { ...genes }
  for (const key of Object.keys(child))
    if (key !== 'form' && !(key === 'jaw' && genes.jaw === 0) && r() < 0.52) {
      child[key] = clamp(child[key] + (r() - r()) * (r() < 0.06 ? 0.29 : 0.12), 0, 1)
    }
  return child
}

function updateHull(c) {
  c.cos = Math.cos(c.angle)
  c.sin = Math.sin(c.angle)
  c.bound = 0
  for (let i = 0; i < c.nodeCount; i++) {
    const n = c.nodes[i]
    n.wx = n.x * c.cos - n.y * c.sin
    n.wy = n.x * c.sin + n.y * c.cos
    if (i) {
      // The entire tapered segment fits inside the bounds of its two ends.
      const base = c.nodes[n.parent]
      n.left = Math.min(base.wx - base.r, n.wx - n.r)
      n.right = Math.max(base.wx + base.r, n.wx + n.r)
      n.top = Math.min(base.wy - base.r, n.wy - n.r)
      n.bottom = Math.max(base.wy + base.r, n.wy + n.r)
    }
    c.bound = Math.max(c.bound, Math.hypot(n.x, n.y) + n.r)
  }
}

function axial(c, index, t) {
  const parent = c.nodes[index].parent
  return (parent + (index - parent) * t) / (SPINE - 1)
}

// A feeding organ belongs to the hunter. The edible surface is a separate
// location on the prey. Both conditions must hold at the same contact.
function mouthSide(c, index, t, nx, ny, holding = false) {
  if (c.plan.lobe) return true
  if (index >= SPINE) return false
  const u = axial(c, index, t),
    ahead = nx * c.cos + ny * c.sin
  if (c.plan.bear) {
    const tip = c.nodes[0],
      neck = c.nodes[2],
      dx = tip.wx - neck.wx,
      dy = tip.wy - neck.wy
    return u < 0.2 && (nx * dx + ny * dy) / Math.max(0.001, Math.hypot(dx, dy)) > (holding ? 0.26 : 0.44)
  }
  if (c.plan.slipper) {
    const side = c.genes.markings < 0.5 ? -1 : 1
    return u > 0.12 && u < 0.47 && 0.57 * ahead + side * 0.82 * (ny * c.cos - nx * c.sin) > 0.44
  }
  return (c.plan.worm || c.plan.flag) && u < 0.2 && ahead > 0.43
}
function edibleTrunk(c, index, t) {
  if (c.membrane) {
    const n = c.nodes[index],
      radius = Math.hypot(n.x, n.y) * t
    const localWound = c.ruptured && Math.abs(offset(index - c.woundIndex, MEMBRANE_SAMPLES)) <= 1
    return radius <= Math.sqrt(c.length * c.width) * 0.65 && (c.tissue[index] > 0.31 || localWound)
  }
  if (index >= SPINE) return false
  const u = axial(c, index, t),
    parent = c.nodes[index].parent
  return (
    u >= 0.265 &&
    u <= 0.74 &&
    ((1 - t) * c.tissue[parent] + t * c.tissue[index] > 0.31 ||
      (c.ruptured && Math.abs(index - c.woundIndex) <= 1))
  )
}
function trunkSite(prey) {
  let best = 5,
    score = -1
  for (let i = 3; i <= 7; i++) {
    const available = prey.tissue[i] * prey.nodes[i].r * (1 - 0.11 * Math.abs(i - 5))
    if (available > score) {
      best = i
      score = available
    }
  }
  return best
}
function huntPoint(c, prey, pond) {
  if (prey.membrane) return { x: prey.x + prey.vx * 0.14, y: prey.y + prey.vy * 0.14 }
  const i = trunkSite(prey),
    n = prey.nodes[i],
    a = prey.nodes[i - 1],
    b = prey.nodes[i + 1]
  const tx = b.wx - a.wx,
    ty = b.wy - a.wy,
    d = Math.max(0.01, Math.hypot(tx, ty))
  const nx = -ty / d,
    ny = tx / d
  const relX = offset(c.x - prey.x - n.wx, pond.width),
    relY = offset(c.y - prey.y - n.wy, pond.height)
  const lateral = relX * nx + relY * ny,
    along = (relX * tx + relY * ty) / d
  const clearance = n.r + c.width * 0.65
  const goAround = Math.abs(along) > prey.length * 0.21 && Math.abs(lateral) < clearance * 1.9
  const side = Math.abs(lateral) > 0.5 ? Math.sign(lateral) : c.pattern % 2 ? 1 : -1
  const flank = goAround ? side * (clearance + c.length * 0.31) : 0
  const lead = Math.min(0.28, Math.hypot(relX, relY) / 360)
  return { x: prey.x + n.wx + nx * flank + prey.vx * lead, y: prey.y + n.wy + ny * flank + prey.vy * lead }
}

function captureReach(c) {
  if (c.plan.bear) return Math.min(5, c.width * 0.1)
  return clamp(c.width * (c.plan.lobe ? 0.12 : 0.065), 0.45, 2.3)
}
function macroHunter(c) {
  return c.plan.bear || (c.plan.worm && c.genes.jaw > 0.6) || (c.plan.slipper && c.genes.jaw > 0.82)
}

// Count pump strokes from the mouth's cross-section and the distance it can
// draw material in one stroke. Long, thin prey must still pass lengthwise.
function mouthfulsFor(hunter, length, width) {
  const jaw = hunter.genes.jaw
  const gape = hunter.width * ((hunter.plan.lobe ? 0.46 : hunter.plan.slipper ? 0.31 : 0.18) + 0.15 * jaw)
  const stroke = hunter.length * (0.16 + 0.09 * jaw + (hunter.plan.lobe ? 0.24 : 0))
  return Math.max(1, length / stroke) * Math.max(1, (width / gape) ** 2)
}

function preyInterior(prey, site) {
  const tip = prey.nodes[site.index],
    root = prey.nodes[tip.parent]
  return {
    x: prey.x + root.wx + (tip.wx - root.wx) * site.t,
    y: prey.y + root.wy + (tip.wy - root.wy) * site.t,
  }
}

function contact(a, b, dx, dy, resealing = false) {
  let best = null,
    mealA = null,
    mealB = null
  const reachA = captureReach(a),
    reachB = captureReach(b)
  const tryA =
    !a.ruptured && (!a.grip || (resealing && a.grip.prey === b)) && !a.cooldown && a.genes.jaw > 0.08
  const tryB = !b.ruptured && !b.grip && !b.cooldown && b.genes.jaw > 0.08
  const padding = Math.max(tryA ? reachA : 0, tryB ? reachB : 0)
  for (let i = 1; i < a.nodeCount; i++) {
    const end = a.nodes[i]
    const left = end.left - dx - padding, right = end.right - dx + padding
    const top = end.top - dy - padding, bottom = end.bottom - dy + padding
    if (left > b.bound || right < -b.bound || top > b.bound || bottom < -b.bound) continue
    const start = a.nodes[end.parent],
      ux = end.wx - start.wx,
      uy = end.wy - start.wy
    const au = ux * ux + uy * uy
    for (let j = 1; j < b.nodeCount; j++) {
      const tip = b.nodes[j]
      if (tip.right < left || tip.left > right || tip.top > bottom || tip.bottom < top) continue
      const root = b.nodes[tip.parent]
      const vx = tip.wx - root.wx,
        vy = tip.wy - root.wy
      const rx = start.wx - dx - root.wx,
        ry = start.wy - dy - root.wy
      const bv = Math.max(0.0001, vx * vx + vy * vy),
        uv = ux * vx + uy * vy,
        ur = ux * rx + uy * ry,
        vr = vx * rx + vy * ry
      const den = au * bv - uv * uv
      let s = den > 1e-7 ? clamp((uv * vr - ur * bv) / den, 0, 1) : 0
      let t = (uv * s + vr) / bv
      if (t < 0 || t > 1) {
        t = clamp(t, 0, 1)
        s = clamp((uv * t - ur) / Math.max(0.0001, au), 0, 1)
      }
      const ax = start.wx + s * ux,
        ay = start.wy + s * uy,
        bx = root.wx + t * vx,
        by = root.wy + t * vy
      const x = dx + bx - ax,
        y = dy + by - ay
      const ra = start.r + (end.r - start.r) * s,
        rb = root.r + (tip.r - root.r) * t
      const rr = ra + rb,
        d2 = x * x + y * y
      if (d2 >= (rr + padding) ** 2) continue
      const dist = Math.sqrt(d2),
        depth = rr - dist
      const nx = dist > 1e-5 ? x / dist : Math.cos(a.angle),
        ny = dist > 1e-5 ? y / dist : Math.sin(a.angle)
      const hit = {
        i,
        j,
        s,
        t,
        depth,
        nx,
        ny,
        ax: ax + nx * ra,
        ay: ay + ny * ra,
        bx: bx - nx * rb,
        by: by - ny * rb,
      }
      if (depth > 0 && (!best || depth > best.depth)) best = hit
      if (
        tryA &&
        depth >= -reachA &&
        edibleTrunk(b, j, t) &&
        mouthSide(a, i, s, nx, ny) &&
        (!mealA || depth > mealA.depth)
      )
        mealA = hit
      if (
        tryB &&
        depth >= -reachB &&
        edibleTrunk(a, i, s) &&
        mouthSide(b, j, t, -nx, -ny) &&
        (!mealB || depth > mealB.depth)
      )
        mealB = hit
    }
  }
  return best || mealA || mealB ? { separation: best, mealA, mealB } : null
}

// During a border crossing, the animal has one physical copy on its entry
// axis. Restore the periodic boundary once the last foot is inside the field.
function placeCell(c, x, y, pond) {
  const entry = c.entry
  c.x = entry?.axis === 'x' ? x : wrap(x, pond.width)
  c.y = entry?.axis === 'y' ? y : wrap(y, pond.height)
  if (entry) {
    const position = c[entry.axis]
    const span = entry.axis === 'x' ? pond.width : pond.height
    const inside = entry.sign > 0 ? position : span - position
    if (inside > c.bound + c.length * 0.06 + 5) c.entry = null
  }
}
function sharesBoundary(a, b, pond) {
  if ((a.entry?.axis === 'x' || b.entry?.axis === 'x') && Math.abs(a.x - b.x) > pond.width * 0.5) return false
  if ((a.entry?.axis === 'y' || b.entry?.axis === 'y') && Math.abs(a.y - b.y) > pond.height * 0.5)
    return false
  return true
}

// A stalked bell senses traffic above it without exchanging collision forces.
// Test the coiled stalk and the space the bell needs to extend back into.
function brushBell(bell, passer, pond, radius = 0) {
  const stalk = bell.stalk
  if (stalk.contract === 1) return
  const dx = offset(passer.x - bell.x, pond.width),
    dy = offset(passer.y - bell.y, pond.height)
  const reach = bell.bound + stalk.length + (passer.bound ?? radius)
  if (dx * dx + dy * dy > reach * reach) return

  const base = bell.nodes[SPINE - 1]
  const sx = offset(bell.x + base.wx - stalk.x, pond.width),
    sy = offset(bell.y + base.wy - stalk.y, pond.height)
  const span = Math.max(0.001, Math.hypot(sx, sy))
  const ux = sx / span,
    uy = sy / span,
    extension = Math.max(0, stalk.length - span)
  function touches(x, y, r) {
    // The narrow shaft runs from the anchor to the base of the bell.
    const bx = x - base.wx,
      by = y - base.wy
    const t = clamp(bx * ux + by * uy, -span, 0)
    if ((bx - t * ux) ** 2 + (by - t * uy) ** 2 <= (r + 0.6) ** 2) return true
    // Sweep the current profile along the missing length of stalk. Otherwise
    // the crown repeatedly reopens into a foot that hasn't moved away yet.
    for (const n of bell.nodes) {
      const px = x - n.wx,
        py = y - n.wy
      const d = clamp(px * ux + py * uy, 0, extension)
      if ((px - d * ux) ** 2 + (py - d * uy) ** 2 <= (r + n.r) ** 2) return true
    }
    return false
  }
  const covered = radius > 0
    ? touches(dx, dy, radius)
    : passer.nodes.some((n) => touches(dx + n.wx, dy + n.wy, n.r))
  if (covered) stalk.contract = 1
}

// Constraint mobility includes rotation about each animal's centre. Each
// attachment stays on its original section of tissue as the body deforms.
function correct(a, b, nx, ny, ax, ay, bx, by, distance, pond) {
  const ta = ax * ny - ay * nx,
    tb = bx * ny - by * nx
  const ma = 1 / (a.length * a.width),
    mb = 1 / (b.length * b.width)
  const ia = (ma * 8) / (a.length * a.length + a.width * a.width),
    ib = (mb * 8) / (b.length * b.length + b.width * b.width)
  const force = distance / (ma + mb + ta * ta * ia + tb * tb * ib)
  placeCell(a, a.x - nx * force * ma, a.y - ny * force * ma, pond)
  placeCell(b, b.x + nx * force * mb, b.y + ny * force * mb, pond)
  a.angle -= clamp(ta * force * ia, -0.18, 0.18)
  b.angle += clamp(tb * force * ib, -0.18, 0.18)
  updateHull(a)
  updateHull(b)
}

function attach(c, index, t, nx, ny) {
  const b = c.nodes[index],
    a = c.nodes[b.parent]
  const dx = b.x - a.x,
    dy = b.y - a.y,
    length = Math.max(0.00001, Math.hypot(dx, dy))
  const x = nx * c.cos + ny * c.sin,
    y = ny * c.cos - nx * c.sin
  return { index, t, along: (x * dx + y * dy) / length, across: (y * dx - x * dy) / length }
}
function anchor(c, site) {
  const b = c.nodes[site.index],
    a = c.nodes[b.parent],
    dx = b.x - a.x,
    dy = b.y - a.y
  const length = Math.max(0.00001, Math.hypot(dx, dy)),
    r = a.r + (b.r - a.r) * site.t
  // The contact normal turns with its particular section of the animal,
  // even when that section bends relative to the rest of the body.
  const x = a.x + dx * site.t + (r * (site.along * dx - site.across * dy)) / length
  const y = a.y + dy * site.t + (r * (site.along * dy + site.across * dx)) / length
  return { x: x * c.cos - y * c.sin, y: x * c.sin + y * c.cos }
}

const closedCrown = 0.42

function touchesFood(c, f, pond) {
  if (c.entry && !sharesBoundary(c, f, pond)) return false
  const dx = offset(f.x - c.x, pond.width),
    dy = offset(f.y - c.y, pond.height)
  const reach = c.stalk ? 4.1 : 1.35
  if (dx * dx + dy * dy > (c.bound + reach) ** 2) return false
  for (let i = 1; i < c.nodeCount; i++) {
    const b = c.nodes[i],
      a = c.nodes[b.parent],
      ex = b.wx - a.wx,
      ey = b.wy - a.wy
    const t = clamp(((dx - a.wx) * ex + (dy - a.wy) * ey) / Math.max(0.001, ex * ex + ey * ey), 0, 1)
    const x = dx - a.wx - t * ex,
      y = dy - a.wy - t * ey,
      d = Math.hypot(x, y)
    if (d > a.r + (b.r - a.r) * t + reach) continue
    const nx = x / Math.max(0.001, d),
      ny = y / Math.max(0.001, d)
    if (c.stalk ? i <= 2 && nx * c.cos + ny * c.sin > 0.15 : mouthSide(c, i, t, nx, ny)) return true
  }
  return false
}

// Relative occurrence in open water, on vegetation and in sediment.
const habitatAffinity = {
  worm:       { water: 0.25, plant: 0.75, sediment: 1.5 },
  flagellate: { water: 1.7,  plant: 1.05, sediment: 0.8 },
  ciliate:    { water: 1.3,  plant: 0.9,  sediment: 1.2 },
  amoeba:     { water: 0.25, plant: 1.05, sediment: 1.65 },
  diatom:     { water: 0.55, plant: 1.3,  sediment: 1.15 },
  bell:       { water: 0.08, plant: 1.6,  sediment: 1.15 },
  desmid:     { water: 1.05, plant: 1.15, sediment: 0.5 },
}

class Pond {
  constructor(width, height, seed, options = {}) {
    const sampleFraction = Math.min(1, (width * height) / REFERENCE_AREA)
    this.width = width
    this.height = height
    this.seed = seed
    this.conditions = sampleConditions(seed)
    this.random = randomStream(seed)
    this.fluid = new Fluid(width, height)
    this.cells = []
    this.food = []
    this.grips = []
    this.feedingColumns = []
    this.remnants = []
    this.beds = []
    this.time = 0
    this.foodClock = 0
    const r = this.random
    this.beds = sampleBeds(width, height, r, this.conditions)
    const foodDensity = Math.min(
      FOOD_LIMIT - 5,
      Math.round(100 * Math.sqrt(this.conditions.sediment * this.conditions.plankton)),
    )
    for (let i = 0; i < Math.round(foodDensity * sampleFraction); i++) this.growFood()
    this.seedCommunity(sampleFraction)
    // Passive tracer specks make the otherwise transparent flow observable.
    const suspended = Math.round(190 * Math.min(2.2, this.conditions.sediment))
    this.silt = Array.from({ length: Math.round(suspended * sampleFraction) }, () => ({
      x: r() * width,
      y: r() * height,
      r: 0.26 + r() ** 2 * 0.94,
      angle: r() * TAU,
      depth: r(),
      phase: r() * TAU,
    }))
    this.scratch = { x: 0, y: 0 }
    this.microbes = new MicrobialWater(this, sampleFraction)
    // A drop has room for a single water bear. Only an empty field waits for a visitor.
    if (options.tardigrade || r() < 1 / 3) this.addWaterBear(options.tardigrade ? 'center' : 'resident')
    else this.scheduleBearVisit()
    this.nextSediment = (12 + r() * 45) / Math.sqrt(this.conditions.plankton)
    this.volvox = seedVolvox(this)
  }

  seedCommunity(sampleFraction) {
    const r = this.random
    const plankton = this.conditions.plankton
    const sites = [{ bed: null, habitat: 'water', weight: 4.5 * sampleFraction }]
    for (const bed of this.beds) {
      const habitat = bed.kind === 'floc' || bed.kind === 'diatoms' ? 'sediment' : 'plant'
      sites.push({ bed, habitat, weight: Math.sqrt(bed.extent / 60) })
    }
    // Draw the surrounding population first. Related individuals can share a
    // patch, and a lineage present in sediment may miss the initial field.
    const regional = forms.map((form) => ({ form, abundance: 0.10 + r() ** 2 }))
    const pools = {}
    for (const habitat of ['water', 'plant', 'sediment']) {
      pools[habitat] = regional.map(({ form, abundance }) => ({
        form,
        weight: abundance * habitatAffinity[form][habitat],
      }))
    }
    this.sourceLineages = []
    // Moving a lineage to a sharp plant shouldn't reroll the other species.
    const chooseHost = randomStream(this.seed ^ 0x19574ef)
    let hosts
    const sources = 3 + poisson(6.1 * Math.sqrt(sampleFraction) * plankton ** 0.25, r)
    for (let lineage = 0; lineage < sources; lineage++) {
      let { bed, habitat } = weightedSample(sites, r)
      let { form } = weightedSample(pools[habitat], r)
      if (form === 'bell' && !focusedPlant(bed)) {
        hosts ||= sites.filter((s) => focusedPlant(s.bed))
        if (hosts.length) bed = weightedSample(hosts, chooseHost).bed
        else form = weightedSample(pools[habitat].filter((s) => s.form !== 'bell'), chooseHost).form
      }
      this.sourceLineages.push({ genes: founderGenes(r, form), lineage, bed, weight: 0.45 + 1.9 * r() ** 2 })
    }

    const count = Math.min(
      54,
      Math.max(
        1,
        Math.round(2 * Math.min(plankton, 1)) + poisson((8 + 16 * r()) * sampleFraction * plankton, r),
      ),
    )
    const budget = this.populationBudget(0.034)
    let area = 0
    for (let i = 0; i < count; i++) {
      const { genes, lineage, bed } = weightedSample(this.sourceLineages, r)
      const variant = inherit(genes, r),
        plan = bodyPlan(variant)
      if (area && area + plan.area > budget) continue
      const nearBed = bed && (plan.bell || r() < 0.74)
      const point = nearBed ? bedPoint(bed, r, plan.bell) : { x: r() * this.width, y: r() * this.height }
      if (!point) continue
      if (nearBed && !plan.bell) {
        const spread = 32 + plan.length * 1.65
        point.x += (r() - r()) * spread
        point.y += (r() - r()) * spread
      }
      this.spawn(variant, point.x, point.y, 0, lineage, 16 + r() * 38, plan, bed)
      area += plan.area
    }
  }

  populationBudget(fraction = 0.046) {
    return this.width * this.height * fraction * clamp(this.conditions.plankton ** 0.61, 0.37, 1.84)
  }

  scheduleBearVisit() {
    this.nextBear = this.time + 20 - Math.log1p(-this.random()) * 110
  }
  addWaterBear(placement = 'resident') {
    this.nextBear = Infinity
    if (this.cells.some((c) => c.plan.bear && c.health > 0)) return null
    const r = this.random,
      genes = founderGenes(r, 'tardigrade')
    const candidates = this.beds.filter((b) => !b.loose)
    const bed = candidates.length ? candidates[Math.floor(r() * candidates.length)] : null
    const margin = bodyPlan(genes).length * 0.7
    let x = bed ? bed.x + (r() - 0.5) * 26 : r() * this.width
    let y = bed ? bed.y + (r() - 0.5) * 26 : r() * this.height
    if (placement === 'center') {
      // Centre the test sighting so its feet are visible without a camera or label.
      x = this.width * (0.47 + 0.06 * r())
      y = this.height * (0.47 + 0.06 * r())
      // Keep the whole animal inside the initial field for visual inspection.
      x = clamp(x, Math.min(margin, this.width * 0.32), Math.max(this.width - margin, this.width * 0.68))
      y = clamp(y, Math.min(margin, this.height * 0.32), Math.max(this.height - margin, this.height * 0.68))
    }
    const bear = this.spawn(genes, x, y, 0, -1, placement === 'center' ? 32 : 6 + r() * 22)
    if (placement === 'edge') {
      const vertical = r() * (this.width + this.height) < this.height
      const sign = r() < 0.5 ? 1 : -1
      const margin = bear.bound + bear.length * 0.06 + 5
      const span = vertical ? this.height : this.width
      const borderMargin = Math.min(margin, span * 0.4)
      const across = borderMargin + r() * (span - 2 * borderMargin)
      const edgePosition = sign > 0 ? -margin : (vertical ? this.width : this.height) + margin
      const heading = (vertical ? (sign > 0 ? 0 : Math.PI) : sign * Math.PI * 0.5) + (r() - 0.5) * 0.7
      bear.entry = { axis: vertical ? 'x' : 'y', sign, heading }
      bear.x = vertical ? edgePosition : across
      bear.y = vertical ? across : edgePosition
      bear.angle = heading
      updateHull(bear)
    }
    return bear
  }

  spawn(g, x, y, generation, lineage, age = 0, p = bodyPlan(g), bed = null) {
    const anchor = p.bell ? bellAnchor(bed, x, y) : null
    if (p.bell && !anchor) return null
    const r = this.random,
      { length: L, breadth, area, reserve } = p
    const c = {
      x: wrap(x, this.width),
      y: wrap(y, this.height),
      angle: r() * TAU,
      vx: 0,
      vy: 0,
      spin: 0,
      flex: 0,
      steer: 0,
      plan: p,
      genes: g,
      adultLength: L,
      breadth,
      area,
      reserve,
      length: L,
      width: L * breadth,
      energy: reserve * (0.46 + r() * 0.45),
      health: 1,
      age,
      generation,
      lineage,
      pattern: Math.floor(r() * 2 ** 32),
      phase: r() * TAU,
      gait: r() * TAU,
      grip: null,
      target: null,
      mode: 'drifting',
      cooldown: 0,
      senseIn: r() * 0.3,
      reverse: 0,
      stamina: 1,
      splitIn: 0,
      growth: null,
      relaxing: false,
      glide: null,
      ruptured: false,
      gulp: null,
      flash: 0,
      cover: 0.1,
      crowding: 0,
      grazeIn: 0,
      flowSample: { x: 0, y: 0 },
      nodes: Array.from({ length: p.bear ? BEAR_NODES : p.lobe ? MEMBRANE_SAMPLES + 1 : SPINE }, joint),
      membrane: null,
      tail: Array.from({ length: p.flag ? FLAGELLUM_NODES : 0 }, joint),
      elements: [],
      stalk: null,
      bearState: p.bear
        ? { neckX: 0, neckY: 0, waypoint: null, patch: null, searchUntil: 0, track: null, trackUntil: 0 }
        : null,
      feet: p.bear
        ? Array.from({ length: 8 }, () => ({ planted: false, anchorX: null, anchorY: null }))
        : null,
    }
    if (p.lobe) c.membrane = amoebaMembrane(c.pattern)
    this.grow(c)
    shapeCell(c, 0)
    updateHull(c)
    c.tissue = new Float64Array(c.nodeCount).fill(1)
    c.weights = Float64Array.from(c.nodes.slice(0, c.nodeCount), (n) => n.r * n.r)
    const total = c.weights.reduce((a, b) => a + b, 0)
    for (let i = 0; i < c.nodeCount; i++) c.weights[i] /= total
    if (anchor) this.settleBell(c, anchor)
    this.cells.push(c)
    return c
  }

  settleBell(c, anchor) {
    const { x, y } = bedToWorld(anchor.bed, anchor.localX, anchor.localY)
    const length = c.adultLength * (0.7 + 0.85 * this.random())
    c.stalk = {
      ...anchor,
      x: wrap(x, this.width),
      y: wrap(y, this.height),
      length,
      contract: 0,
      restAngle: c.angle,
    }
    c.x = wrap(x + c.cos * (length + c.length * 0.46), this.width)
    c.y = wrap(y + c.sin * (length + c.length * 0.46), this.height)
  }

  holdBell(c, dt) {
    const stalk = c.stalk,
      base = c.nodes[SPINE - 1]
    const dx = offset(c.x + base.wx - stalk.x, this.width),
      dy = offset(c.y + base.wy - stalk.y, this.height)
    const d = Math.max(0.001, Math.hypot(dx, dy)),
      target = stalk.length * (1 - 0.79 * stalk.contract)
    const adjust = (target - d) * (1 - Math.exp(-dt * (stalk.contract > 0.5 ? 17 : 4)))
    c.x = wrap(c.x + (dx / d) * adjust, this.width)
    c.y = wrap(c.y + (dy / d) * adjust, this.height)
    const alignment = turn(c.angle, Math.atan2(dy, dx))
    c.angle += dt * (2.4 * alignment + 0.33 * turn(c.angle, stalk.restAngle))
    stalk.contract = Math.max(0, stalk.contract - dt * 0.32)
    updateHull(c)
    // Cilia pull fluid into the crown and discharge it to either side.
    if (stalk.contract > closedCrown) return
    const head = c.nodes[0],
      x = c.x + head.wx,
      y = c.y + head.wy,
      pump = dt * (12 + 10 * c.genes.cilia)
    this.fluid.push(x + c.cos * 13, y + c.sin * 13, -c.cos * pump, -c.sin * pump)
    for (const side of [-1, 1]) {
      const nx = -c.sin * side,
        ny = c.cos * side
      this.fluid.push(x + nx * 12, y + ny * 12, (c.cos * 0.5 + nx) * pump, (c.sin * 0.5 + ny) * pump)
    }
  }
  // Index only the columns that a feeding current can reach, including across
  // the slide boundary. Dense drops contain hundreds of potential tracers.
  prepareFeedingCurrents() {
    const { nx, dx } = this.fluid
    if (this.feedingColumns.length !== nx) this.feedingColumns = Array.from({ length: nx }, () => [])
    for (const column of this.feedingColumns) column.length = 0
    for (const c of this.cells) {
      const s = c.stalk
      if (!s || s.contract > closedCrown) continue
      // Each patch is tangent to its lip so the current turns at the crown.
      const head = c.nodes[0]
      s.reach = head.r * 1.5
      s.flowX = c.x + head.wx + (head.r + s.reach) * c.cos
      s.flowY = c.y + head.wy + (head.r + s.reach) * c.sin
      s.pump = (6 + 8 * c.genes.cilia) * (1 - s.contract)
      const first = Math.floor((s.flowX - s.reach) / dx)
      const last = Math.min(first + nx - 1, Math.floor((s.flowX + s.reach) / dx))
      for (let k = first; k <= last; k++) this.feedingColumns[wrap(k, nx)].push(c)
    }
  }

  // The fluid grid is wider than a bell's mouth. Resolve the local circulation
  // for small suspended particles without applying a second shove to swimmers.
  particleFlow(x, y, out) {
    this.fluid.sample(x, y, out)
    const column = this.feedingColumns[wrap(Math.floor(x / this.fluid.dx), this.fluid.nx)]
    if (!column) return out
    for (const bell of column) {
      const jet = bell.stalk
      const dx = offset(x - jet.flowX, this.width)
      if (Math.abs(dx) > jet.reach) continue
      const dy = offset(y - jet.flowY, this.height)
      if (Math.abs(dy) > jet.reach) continue
      const u = (dx * bell.cos + dy * bell.sin) / jet.reach
      const v = (dy * bell.cos - dx * bell.sin) / jet.reach
      const falloff = 1 - u * u - v * v
      if (falloff <= 0) continue
      // A pair of closed eddies: inward across the crown, outward on the
      // flanks. Both velocity components vanish at the edge of the patch.
      const strength = jet.pump * falloff
      const axial = strength * (4 * v * v - falloff)
      const lateral = -strength * 4 * u * v
      out.x += axial * bell.cos - lateral * bell.sin
      out.y += axial * bell.sin + lateral * bell.cos
    }
    return out
  }
  grow(c) {
    const initial = c.growth
    const endAge = initial ? initial.age + initial.duration : c.age
    const maturity = 0.63 + 0.37 * Math.min(1, endAge / (c.plan.bear ? 35 : 25))
    c.length = c.adultLength * maturity
    c.width = c.length * c.breadth
    if (initial) {
      const t = smoothFraction((c.age - initial.age) / initial.duration)
      c.length = initial.length + t * (c.length - initial.length)
      c.width = initial.width + t * (c.width - initial.width)
      if (t === 1) c.growth = null
    }
  }

  // Give new tissue its actual dimensions before the next contact or drag
  // solve. The change of body coordinates is not a propulsive stroke.
  beginGrowth(c, length, width, duration) {
    c.growth = { age: c.age, length, width, duration }
    this.grow(c)
    shapeCell(c, 0)
    if (c.stalk) {
      const s = c.stalk, base = c.nodes[SPINE - 1]
      s.contract = 1
      c.x = wrap(s.x + (s.length * 0.21 - base.x) * c.cos, this.width)
      c.y = wrap(s.y + (s.length * 0.21 - base.x) * c.sin, this.height)
    }
    updateHull(c)
  }
  addFood(x, y, value, chemistry, detritus = false) {
    if (this.food.length < FOOD_LIMIT)
      this.food.push({
        x: wrap(x, this.width),
        y: wrap(y, this.height),
        value,
        chemistry,
        detritus,
        angle: this.random() * TAU,
        phase: this.random() * TAU,
      })
  }
  growFood() {
    const r = this.random,
      b = this.beds[Math.floor(r() * this.beds.length)]
    if (!b) {
      this.addFood(r() * this.width, r() * this.height, 0.65 + r(), r())
      return
    }
    const site = bedPoint(b, r)
    this.addFood(
      site.x + (r() - r()) * 22,
      site.y + (r() - r()) * 22,
      0.6 + 1.7 * r(),
      b.chemistry,
    )
  }
  receiveRestingStage() {
    const r = this.random
    this.nextSediment =
      this.time + (10 - Math.log(Math.max(1e-8, 1 - r())) * 29) / Math.sqrt(this.conditions.plankton)
    if (this.food.reduce((n, f) => n + Number(Boolean(f.resting)), 0) >= 5) return
    const donor = weightedSample(this.sourceLineages, r)
    const genes = inherit(donor.genes, r),
      plan = bodyPlan(genes)
    const point = donor.bed ? bedPoint(donor.bed, r, plan.bell) : { x: r() * this.width, y: r() * this.height }
    if (!point) return
    const { x, y } = point
    const anchor = plan.bell ? bellAnchor(donor.bed, x, y) : null
    if (plan.bell && !anchor) return
    this.food.push({
      x: wrap(x, this.width),
      y: wrap(y, this.height),
      angle: r() * TAU,
      phase: r() * TAU,
      chemistry: genes.diet,
      detritus: true,
      value: plan.reserve * (TISSUE + 0.42),
      resting: {
        genes, plan, lineage: donor.lineage, hatchAt: this.time + 16 + r() * 37, anchor,
      },
    })
  }

  positionRestingStage(f) {
    const { bed, localX, localY } = f.resting.anchor
    const point = bedToWorld(bed, localX, localY)
    f.x = wrap(point.x, this.width)
    f.y = wrap(point.y, this.height)
  }

  hatchRestingStages(area, budget) {
    for (const f of this.food) {
      const stage = f.resting
      if (!stage) continue
      const cost = stage.plan.reserve * TISSUE
      if (f.value < cost * 1.2) {
        f.resting = null
        continue
      }
      if (this.time < stage.hatchAt || area + stage.plan.area > budget || this.cells.length >= 60) continue
      const a = stage.anchor
      const site = a ? bedToWorld(a.bed, a.localX, a.localY) : f
      const young = this.spawn(stage.genes, site.x, site.y, 1, stage.lineage, 0, stage.plan, a?.bed)
      if (!young) continue
      young.energy = f.value - cost
      // Begin inside the same resting shell drawn by both particle renderers.
      const diameter = 2.2 + 1.3 * Math.sqrt(f.value)
      if (!young.stalk) young.angle = f.angle
      this.beginGrowth(young, Math.min(young.length, diameter * 1.16),
        Math.min(young.width, diameter * 0.87), 2.4)
      area += young.area
      f.value = 0
      f.resting = null
    }
  }

  driftPlantMatter(dt) {
    for (const b of this.beds) {
      if (!b.loose) continue
      const co = Math.cos(b.angle),
        si = Math.sin(b.angle),
        half = Math.max(2, b.extent * 0.36)
      const reach = Math.hypot(Math.max(-b.shape.left, b.shape.right), Math.max(-b.shape.top, b.shape.bottom))
      const end = this.fluid.sample(b.x + co * half, b.y + si * half, this.scratch)
      const ex = end.x,
        ey = end.y
      const back = this.fluid.sample(b.x - co * half, b.y - si * half, this.scratch)
      let vx = (ex + back.x) * 0.23,
        vy = (ey + back.y) * 0.23
      let spin = (((ey - back.y) * co - (ex - back.x) * si) / (2 * half)) * 0.42
      for (const c of this.cells) {
        if (c.stalk) continue
        if (c.entry && !sharesBoundary(c, b, this)) continue
        const dx = offset(c.x - b.x, this.width),
          dy = offset(c.y - b.y, this.height)
        if (Math.hypot(dx, dy) > reach + c.bound) continue
        for (let i = 0; i < SPINE; i += 2) {
          const n = c.nodes[i],
            px = dx + n.wx,
            py = dy + n.wy
          const lx = px * co + py * si,
            ly = py * co - px * si
          if (plantDistance(b.shape, lx, ly, n.r, this.scratch) >= n.r) continue
          const bx = this.scratch.x * co - this.scratch.y * si,
            by = this.scratch.x * si + this.scratch.y * co
          const sx = bx - px,
            sy = by - py
          const distance = Math.hypot(sx, sy)
          if (distance > 0.001) {
            const speed = clamp((c.vx * sx + c.vy * sy) / distance, 0, 13) * 0.2
            vx += (sx / distance) * speed
            vy += (sy / distance) * speed
            spin += (((bx * sy - by * sx) / distance) * speed) / (half * half)
            break
          }
        }
      }
      const dx = clamp(vx, -4, 4) * dt,
        dy = clamp(vy, -4, 4) * dt,
        rotation = clamp(spin, -0.065, 0.065) * dt
      b.x = wrap(b.x + dx, this.width)
      b.y = wrap(b.y + dy, this.height)
      b.angle += rotation
      for (const c of this.cells)
        if (c.stalk?.bed === b) {
          const site = bedToWorld(b, c.stalk.localX, c.stalk.localY)
          c.stalk.x = wrap(site.x, this.width)
          c.stalk.y = wrap(site.y, this.height)
        }
    }
  }
  shelter(c) {
    let nearest = 120
    for (const b of this.beds) {
      bedImages(
        b,
        this.width,
        this.height,
        c.x - nearest,
        c.y - nearest,
        c.x + nearest,
        c.y + nearest,
        (x, y, co, si) => {
          const dx = c.x - x,
            dy = c.y - y
          nearest = Math.max(0, plantDistance(b.shape, dx * co + dy * si, dy * co - dx * si, nearest))
        },
      )
      if (!nearest) break
    }
    return 0.09 + 0.91 * Math.exp((-nearest * nearest) / 1100)
  }

  appetite(a, b) {
    if (a.ruptured || a.stalk || b.stalk) return 0
    if (a.genes.jaw < 0.08 || a.energy >= a.reserve * 1.02) return 0
    const hunger = clamp(1.18 - a.energy / a.reserve, 0, 1.1)
    const kin = a.lineage === b.lineage ? 0.14 : 1
    const ratio = Math.sqrt((a.length * a.width) / (b.length * b.width))
    const shelter = 1 - (0.75 * b.cover) / (1 + b.width / 14)
    const reward = Math.min(1, b.reserve / (a.reserve * 0.21))
    return (
      ((hunger * kin * ratio * (0.09 + 2.3 * a.genes.jaw ** 2)) / (0.56 + b.genes.shell)) *
      shelter *
      reward *
      (1.22 - b.health * 0.22)
    )
  }
  digestion(c, f) {
    const d = c.genes.diet - f.chemistry
    return f.detritus ? 0.35 + 0.59 * c.genes.jaw : 0.22 + 0.75 * Math.exp(-8 * d * d)
  }
  forageWaypoint(c) {
    const state = c.bearState,
      r = this.random,
      old = state.waypoint
    if (
      old &&
      state.searchUntil > this.time &&
      Math.hypot(offset(old.x - c.x, this.width), offset(old.y - c.y, this.height)) > c.length * 0.2
    )
      return old
    let next = null,
      best = 0
    for (const b of this.beds) {
      const dx = offset(b.x - c.x, this.width),
        dy = offset(b.y - c.y, this.height),
        d = Math.hypot(dx, dy)
      const foodCue = ((b.kind === 'floc' ? 1.5 : 1) * (0.8 + 0.35 * r())) / (1 + (d / (c.length * 1.9)) ** 2)
      const score = foodCue * (b === state.patch ? 0.17 : 1)
      if (score > best) {
        best = score
        next = b
      }
    }
    if (next) {
      const site = bedPoint(next, r)
      state.waypoint = {
        x: wrap(site.x, this.width),
        y: wrap(site.y, this.height),
      }
    } else {
      const angle = c.angle + (r() - 0.5) * 1.6
      state.waypoint = {
        x: wrap(c.x + c.length * 1.7 * Math.cos(angle), this.width),
        y: wrap(c.y + c.length * 1.7 * Math.sin(angle), this.height),
      }
    }
    state.patch = next
    state.searchUntil = this.time + 16 + 14 * r()
    return state.waypoint
  }

  sense(c) {
    if (c.entry) {
      c.cover = this.shelter(c)
      c.mode = 'entering'
      c.target = null
      return
    }
    const previous = c.mode,
      oldTarget = c.target,
      hunter = macroHunter(c),
      radius = (65 + c.length * 0.7 + c.genes.cilia * 31) * (hunter ? 1.48 : 1)
    c.cover = this.shelter(c)
    c.crowding = 0
    c.target = null
    c.mode = 'drifting'
    let score = 0.1
    if (c.membrane) for (const s of c.membrane.sectors) s.cue = 0
    const sources =
      c.plan.glass || c.plan.green
        ? []
        : hunter || !this.microbes
        ? [this.food]
        : [this.food, this.microbes.nearby(c.x, c.y, radius)]
    for (const source of sources)
      for (const f of source) {
        if (f.value <= 0) continue
        const dx = offset(f.x - c.x, this.width),
          dy = offset(f.y - c.y, this.height),
          dist = Math.hypot(dx, dy)
        const yieldFraction = clamp(f.value / (c.reserve * (hunter ? 0.15 : 0.035)), 0.04, 1)
        const interest =
          (1 - dist / radius) *
          this.digestion(c, f) *
          yieldFraction *
          (hunter && !f.detritus ? 0.34 : 0.97 - 0.45 * c.genes.jaw)
        if (c.membrane) stimulateMembrane(c, dx, dy, dist, interest * 1.55)
        if (interest > score) {
          score = interest
          c.target = f
          c.mode = 'grazing'
        }
      }
    for (const b of this.cells) {
      if (b === c || b.health <= 0 || (b.entry && !sharesBoundary(c, b, this))) continue
      const dx = offset(b.x - c.x, this.width),
        dy = offset(b.y - c.y, this.height)
      const distance = Math.max(0.01, Math.hypot(dx, dy))
      const near = Math.max(0, 1 - distance / (radius + b.bound * 0.4))
      if (!near) continue
      c.crowding += (near * near * b.area) / (radius * radius)
      // Algae compete for light. Their drift and gliding direction are
      // independent of the chase and escape responses of swimmers.
      if (c.plan.glass || c.plan.green) continue
      const facing = -(dx * b.cos + dy * b.sin) / distance
      const risk = b.grip ? 0 : this.appetite(b, c) * near ** 1.45 * (0.64 + 0.37 * facing)
      const tracked = c.bearState?.track === b && this.time < c.bearState.trackUntil
      let meal =
        c.cooldown && !tracked
          ? 0
          : this.appetite(c, b) * near * (b === oldTarget ? 1.24 : 1) * (hunter ? 1.3 : 1)
      if (c.plan.lobe) {
        const reach = c.bound + b.bound + c.length * 0.42
        meal *= 1 + 1.7 * Math.max(0, 1 - distance / reach)
        if (meal > risk) stimulateMembrane(c, dx, dy, distance, meal)
      }
      if (c.plan.bear) {
        // Prefer a reachable meal over chasing a fast swimmer's wake.
        const receding = Math.max(0, (dx * b.vx + dy * b.vy) / distance)
        const space = clamp((distance - c.bound - b.bound) / c.length, 0, 1)
        meal *= (tracked ? 2.3 : 1.13) / (1 + space * (receding / (c.length * 0.22)) ** 2)
      }
      if (risk > Math.max(score, 0.34) && risk > meal) {
        score = risk
        c.target = b
        c.mode = 'fleeing'
      } else if (meal > Math.max(score, 0.34)) {
        score = meal
        c.target = b
        c.mode = 'hunting'
      }
    }
    if (c.plan.bear && c.mode === 'drifting' && c.energy < c.reserve * 0.9) {
      c.target = this.forageWaypoint(c)
      c.mode = 'foraging'
    }
    if (c.mode === 'fleeing' && previous !== 'fleeing' && c.plan.slipper) c.reverse = 0.46
  }

  move(c, dt) {
    if (c.ruptured) {
      const water = this.fluid.sample(c.x, c.y, c.flowSample)
      c.x = wrap(c.x + water.x * dt, this.width)
      c.y = wrap(c.y + water.y * dt, this.height)
      c.vx = water.x
      c.vy = water.y
      c.spin = 0
      c.unsealedTime = c.grip?.prey === c && c.grip.feedingContact ? 0 : c.unsealedTime + dt
      shapeCell(c, 0)
      updateHull(c)
      if (c.unsealedTime > 6) {
        c.remains = c.health * c.reserve * TISSUE
        c.health = 0
      }
      return
    }
    c.age += dt
    this.grow(c)
    c.cooldown = Math.max(0, c.cooldown - dt)
    c.flash = Math.max(0, c.flash - dt)
    if (c.gulp && this.time - c.gulp.time >= 0.32) c.gulp = null
    c.reverse = Math.max(0, c.reverse - dt)
    c.senseIn -= dt
    if (!c.grip && c.senseIn <= 0) {
      this.sense(c)
      c.senseIn = (c.plan.bear && c.mode === 'hunting' ? 0.13 : 0.3) + this.random() * 0.15
    }
    const panic = c.mode === 'fleeing' || c.mode === 'struggling'
    c.stamina = clamp(c.stamina + dt * (panic ? -0.12 : 0.071), 0, 1)
    let heading = c.entry?.heading ?? c.angle + 0.65 * Math.sin(c.phase + this.time * 0.37)
    let aimDistance = c.membrane ? 0 : c.length * 2
    if (c.target && c.target.health !== 0 && c.target.value !== 0) {
      const target =
        c.mode === 'feeding' && c.grip
          ? preyInterior(c.target, c.grip.to)
          : c.mode === 'hunting' && c.plan.lobe
          ? c.target.membrane
            ? c.target
            : preyInterior(c.target, { index: trunkSite(c.target), t: 1 })
          : c.mode === 'hunting'
          ? huntPoint(c, c.target, this)
          : c.target
      const dx = offset(target.x - c.x, this.width),
        dy = offset(target.y - c.y, this.height)
      heading = Math.atan2(dy, dx)
      aimDistance = Math.hypot(dx, dy)
      if (
        c.plan.slipper &&
        (c.mode === 'hunting' || c.mode === 'feeding') &&
        Math.hypot(dx, dy) < c.bound + c.target.bound
      )
        heading -= (c.genes.markings < 0.5 ? -1 : 1) * 0.72
      if (panic) heading += Math.PI
    }
    if (c.membrane) {
      const dist = Math.min(2.3, aimDistance / c.length),
        relative = heading - c.angle
      c.membrane.aimX = Math.cos(relative) * dist
      c.membrane.aimY = Math.sin(relative) * dist
    }
    if (c.stalk) heading = c.stalk.restAngle
    const error = turn(c.angle, heading)
    c.steer += (clamp(1.2 * error, -1, 1) - c.steer) * (1 - Math.exp(-dt * 3.4))
    c.flex += (clamp(c.spin * 0.32, -0.9, 0.9) - c.flex) * (1 - Math.exp(-dt * 4))
    const effort = panic
      ? 1.1 + 0.87 * c.stamina
      : c.mode === 'hunting'
      ? c.plan.bear
        ? 1.48
        : 1.2
      : c.mode === 'feeding'
      ? 0.47
      : c.mode === 'foraging'
      ? 1.08
      : 0.77
    const rate =
      effort *
      (c.plan.flag
        ? 37 + 12 * c.genes.flagellum
        : c.plan.bear
        ? 4.35 + 1.25 * c.genes.flagellum
        : 3 + 4.5 * c.plan.worm + 2.4 * c.genes.flagellum)
    // Resolve the nonreciprocal flagellar stroke within the outer clock.
    // Otherwise a fast beat aliases into an ineffective back-and-forth twitch.
    if (c.bearState) {
      const state = c.bearState,
        link = c.grip
      if (link?.hunter === c) {
        const mouth = anchor(c, link.from),
          wound = anchor(link.prey, link.to)
        const dx = offset(link.prey.x + wound.x - c.x - mouth.x, this.width),
          dy = offset(link.prey.y + wound.y - c.y - mouth.y, this.height)
        if (Math.hypot(dx, dy) < c.length * 0.14) {
          const follow = 1 - Math.exp(-dt * 13)
          state.neckX = clamp(
            state.neckX + follow * (dx * c.cos + dy * c.sin),
            -c.length * 0.035,
            c.length * 0.075,
          )
          state.neckY = clamp(
            state.neckY + follow * (dy * c.cos - dx * c.sin),
            -c.length * 0.065,
            c.length * 0.065,
          )
        }
      } else {
        state.neckX *= Math.exp(-dt * 3.4)
        state.neckY *= Math.exp(-dt * 3.4)
      }
    }
    const strokes = c.plan.flag ? Math.max(1, Math.ceil((dt * rate) / 0.39)) : 1
    const substep = dt / strokes
    for (let i = 0; i < strokes; i++) {
      c.gait += substep * rate
      shapeCell(c, substep)
      swim(c, this.fluid, c.reverse > 0 ? -effort : effort, substep)
      placeCell(c, c.x + c.vx * substep, c.y + c.vy * substep, this)
      c.angle += c.spin * substep
      c.cos = Math.cos(c.angle)
      c.sin = Math.sin(c.angle)
    }
    updateHull(c)
    if (c.stalk) this.holdBell(c, dt)
    const light = 0.85 + 0.15 * Math.cos((c.x / this.width) * TAU + this.time * 0.021)
    const gain = (0.013 * c.genes.light ** 2 * (1 - 0.58 * c.genes.shell) * light) / (1 + 6 * c.crowding)
    const activeEffort = c.membrane ? effort * (1 - c.membrane.quiet) : effort
    const cost = c.plan.bear
      ? 0.00029 + 0.0001 * effort ** 2 + 0.00004 * c.genes.size
      : 0.0031 + 0.0014 * activeEffort ** 2 + 0.0016 * c.genes.jaw + 0.0011 * c.genes.size
    c.energy = clamp(c.energy + dt * c.reserve * (gain - cost), 0, c.reserve * 1.27)
    if (c.energy > c.reserve * 0.3 && c.health < 1 && !c.grip) {
      const repair = Math.min(1 - c.health, dt * 0.009)
      const fraction = repair / Math.max(1e-8, 1 - c.health)
      for (let i = 0; i < c.nodeCount; i++) c.tissue[i] += (1 - c.tissue[i]) * fraction
      c.health += repair
      c.energy -= repair * c.reserve * (TISSUE + 0.14)
    }
    c.grazeIn -= dt
    if (c.stalk && c.stalk.contract > closedCrown) return
    if (c.grazeIn <= 0 && !c.grip && !c.plan.glass && !c.plan.green && c.energy < c.reserve * 1.15) {
      const interval = 0.12 + this.random() * 0.055
      c.grazeIn = interval
      // A passing bacterium can enter the oral current even when the
      // organism was looking elsewhere. Rigid photosynthetic cells do not bite.
      const microPrey = macroHunter(c) ? null : this.microbes
      const food =
        c.target?.value > 0 && touchesFood(c, c.target, this)
          ? c.target
          : microPrey
              ?.nearby(c.x, c.y, c.bound + 5)
              .find((f) => f.value > 0.012 && touchesFood(c, f, this)) ||
            this.food.find((f) => f.value > 0.01 && touchesFood(c, f, this))
      if (food) {
        const size = Math.sqrt(food.value)
        const radius = food.aspect ? 0.65 * size : food.resting ? 1.1 + 0.65 * size : 0.5 + 0.64 * size
        const length = 2 * radius * (food.aspect || (food.resting ? 1.16 : 1.18))
        const width = 2 * radius * (food.aspect ? 1 : food.resting ? 0.87 : 0.69)
        const strokes = mouthfulsFor(c, length, width)
        const eaten = strokes === 1 ? food.value : food.value * Math.min(1, interval / strokes)
        food.value -= eaten
        c.energy = Math.min(c.reserve * 1.27, c.energy + eaten * this.digestion(c, food))
        c.flash = 0.33
      }
    }
  }

  consume(hunter, prey, amount, site) {
    if (prey.health <= 0 || !edibleTrunk(prey, site.index, site.t)) return 0
    if (prey.ruptured) {
      // A punctured single cell drains only while a real, aligned mouth
      // seals its trunk wound. Contents left after release stay in the water.
      const link = hunter.grip
      if (link?.prey !== prey || link.to !== site || !link.feedingContact) return 0
      const drained = Math.min(prey.health, amount)
      const fraction = drained / Math.max(0.00001, prey.health)
      for (let i = 0; i < prey.nodeCount; i++) prey.tissue[i] *= 1 - fraction
      const stored = prey.energy * fraction
      prey.health -= drained
      prey.energy -= stored
      hunter.energy = Math.min(
        hunter.reserve * 1.27,
        hunter.energy + 0.82 * (stored + drained * prey.reserve * TISSUE),
      )
      if (prey.health < 0.1) {
        prey.remains = prey.health * prey.reserve * TISSUE
        prey.health = 0
      }
      return drained
    }
    const node = prey.nodes[site.index],
      ring = Boolean(prey.membrane)
    const center = ring ? site.index : node.parent + (site.index - node.parent) * site.t
    const lo = ring ? 1 : Math.max(0, Math.floor(center) - 1)
    const hi = ring ? MEMBRANE_SAMPLES : Math.min(SPINE - 1, Math.ceil(center) + 1)
    const influence = (i) =>
      ring
        ? Math.max(0, 1 - Math.abs(offset(i - center, MEMBRANE_SAMPLES)) / 2.7)
        : Math.max(0, 1 - Math.abs(i - center) / 1.1)
    let available = 0
    for (let i = lo; i <= hi; i++) available += influence(i) * prey.tissue[i] * prey.weights[i]
    if (available <= 1e-7) return 0
    const fraction = Math.min(1, amount / available)
    let wound = 0
    for (let i = lo; i <= hi; i++) {
      const removed = prey.tissue[i] * influence(i) * fraction
      prey.tissue[i] -= removed
      wound += removed * prey.weights[i]
    }
    const stored = Math.min(prey.energy, wound * prey.reserve * 0.45)
    prey.health = Math.max(0, prey.health - wound)
    prey.energy -= stored
    hunter.energy = Math.min(
      hunter.reserve * 1.27,
      hunter.energy + 0.82 * (stored + wound * prey.reserve * TISSUE),
    )
    const localStock = ring
      ? prey.tissue[site.index]
      : prey.tissue[node.parent] * (1 - site.t) + prey.tissue[site.index] * site.t
    // A ruptured single cell loses its membrane. Its unconsumed contents
    // remain in the drop; they are not credited to the predator.
    const ruptured = !prey.plan.worm && !prey.plan.bear && localStock < 0.47 - 0.11 * prey.genes.shell
    if (ruptured) {
      prey.ruptured = true
      prey.unsealedTime = 0
      prey.woundIndex = site.index
      prey.mode = 'ruptured'
    } else if (prey.health < 0.32) {
      prey.remains = prey.health * prey.reserve * TISSUE
      prey.health = 0
    }
    return wound
  }
  bite(a, b, i, j, s, t, nx, ny) {
    if (a.grip || a.cooldown || a.energy >= a.reserve || this.appetite(a, b) < (macroHunter(a) ? 0.25 : 0.38))
      return
    const from = attach(a, i, s, nx, ny),
      to = attach(b, j, t, -nx, -ny)
    if (b.grip) {
      this.consume(a, b, (0.2 * a.genes.jaw) / mouthfulsFor(a, b.length, b.width), to)
      b.grip.strain += 0.38
      a.cooldown = 2
      return
    }
    const link = { hunter: a, prey: b, from, to, strain: 0, miss: 0, intake: 0 }
    this.grips.push(link)
    a.grip = b.grip = link
    a.target = b
    b.target = a
    a.mode = 'feeding'
    b.mode = 'struggling'
  }
  collide() {
    for (let i = 0; i < this.cells.length; i++) {
      const a = this.cells[i]
      for (let j = i + 1; j < this.cells.length; j++) {
        const b = this.cells[j]
        if (a.health <= 0 || b.health <= 0 || !sharesBoundary(a, b, this)) continue
        if (a.stalk || b.stalk) {
          if (!b.stalk) brushBell(a, b, this)
          else if (!a.stalk) brushBell(b, a, this)
          continue
        }
        const dx = offset(b.x - a.x, this.width),
          dy = offset(b.y - a.y, this.height)
        if (dx * dx + dy * dy > (a.bound + b.bound + Math.max(captureReach(a), captureReach(b))) ** 2) continue
        const hits = contact(a, b, dx, dy)
        if (!hits) continue
        const h = hits.separation
        const ha = hits.mealA,
          hb = hits.mealB
        if (ha) this.bite(a, b, ha.i, ha.j, ha.s, ha.t, ha.nx, ha.ny)
        if (hb) this.bite(b, a, hb.j, hb.i, hb.t, hb.s, -hb.nx, -hb.ny)
        if (h) {
          // Resolve a deep squeeze over several steps. A small swimmer wedged
          // between two large bodies would otherwise bounce between them.
          const distance = Math.min(h.depth * 0.83, Math.min(a.length, b.length) * 0.1)
          correct(a, b, h.nx, h.ny, h.ax, h.ay, h.bx, h.by, distance, this)
        }
      }
    }
  }

  grapple(link, dt) {
    const a = link.hunter,
      b = link.prey,
      pa = anchor(a, link.from),
      pb = anchor(b, link.to)
    const dx = offset(b.x + pb.x - a.x - pa.x, this.width),
      dy = offset(b.y + pb.y - a.y - pa.y, this.height),
      d = sharesBoundary(a, b, this) ? Math.hypot(dx, dy) : Infinity
    const core = preyInterior(b, link.to)
    const cx = offset(core.x - a.x - pa.x, this.width),
      cy = offset(core.y - a.y - pa.y, this.height)
    const cd = Math.max(0.01, Math.hypot(cx, cy)),
      contactGap = clamp(Math.min(a.width, b.width) * 0.135, 0.65, 2.8)
    let aligned = mouthSide(a, link.from.index, link.from.t, cx / cd, cy / cd, a.plan.bear)
    let fresh = edibleTrunk(b, link.to.index, link.to.t)
    if (a.plan.bear && !fresh && b.health > 0 && !b.ruptured) {
      const hits = contact(a, b, offset(b.x - a.x, this.width), offset(b.y - a.y, this.height), true)
      const site = hits?.mealA
      if (site) {
        link.from = attach(a, site.i, site.s, site.nx, site.ny)
        link.to = attach(b, site.j, site.t, -site.nx, -site.ny)
        link.feedingContact = false
        return true
      }
    }
    const leverage =
      ((0.5 + a.genes.jaw) * Math.sqrt((a.length * a.width) / (b.length * b.width))) /
      (0.66 + b.genes.shell * 0.66)
    const stretchLimit = a.plan.bear
      ? clamp(a.length * 0.105 + contactGap, 9, 22)
      : clamp(contactGap * (3.5 + Math.min(2, leverage)) + captureReach(a), 3.2, 13)
    let gap = d
    // Resolve a loaded attachment before measuring feeding contact. A body
    // stroke can stretch the grip, but cannot feed across the transient gap.
    const canHold = aligned || (a.plan.bear && link.miss < 0.3 && (cx * a.cos + cy * a.sin) / cd > 0.08)
    if (canHold && fresh && d > 0.001 && d < stretchLimit) {
      correct(a, b, dx / d, dy / d, pa.x, pa.y, pb.x, pb.y, -d * 0.92, this)
      const restoredA = anchor(a, link.from),
        restoredB = anchor(b, link.to)
      gap = Math.hypot(
        offset(b.x + restoredB.x - a.x - restoredA.x, this.width),
        offset(b.y + restoredB.y - a.y - restoredA.y, this.height),
      )
      const interior = preyInterior(b, link.to)
      const rx = offset(interior.x - a.x - restoredA.x, this.width),
        ry = offset(interior.y - a.y - restoredA.y, this.height)
      const rd = Math.max(0.001, Math.hypot(rx, ry))
      aligned = mouthSide(a, link.from.index, link.from.t, rx / rd, ry / rd, a.plan.bear)
    }
    const taking = aligned && fresh && gap <= contactGap && a.health > 0 && b.health > 0
    link.feedingContact = taking
    link.miss = taking ? 0 : link.miss + dt
    if (taking) {
      const strokeAngle = dt * (5.2 + 1.9 * a.genes.jaw)
      link.pumpPhase = (link.pumpPhase || 0) + strokeAngle
      link.strain +=
        (dt * (0.017 + 0.075 * d + 0.1 * b.cover * b.plan.lobe + 0.022 * Math.abs(b.spin - a.spin))) /
        leverage
      const strokes = mouthfulsFor(a, b.length, b.width)
      if (strokes === 1) {
        const meal = b.energy + b.health * b.reserve * TISSUE
        a.energy = Math.min(a.reserve * 1.27, a.energy + 0.82 * meal)
        a.gulp = { site: link.from, time: this.time }
        link.intake = (link.intake || 0) + b.health
        b.tissue.fill(0)
        b.health = 0
        b.energy = 0
        b.remains = 0
      } else {
        const yieldPerStroke = b.ruptured ? 1 : 0.42 / (0.8 + b.genes.shell)
        const fraction = ((strokeAngle / TAU) * yieldPerStroke) / strokes
        link.intake = (link.intake || 0) + this.consume(a, b, fraction, link.to)
      }
    }
    if (
      fresh &&
      a.health > 0 &&
      b.health > 0 &&
      link.strain < 1 &&
      link.miss < (a.plan.bear ? (canHold ? 0.8 : 0.18) : aligned ? 0.17 : 0.1) &&
      d < stretchLimit &&
      a.energy < a.reserve * 1.14
    )
      return true
    for (const c of [a, b]) {
      c.grip = null
      c.target = null
      c.mode = 'drifting'
      c.cooldown = 3
      c.senseIn = 0
    }
    if (a.plan.bear && a.health > 0 && b.health > 0 && a.energy < a.reserve * 0.99) {
      // A broken seal is not amnesia. Keep pursuing the injured animal
      // while it remains locally detectable, then resume the patch search.
      a.target = b
      a.mode = 'hunting'
      a.cooldown = 0.23
      a.bearState.track = b
      a.bearState.trackUntil = this.time + 8.5
    }
    b.reverse = 0.46 * b.plan.slipper
    return false
  }

  divide(c, freeArea) {
    const g = inherit(c.genes, this.random),
      plan = bodyPlan(g),
      nx = -c.sin,
      ny = c.cos
    const available = c.energy - plan.reserve * TISSUE
    if (plan.area > freeArea || available < c.reserve * 0.24) return 0
    const base = c.stalk && bedToWorld(c.stalk.bed, c.stalk.localX, c.stalk.localY)
    const x = base ? base.x + nx * 3 : c.x
    const y = base ? base.y + ny * 3 : c.y
    const child = this.spawn(g, x, y, c.generation + 1, c.lineage, 0, plan, c.stalk?.bed)
    if (!child) return 0
    child.energy = available * 0.47
    c.energy = available * 0.51
    c.splitIn = 0
    if (child.stalk) {
      this.beginGrowth(child, child.length * 0.22, child.width * 0.22, 2.4)
      return child.area
    }

    // Separate along the furrow that the viewer saw. Ciliates divide across
    // the middle, flagellates and diatoms separate along their long sides.
    const longitudinal = c.plan.flag || c.plan.glass
    const length = c.length * (longitudinal ? 1 : Math.SQRT1_2)
    const width = c.width * (longitudinal ? 0.5 : Math.SQRT1_2)
    const radius = Math.sqrt(length * width) / 2
    const axis = c.membrane?.axis || { x: 1, y: 0 }
    const dx = c.membrane ? radius * axis.x : longitudinal ? 0 : length / 2
    const dy = c.membrane ? radius * axis.y : longitudinal ? width / 2 : 0
    const grains = c.membrane?.grains.map((g) => ({ ...g }))
    child.angle = c.angle + 0.26 * (this.random() - 0.5)
    child.gait = c.gait
    for (const half of [c, child]) {
      const sign = half === c ? 1 : -1
      half.x = wrap(x + sign * (c.cos * dx - c.sin * dy), this.width)
      half.y = wrap(y + sign * (c.sin * dx + c.cos * dy), this.height)
      if (grains) splitCytoplasm(half.membrane, grains, sign * dx, sign * dy, radius)
      this.beginGrowth(half, length, width, longitudinal ? 25 : 14)
    }
    return child.area
  }

  step(dt) {
    this.time += dt
    if (this.time >= this.nextSediment) this.receiveRestingStage()
    if (this.time >= this.nextBear) this.addWaterBear('edge')
    for (const c of this.remnants) {
      c.fade = Math.max(0, c.fade - dt * 0.27)
      const flow = this.fluid.sample(c.x, c.y, this.scratch)
      c.x = wrap(c.x + flow.x * dt, this.width)
      c.y = wrap(c.y + flow.y * dt, this.height)
      for (let i = 0; i < c.nodeCount; i++) c.nodes[i].r *= Math.exp(-dt * 0.24)
    }
    this.remnants = this.remnants.filter((c) => c.fade > 0)
    this.fluid.step(dt)
    for (const colony of this.volvox) swimVolvox(colony, this, dt)
    this.prepareFeedingCurrents()
    this.microbes?.step(this, dt)
    this.driftPlantMatter(dt)
    this.foodClock += dt * (0.82 + 0.3 * Math.sin(this.time * 0.049)) * Math.sqrt(this.conditions.sediment)
    while (this.foodClock >= 1) {
      this.foodClock--
      this.growFood()
    }
    for (const particles of [this.food, this.silt])
      for (const f of particles) {
        if (f.resting?.anchor) {
          this.positionRestingStage(f)
          continue
        }
        const v = this.particleFlow(f.x, f.y, this.scratch)
        const wiggle = particles === this.silt ? 0.73 / Math.sqrt(f.r + 0.1) : 0.21 / Math.sqrt(f.value + 0.1)
        f.x = wrap(f.x + v.x * dt + (this.random() - 0.5) * wiggle * Math.sqrt(dt), this.width)
        f.y = wrap(f.y + v.y * dt + (this.random() - 0.5) * wiggle * Math.sqrt(dt), this.height)
      }
    for (const c of this.cells) this.move(c, dt)
    for (const colony of this.volvox) settleVolvoxContact(colony, this, dt)
    separateVolvox(this.volvox, this, dt)
    this.collide()
    this.grips = this.grips.filter((link) => this.grapple(link, dt))
    let area = this.cells.reduce((sum, c) => sum + c.area, 0)
    const budget = this.populationBudget()
    const n = this.cells.length
    for (let i = 0; i < n; i++) {
      const c = this.cells[i]
      if (c.health <= 0) {
        if (c.plan.bear) this.scheduleBearVisit()
        // Only the remaining reserve becomes food. Consumed tissue is already accounted for.
        if (c.remains > 0) {
          c.fade = 0.86
          this.remnants.push(c)
        }
        let left = (c.energy + (c.remains || 0)) * 0.82
        while (left > 0.05 && this.food.length < FOOD_LIMIT) {
          const amount = Math.min(2.5, left)
          left -= amount
          this.addFood(
            c.x + (this.random() - 0.5) * c.width,
            c.y + (this.random() - 0.5) * c.width,
            amount,
            c.genes.diet,
            true,
          )
        }
      } else if (
        !c.ruptured &&
        !c.plan.bear &&
        !c.plan.worm &&
        !c.growth &&
        !c.relaxing &&
        c.energy > c.reserve * 1.07 &&
        c.age > 20 &&
        !c.grip &&
        c.crowding < 0.38 &&
        area + c.area < budget &&
        this.cells.length < 60
      ) {
        c.splitIn += dt
        if (c.splitIn >= divisionTime) {
          const added = this.divide(c, budget - area)
          area += added
          // If the inherited size no longer fits, ease the furrow back out.
          if (!added) c.relaxing = true
        }
      } else if (c.splitIn) {
        c.splitIn = Math.max(0, c.splitIn - dt)
        if (!c.splitIn) c.relaxing = false
      }
    }
    this.cells = this.cells.filter((c) => c.health > 0)
    this.hatchRestingStages(area, budget)
    this.food = this.food.filter((f) => f.value > 0.01)
  }

  resize(w, h) {
    const sx = w / this.width,
      sy = h / this.height
    for (const colony of this.volvox) {
      colony.x *= sx
      colony.y *= sy
    }
    for (const list of [
      this.cells,
      this.remnants,
      this.food,
      this.beds,
      this.silt,
      this.microbes?.agents || [],
    ])
      for (const item of list) {
        item.x *= sx
        item.y *= sy
      }
    for (const c of this.cells)
      if (c.stalk) {
        c.stalk.x *= sx
        c.stalk.y *= sy
        if (c.stalk.bed) {
          const site = bedToWorld(c.stalk.bed, c.stalk.localX, c.stalk.localY)
          c.x = wrap(c.x + site.x - c.stalk.x, w)
          c.y = wrap(c.y + site.y - c.stalk.y, h)
          c.stalk.x = wrap(site.x, w)
          c.stalk.y = wrap(site.y, h)
        }
      }
    for (const c of this.cells)
      if (c.feet)
        for (const foot of c.feet)
          if (foot.anchorX !== null) {
            foot.anchorX *= sx
            foot.anchorY *= sy
          }
    this.width = w
    this.height = h
    for (const f of this.food) if (f.resting?.anchor) this.positionRestingStage(f)
    this.fluid = new Fluid(w, h)
    this.prepareFeedingCurrents()
    this.microbes?.bind(this)
  }
}
