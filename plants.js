'use strict'

// Draw sizes on a log scale so broken pieces and exceptionally long specimens
// coexist with ordinary ones. A patch shares some of its size and density bias.
function plantScale(random, octaves) {
  return 2 ** ((random() - random()) * octaves)
}

function includePlantBounds(g, x, y, r = 0) {
  g.left = Math.min(g.left, x - r)
  g.right = Math.max(g.right, x + r)
  g.top = Math.min(g.top, y - r)
  g.bottom = Math.max(g.bottom, y + r)
}

// A short piece of occupied tissue. These carry the projected area, drawing
// bounds and sites available to attached organisms on the same specimen.
function plantSpan(g, x, y, ex, ey, radius, area) {
  const dx = ex - x,
    dy = ey - y,
    length = Math.hypot(dx, dy)
  g.area += area ?? (length ? 2 * radius * length : Math.PI * radius * radius)
  const span = { x, y, dx, dy, length, radius, endArea: g.area }
  g.spans.push(span)
  includePlantBounds(g, x, y, radius + 2)
  includePlantBounds(g, ex, ey, radius + 2)
  return span
}

function strandBend(s, t) {
  const u = t - 0.5
  return (
    s.bow *
      (Math.sin(u * s.period + s.phase) -
        Math.sin(s.phase) +
        0.18 * (Math.sin(u * s.period * 1.9 + s.phase2) - Math.sin(s.phase2))) +
    s.arc * u * u
  )
}

function strandSteps(s) {
  return Math.max(6, Math.ceil(s.length / 21), Math.ceil(s.period * 4))
}

function growThreads(g, extent, loose, r) {
  const radius = (loose ? 2.1 : 3.7) * plantScale(r, 1.35)
  const count = loose ? 1 : 1 + poisson(0.1 + 2.1 * r() ** 2.5, r)
  const fan = 0.04 + 0.5 * r() ** 2
  g.strands = []
  g.debris = []
  for (let i = 0; i < count; i++) {
    const length = i ? extent * (0.17 + 0.78 * r()) : extent
    const width = i ? radius * (0.42 + 0.6 * r()) : radius
    const s = {
      x: i ? (r() - r()) * extent * 0.25 : 0,
      y: i ? (r() - r()) * radius * (4 + 3 * i) : 0,
      angle: i ? (r() - r()) * fan : 0,
      length,
      width,
      phase: r() * TAU,
      phase2: r() * TAU,
      period: 1.2 + r() * 5.1,
      bow: length * (0.009 + 0.08 * r() ** 1.4),
      arc: length * (r() - r()) * 0.25,
      cells: Math.max(1, Math.round(length / (width * (2.7 + 3.6 * r())))),
      turns: 0.68 + r() * 0.94,
    }
    g.strands.push(s)
    const co = Math.cos(s.angle),
      si = Math.sin(s.angle)
    const steps = strandSteps(s)
    let x, y
    for (let j = 0; j <= steps; j++) {
      const t = j / steps,
        along = (t - 0.5) * length,
        across = strandBend(s, t)
      const ex = s.x + co * along - si * across,
        ey = s.y + si * along + co * across
      if (j) plantSpan(g, x, y, ex, ey, width)
      x = ex
      y = ey
    }
  }
  const deposits = loose ? 0 : poisson(0.25 + extent / 620, r)
  for (let i = 0; i < deposits; i++) {
    const s = g.strands[Math.floor(r() * count)],
      t = r()
    const along = (t - 0.5) * s.length,
      across = strandBend(s, t)
    const x = s.x + Math.cos(s.angle) * along - Math.sin(s.angle) * across
    const y = s.y + Math.sin(s.angle) * along + Math.cos(s.angle) * across
    const size = 4 + 9 * r()
    g.debris.push({ x, y, size })
    includePlantBounds(g, x, y, size * 1.55 + 2)
  }
}

function growBranches(g, extent, r) {
  const radius = (2.55 + 0.0028 * extent) * plantScale(r, 1.1)
  const pitch = radius * (2.7 + 2.5 * r()),
    fertility = 0.075 + 0.62 * r() ** 0.82
  const lateralAngle = 0.28 + 0.95 * r(),
    curl = 0.04 + 0.2 * r() ** 1.4
  const shoots = [{ x: -extent * 0.46, y: 0, angle: (r() - 0.5) * 0.24, radius, length: extent, order: 0 }]
  let available = extent * fertility * (2.8 + 5 * r())
  g.shoots = 0
  for (let k = 0; k < shoots.length; k++) {
    const shoot = shoots[k],
      order = shoot.order
    let { x, y, angle } = shoot
    let width = shoot.radius,
      bend = (r() - r()) * curl,
      side = r() < 0.5 ? -1 : 1
    const cellLength = pitch * (0.53 + (0.47 * width) / radius)
    const count = Math.max(1, Math.round(shoot.length / cellLength))
    let remaining = shoot.length
    for (let i = 0; i < count; i++) {
      const length = i === count - 1 ? remaining : (remaining / (count - i)) * (0.77 + 0.46 * r())
      remaining -= length
      bend = 0.62 * bend + (r() - r()) * curl
      angle += bend
      const ex = x + length * Math.cos(angle),
        ey = y + length * Math.sin(angle)
      const next = Math.max(radius * 0.18, width * (0.974 + 0.044 * r()))
      const cell = plantSpan(g, x, y, ex, ey, Math.max(width, next))
      cell.width = width
      cell.tipWidth = next
      cell.angle = angle
      x = ex
      y = ey
      width = next
      if (i === count - 1 || order >= 4 || available < cellLength || r() >= fertility * 0.82 ** order)
        continue
      // Lateral shoots start at real cross walls. Older portions can support
      // longer side filaments, and each daughter can put out branches of its own.
      const daughter = Math.min(available, shoot.length * (0.1 + 0.56 * r()) * (1 - (0.38 * i) / count))
      if (daughter < cellLength * 0.75) continue
      available -= daughter
      shoots.push({
        x,
        y,
        angle: angle + side * lateralAngle * (0.62 + 0.83 * r()),
        radius: width * (0.57 + 0.31 * r()),
        length: daughter,
        order: order + 1,
      })
      if (r() < 0.72) side *= -1
    }
    g.shoots++
  }
}

function growLeaf(g, extent, r) {
  const cols = Math.max(1, Math.round(extent / (6 + 8 * r()))),
    w = extent / cols
  const h = w * (0.45 + 0.5 * r())
  const rows = Math.max(1, Math.round((extent * (0.09 + 0.68 * r() ** 1.45)) / h))
  const slant = (r() - 0.5) * 0.54,
    phase = r() * TAU
  const grid = Array.from({ length: rows + 1 }, (_, j) =>
    Array.from({ length: cols + 1 }, (_, i) => ({
      x: (i - cols / 2 + (r() - 0.5) * 0.36 + slant * (j - rows / 2)) * w,
      y: (j - rows / 2 + (r() - 0.5) * 0.25 + 0.23 * Math.sin(i * 0.59 + phase)) * h,
    })),
  )
  const leftTear = r(),
    rightTear = r(),
    notch = r(),
    notchDepth = r() * 0.8
  const notchSide = r() < 0.5,
    middle = Math.floor((rows - 1) * 0.5)
  g.cells = []
  for (let i = 0; i < cols; i++) {
    const t = (i + 0.5) / cols
    const ends = Math.max(0, 1 - t * 3.3) * leftTear + Math.max(0, (t - 0.6) * 2.5) * rightTear
    const nick = Math.max(0, 1 - Math.abs(t - notch) * 4.8) * notchDepth
    const top = Math.min(middle, Math.floor(rows * (0.43 * ends + (notchSide ? nick : 0) + 0.12 * r())))
    const bottom = Math.max(
      middle,
      rows - 1 - Math.floor(rows * (0.36 * ends + (notchSide ? 0 : nick) + 0.12 * r())),
    )
    for (let j = top; j <= bottom; j++) {
      const pts = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]
      g.cells.push(pts)
      for (const p of pts) includePlantBounds(g, p.x, p.y, 1.6)
      plantSpan(
        g,
        (pts[0].x + pts[3].x) / 2,
        (pts[0].y + pts[3].y) / 2,
        (pts[1].x + pts[2].x) / 2,
        (pts[1].y + pts[2].y) / 2,
        h * 0.46,
      )
    }
  }
}

function growColonies(g, extent, r) {
  const count = 1 + poisson((extent / 33) * (0.32 + 2.2 * r() ** 2), r)
  const spread = 0.12 + 0.56 * r(),
    cellSize = 1.3 + 1.7 * r()
  const familyRadius = (4.8 + 0.052 * extent) * plantScale(r, 0.84)
  g.colonies = []
  for (let i = 0; i < count; i++) {
    const x = count === 1 ? 0 : (r() - r()) * extent * 0.64
    const y = count === 1 ? 0 : (r() - r()) * extent * spread
    const radius = Math.max(2.8, familyRadius * plantScale(r, 1.13))
    const aspect = 0.56 + 0.43 * r(),
      angle = r() * TAU
    const cells = Math.max(3, Math.round(aspect * (radius / cellSize) ** 2 * (0.64 + 0.3 * r())))
    g.colonies.push({ x, y, radius, aspect, angle, cells })
    const dx = Math.cos(angle) * radius * (1 - aspect),
      dy = Math.sin(angle) * radius * (1 - aspect)
    plantSpan(g, x - dx, y - dy, x + dx, y + dy, radius * aspect, Math.PI * radius * radius * aspect)
    includePlantBounds(g, x, y, radius * 1.09 + 1)
  }
}

function growDiatoms(g, extent, r, sediment) {
  const count = poisson((sediment ? 1.6 : extent / 14) * (0.3 + 1.9 * r()), r) + Number(!sediment)
  const axis = r() * Math.PI,
    scatter = 0.12 + 0.65 * r(),
    fan = 0.12 + 1.9 * r()
  const familyLength = (4 + extent * 0.052) * plantScale(r, 1.0)
  g.shells = []
  for (let i = 0; i < count; i++) {
    const x = count === 1 ? 0 : (r() - r()) * extent * 0.6
    const y = count === 1 ? 0 : (r() - r()) * extent * scatter
    const angle = axis + (r() - 0.5) * fan,
      half = Math.max(2.4, familyLength * plantScale(r, 1.22))
    const width = half * (0.095 + 0.19 * r())
    g.shells.push({ x, y, half, width, angle })
    const dx = Math.cos(angle) * half,
      dy = Math.sin(angle) * half
    plantSpan(g, x - dx, y - dy, x + dx, y + dy, width * 0.8)
  }
}

function makePlant(kind, x, y, extent, angle, loose, r) {
  const bed = {
    kind,
    x,
    y,
    extent,
    angle,
    loose,
    phase: r() * TAU,
    chemistry: r(),
    seed: Math.floor(r() * 2 ** 32),
  }
  const rng = randomStream(bed.seed)
  const g = { spans: [], area: 0, left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
  if (kind === 'thread' || kind === 'fragment') growThreads(g, extent, kind === 'fragment', rng)
  else if (kind === 'branch') growBranches(g, extent, rng)
  else if (kind === 'sheet') growLeaf(g, extent, rng)
  else if (kind === 'colonies') growColonies(g, extent, rng)
  else {
    if (kind === 'floc') {
      g.flocSize = 5 + extent * 0.37
      plantSpan(g, 0, 0, 0, 0, g.flocSize * 0.52)
      includePlantBounds(g, 0, 0, g.flocSize * 1.55 + 2)
    }
    growDiatoms(g, extent, rng, kind === 'floc')
  }
  bed.shape = g
  // The glass stays focused at z = 0. Sample height independently of the
  // growth stream so changing optics cannot change the community underneath.
  const depth = randomStream(bed.seed ^ 0x25d2a3d1)
  const u = 2 * depth() - 1
  bed.z = 25 * u * Math.abs(u) ** 1.8
  const azimuth = TAU * depth(),
    spanX = g.right - g.left,
    spanY = g.bottom - g.top
  const span = Math.abs(Math.cos(azimuth)) * spanX + Math.abs(Math.sin(azimuth)) * spanY
  const slope = (1.2 + 15 * depth() ** 2) / Math.max(95, span)
  bed.dzdx = slope * Math.cos(azimuth)
  bed.dzdy = slope * Math.sin(azimuth)
  return bed
}

function plantHeight(bed, x, y) {
  return bed.z + x * bed.dzdx + y * bed.dzdy
}

// At |z| = 4, even the highest-density phone view has less than 0.2 px
// of optical spread, below the blur threshold of both renderers.
const bellFocusDepth = 4

// Clip each tilted span to the focal band. A sharp end of a long strand
// can support a bell even when the centre of the plant is out of focus.
function focusedPlant(bed) {
  if (!bed || bed.kind === 'floc' || bed.kind === 'diatoms') return null
  const g = bed.shape
  const middle = plantHeight(bed, (g.left + g.right) / 2, (g.top + g.bottom) / 2)
  const spread = (Math.abs(bed.dzdx) * (g.right - g.left) + Math.abs(bed.dzdy) * (g.bottom - g.top)) / 2
  if (Math.abs(middle) + spread <= bellFocusDepth) return g
  if (Math.abs(middle) - spread > bellFocusDepth) return null
  const spans = []
  let area = 0, previous = 0
  for (const s of g.spans) {
    const occupied = s.endArea - previous
    previous = s.endArea
    const z = plantHeight(bed, s.x, s.y)
    const dz = s.dx * bed.dzdx + s.dy * bed.dzdy
    let start = 0, end = 1
    if (Math.abs(dz) < 1e-9) {
      if (Math.abs(z) > bellFocusDepth) continue
    } else {
      const center = -z / dz, half = bellFocusDepth / Math.abs(dz)
      start = Math.max(0, center - half)
      end = Math.min(1, center + half)
      if (end <= start) continue
    }
    area += (end - start) * occupied
    spans.push({
      x: s.x + start * s.dx, y: s.y + start * s.dy,
      dx: (end - start) * s.dx, dy: (end - start) * s.dy,
      radius: s.radius, endArea: area,
    })
  }
  return area ? { spans, area } : null
}

// Keep the foot in plant coordinates so it follows drift, rotation and wrapping.
// A daughter or a point close to the focus boundary may need to move back
// onto the nearest sharp part of the same plant.
function bellAnchor(bed, x, y) {
  const support = focusedPlant(bed)
  if (!support) return null
  const co = Math.cos(bed.angle), si = Math.sin(bed.angle)
  const px = (x - bed.x) * co + (y - bed.y) * si
  const py = (y - bed.y) * co - (x - bed.x) * si
  let best = null, distance = Infinity
  for (const s of support.spans) {
    const t = clamp(((px - s.x) * s.dx + (py - s.y) * s.dy) / (s.dx ** 2 + s.dy ** 2 || 1), 0, 1)
    const localX = s.x + t * s.dx, localY = s.y + t * s.dy
    const gap = Math.hypot(px - localX, py - localY)
    if (gap <= s.radius * 0.4 && Math.abs(plantHeight(bed, px, py)) <= bellFocusDepth)
      return { bed, localX: px, localY: py }
    if (gap <= distance) {
      best = { bed, localX, localY }
      distance = gap
    }
  }
  return best
}

function sampleBeds(width, height, r, conditions) {
  const beds = [],
    short = Math.min(width, height),
    field = width * height
  const taxa = ['thread', 'branch', 'sheet', 'colonies', 'diatoms'].map((kind) => ({
    kind,
    weight: 0.08 + r() ** 2,
  }))
  const size = { thread: 362, branch: 166, sheet: 78, colonies: 77, diatoms: 69 }
  const fertility = 0.58 + plantScale(r, 2.0)
  const vegetation = conditions?.vegetation ?? 1,
    sediment = conditions?.sediment ?? 1
  const patchScale = Math.sqrt(vegetation)
  const budget =
    field * Math.min(0.54, Math.min(0.32, 0.06 + fertility * (0.054 + 0.057 * r())) * vegetation ** 0.85)
  const patches =
    1 + poisson((1.9 + 2.2 * fertility) * patchScale * Math.sqrt(Math.min(1.6, field / REFERENCE_AREA)), r)
  let occupied = 0
  for (let i = 0; i < patches; i++) {
    const x = r() * width,
      y = r() * height,
      angle = r() * TAU
    const resident = weightedSample(taxa, r).kind,
      scale = plantScale(r, 1.2)
    const scatter = short * (0.065 + 0.31 * r()),
      alignment = 0.2 + 2.3 * r() ** 2
    const count = poisson((2.0 + fertility * (1.05 + 1.7 * r())) * (0.78 + 0.8 * r()) * patchScale, r)
    for (let j = 0; j < count; j++) {
      const kind = r() < 0.76 ? resident : weightedSample(taxa, r).kind
      const maxLength = kind === 'thread' ? 2.5 * short : kind === 'branch' ? 1.55 * short : 0.82 * short
      const extent = Math.max(3, Math.min(size[kind] * scale * plantScale(r, 2.75), maxLength))
      const bed = makePlant(
        kind,
        wrap(x + (r() - r()) * scatter, width),
        wrap(y + (r() - r()) * scatter, height),
        extent,
        angle + (r() - 0.5) * alignment,
        false,
        r,
      )
      if (occupied + bed.shape.area > budget) continue
      occupied += bed.shape.area
      beds.push(bed)
    }
  }
  const deposits = poisson((1.1 + Math.sqrt(fertility) * 1.25) * sediment, r)
  for (let i = 0; i < deposits; i++)
    beds.push(makePlant('floc', r() * width, r() * height, 51 * plantScale(r, 1.8), r() * TAU, false, r))
  const detached = poisson(
    (0.35 + Math.sqrt(fertility) * (0.35 + 0.9 * r())) * Math.sqrt(sediment * vegetation),
    r,
  )
  for (let i = 0; i < detached; i++) {
    const draw = r(),
      kind = draw < 0.51 ? 'fragment' : draw < 0.84 ? 'floc' : draw < 0.92 ? 'sheet' : 'branch'
    const extent = Math.min(short * 0.4, 34 * plantScale(r, 2.45))
    beds.push(makePlant(kind, r() * width, r() * height, extent, r() * TAU, true, r))
  }
  return beds
}

function bedPoint(bed, r, focused = false) {
  const g = focused ? focusedPlant(bed) : bed.shape
  if (!g) return null
  const target = r() * g.area
  let lo = 0,
    hi = g.spans.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (target < g.spans[mid].endArea) hi = mid
    else lo = mid + 1
  }
  const s = g.spans[lo],
    t = r(),
    angle = r() * TAU,
    jitter = s.radius * 0.4 * Math.sqrt(r())
  const x = s.x + t * s.dx + Math.cos(angle) * jitter
  const y = s.y + t * s.dy + Math.sin(angle) * jitter
  return bedToWorld(bed, x, y)
}

function bedToWorld(bed, x, y) {
  const co = Math.cos(bed.angle),
    si = Math.sin(bed.angle)
  return { x: bed.x + x * co - y * si, y: bed.y + x * si + y * co, z: plantHeight(bed, x, y) }
}

// Visit every periodic image whose rotated drawing bounds intersect the requested box.
// A long strand can cross both sides of the slide at once.
function bedImages(b, w, h, left, top, right, bottom, visit) {
  const g = b.shape,
    co = Math.cos(b.angle),
    si = Math.sin(b.angle)
  const cx = (g.left + g.right) / 2,
    cy = (g.top + g.bottom) / 2
  const mx = b.x + co * cx - si * cy,
    my = b.y + si * cx + co * cy
  const hw = (g.right - g.left) / 2,
    hh = (g.bottom - g.top) / 2
  const rx = Math.abs(co) * hw + Math.abs(si) * hh,
    ry = Math.abs(si) * hw + Math.abs(co) * hh
  const x0 = Math.ceil((left - mx - rx) / w),
    x1 = Math.floor((right - mx + rx) / w)
  const y0 = Math.ceil((top - my - ry) / h),
    y1 = Math.floor((bottom - my + ry) / h)
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) visit(b.x + i * w, b.y + j * h, co, si)
}

function plantDistance(g, x, y, limit, nearest) {
  let gap = limit
  for (const s of g.spans) {
    const dx = x - s.x,
      dy = y - s.y
    const t = s.length ? clamp((dx * s.dx + dy * s.dy) / (s.length * s.length), 0, 1) : 0
    const qx = s.x + s.dx * t,
      qy = s.y + s.dy * t
    const sq = (x - qx) ** 2 + (y - qy) ** 2
    if (gap + s.radius <= 0 || sq >= (gap + s.radius) ** 2) continue
    gap = Math.sqrt(sq) - s.radius
    if (nearest) {
      nearest.x = qx
      nearest.y = qy
    }
  }
  return gap
}
