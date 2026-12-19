'use strict'

// A depth-averaged viscous flow field on the periodic slide. Swimmers deposit
// their distributed drag forces here. Projection removes compression.
class Fluid {
  constructor(w, h) {
    this.nx = Math.max(12, Math.round(w / 18))
    this.ny = Math.max(12, Math.round(h / 18))
    this.dx = w / this.nx
    this.dy = h / this.ny
    this.size = this.nx * this.ny
    for (const k of ['u', 'v', 'du', 'dv', 'p', 'q', 'div']) this[k] = new Float32Array(this.size)
    this.left = new Int32Array(this.size)
    this.right = new Int32Array(this.size)
    this.up = new Int32Array(this.size)
    this.down = new Int32Array(this.size)
    for (let j = 0; j < this.ny; j++)
      for (let i = 0; i < this.nx; i++) {
        const k = j * this.nx + i
        this.left[k] = this.index(i - 1, j)
        this.right[k] = this.index(i + 1, j)
        this.up[k] = this.index(i, j - 1)
        this.down[k] = this.index(i, j + 1)
      }
    this.clock = 0
  }

  index(i, j) {
    return wrap(j, this.ny) * this.nx + wrap(i, this.nx)
  }

  sample(x, y, out) {
    const gx = x / this.dx,
      gy = y / this.dy
    const i = Math.floor(gx),
      j = Math.floor(gy)
    const sx = gx - i,
      sy = gy - j
    const a = this.index(i, j),
      b = this.right[a]
    const c = this.down[a],
      d = this.right[c]
    out.x = (1 - sy) * ((1 - sx) * this.u[a] + sx * this.u[b]) + sy * ((1 - sx) * this.u[c] + sx * this.u[d])
    out.y = (1 - sy) * ((1 - sx) * this.v[a] + sx * this.v[b]) + sy * ((1 - sx) * this.v[c] + sx * this.v[d])
    return out
  }

  push(x, y, fx, fy) {
    const gx = x / this.dx,
      gy = y / this.dy
    const i = Math.floor(gx),
      j = Math.floor(gy),
      sx = gx - i,
      sy = gy - j
    const a = this.index(i, j),
      b = this.right[a],
      c = this.down[a],
      d = this.right[c]
    const wa = (1 - sx) * (1 - sy),
      wb = sx * (1 - sy),
      wc = (1 - sx) * sy,
      wd = sx * sy
    this.u[a] += wa * fx
    this.u[b] += wb * fx
    this.u[c] += wc * fx
    this.u[d] += wd * fx
    this.v[a] += wa * fy
    this.v[b] += wb * fy
    this.v[c] += wc * fy
    this.v[d] += wd * fy
  }

  step(dt) {
    this.clock += dt
    if (this.clock < 1 / 15 - 1e-7) return
    const elapsed = this.clock
    this.clock = 0
    const nx = this.nx,
      ny = this.ny,
      hx = this.dx,
      hy = this.dy
    const ax = Math.min(0.17, (620 * elapsed) / (hx * hx)),
      ay = Math.min(0.17, (620 * elapsed) / (hy * hy))
    const drag = Math.exp(-elapsed * 0.57)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i,
          l = this.left[k],
          r = this.right[k]
        const t = this.up[k],
          b = this.down[k]
        this.du[k] =
          drag *
          (this.u[k] * (1 - 2 * ax - 2 * ay) + ax * (this.u[l] + this.u[r]) + ay * (this.u[t] + this.u[b]))
        this.dv[k] =
          drag *
          (this.v[k] * (1 - 2 * ax - 2 * ay) + ax * (this.v[l] + this.v[r]) + ay * (this.v[t] + this.v[b]))
      }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        this.div[k] = (this.du[k] - this.du[this.left[k]]) / hx + (this.dv[k] - this.dv[this.up[k]]) / hy
      }
    this.p.fill(0)
    const ix = 1 / (hx * hx),
      iy = 1 / (hy * hy)
    for (let pass = 0; pass < 16; pass++) {
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i
          this.q[k] =
            (ix * (this.p[this.left[k]] + this.p[this.right[k]]) +
              iy * (this.p[this.up[k]] + this.p[this.down[k]]) -
              this.div[k]) /
            (2 * (ix + iy))
        }
      const tmp = this.p
      this.p = this.q
      this.q = tmp
    }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        this.u[k] = this.du[k] - (this.p[this.right[k]] - this.p[k]) / hx
        this.v[k] = this.dv[k] - (this.p[this.down[k]] - this.p[k]) / hy
      }
  }
}

// Body architecture is inherited intact. Within each architecture, size,
// proportions, feeding traits and stroke vary independently between lineages.
const forms = ['worm', 'flagellate', 'ciliate', 'amoeba', 'diatom', 'bell', 'desmid']

function bodyPlan(g) {
  const worm = g.form === 'worm',
    flag = g.form === 'flagellate',
    slipper = g.form === 'ciliate'
  const lobe = g.form === 'amoeba',
    glass = g.form === 'diatom',
    bell = g.form === 'bell',
    green = g.form === 'desmid'
  // One flagellated swimming plan spans rounder golden cells and spindle-shaped green ones.
  const tint = flag ? clamp((0.66 - g.light) / 0.18, 0, 1) : 0
  const golden = tint * tint * (3 - 2 * tint)
  const spindle = 0.3 + 0.2 * g.breadth
  const flagBreadth = spindle + golden * (0.63 + 0.15 * g.breadth - spindle)
  const dimensions = {
    worm: [63 + 63 * g.size, 0.065 + 0.105 * g.breadth],
    flagellate: [(12 + 19 * g.size) * Math.sqrt(spindle / flagBreadth), flagBreadth],
    ciliate: [30 + 52 * g.size, 0.31 + 0.23 * g.breadth],
    amoeba: [24 + 37 * g.size, 0.59 + 0.3 * g.breadth],
    diatom: [21 + 52 * g.size, 0.103 + 0.14 * g.breadth],
    bell: [18 + 22 * g.size, 0.54 + 0.22 * g.breadth],
    desmid: [13 + 21 * g.size, 0.65 + 0.22 * g.breadth],
  }
  const bear = g.form === 'tardigrade'
  const [length, breadth] = bear ? [141 + 52 * g.size, 0.29 + 0.092 * g.breadth] : dimensions[g.form]
  const area = length * length * breadth * 0.76
  return {
    worm,
    bear,
    flag,
    golden,
    slipper,
    lobe,
    glass,
    bell,
    green,
    fringe: slipper || bell,
    length,
    breadth,
    area,
    reserve: 6.5 + 0.043 * area,
  }
}

const SPINE = 11
const FLAGELLUM_NODES = 21
const BEAR_NODES = SPINE + 8 * 3
const MEMBRANE_SAMPLES = 48
const CYTOPLASM_GRAINS = 32
const inclusionType = { crystal: 0, algae: 1, detritus: 2, vacuole: 3, nucleus: 4 }
const MAX_NODES = Math.max(BEAR_NODES, MEMBRANE_SAMPLES + 1, SPINE + FLAGELLUM_NODES - 1)
function joint() {
  return { x: 0, y: 0, z: 0, r: 0, parent: -1, vx: 0, vy: 0, vz: 0 }
}
function place(node, x, y, r, parent, dt, z = 0) {
  node.vz = dt ? (z - node.z) / dt : 0
  node.z = z
  node.vx = dt ? (x - node.x) / dt : 0
  node.vy = dt ? (y - node.y) / dt : 0
  node.x = x
  node.y = y
  node.r = r
  node.parent = parent
}

// Interlimb coordination reference: https://doi.org/10.1073/pnas.2107289118
// Four matching pairs of soft lobopods. Toes
// sweep rearward during stance and lift on their shorter return stroke.
function placeBearFeet(c, dt) {
  const roots = [2, 4, 6, 8],
    L = c.length
  for (let i = 0; i < 8; i++) {
    const leg = c.feet[i],
      pair = Math.floor(i / 2),
      side = i % 2 ? 1 : -1
    const u = wrap(c.gait / TAU + pair * 0.34 + (side > 0 ? 0.5 : 0), 1)
    const duty = 0.64
    leg.planted = u < duty
    const swing = clamp((u - duty) / (1 - duty), 0, 1),
      lift = Math.sin(Math.PI * swing) ** 2
    const sweep = leg.planted ? 1 - (2 * u) / duty : -Math.cos(Math.PI * swing)
    const parent = roots[pair],
      base = c.nodes[parent],
      first = SPINE + 3 * i
    const rootX = base.x,
      rootY = base.y + side * base.r * 0.78
    const braced = c.grip?.hunter === c ? 0.26 : 1
    const yawStep = 0.22 * c.steer * braced
    const stride = L * 0.068 * (1 - 0.32 * Math.abs(c.steer)) * braced
    const footX = rootX - L * 0.027 + clamp(stride - yawStep * rootY, -L * 0.072, L * 0.092) * sweep
    const reach = L * (0.104 - lift * 0.033)
    let footY = rootY + side * reach + clamp(yawStep * rootX, -L * 0.057, L * 0.057) * sweep
    // Every toe contacts the slide outside the cuticle, even in a tight turn.
    for (let j = 1; j < SPINE; j++) {
      const a = c.nodes[j - 1], b = c.nodes[j], radius = Math.max(a.r, b.r)
      const gap = Math.max(0, Math.min(a.x, b.x) - footX, footX - Math.max(a.x, b.x))
      if (gap < radius) {
        const flank = Math.max(side * a.y, side * b.y) + Math.sqrt(radius * radius - gap * gap)
        footY = side * Math.max(side * footY, flank + L * 0.021)
      }
    }
    // Let the knee share the toe's lateral steering displacement. When an
    // extreme sweep would fold a hook inward, the upper joint takes the
    // remaining reach. The foot itself stays at its solved contact point.
    let kneeX = rootX + (footX - rootX) * 0.47 + L * 0.018 * lift
    let kneeY = rootY + (footY - rootY) * (L * (0.067 - 0.025 * lift) / reach)
    const front = c.nodes[parent - 1], back = c.nodes[parent + 1]
    const axis = Math.hypot(front.x - back.x, front.y - back.y) || 1
    const fx = (front.x - back.x) / axis, fy = (front.y - back.y) / axis
    const dx = footX - kneeX, dy = footY - kneeY
    const along = dx * fx + dy * fy, normal = side * (dy * fx - dx * fy)
    const outward = Math.max(0.001 * L, normal)
    const excess = Math.max(0, Math.abs(along) - 0.70 * outward)
    const shift = Math.sign(along) * excess * excess / (0.08 * outward + excess)
    kneeX += fx * shift + side * fy * (outward - normal)
    kneeY += fy * shift - side * fx * (outward - normal)
    place(c.nodes[first], rootX, rootY, L * 0.044, parent, dt)
    place(
      c.nodes[first + 1],
      kneeX,
      kneeY,
      L * 0.035,
      first,
      dt,
    )
    place(c.nodes[first + 2], footX, footY, L * 0.017, first + 1, dt)
    leg.tip = first + 2
    if (!leg.planted) {
      leg.anchorX = null
      leg.anchorY = null
    }
  }
  c.nodeCount = BEAR_NODES
}

// These samples discretize a continuous perimeter. Extensions have a free
// angular centre and width; no perimeter sample is an arm or a mouth.
// A reduced pressure-flow model of A. proteus. Local cortical compliance
// varies around the perimeter; contraction and outward flow can coexist.
// Reference: Taniguchi et al., Biology Open (2023), doi:10.1242/bio.059671.
function amoebaMembrane(pattern) {
  const random = randomStream(pattern)
  const phases = Array.from({ length: 5 }, () => random() * TAU)
  const sectors = Array.from({ length: MEMBRANE_SAMPLES }, (_, i) => {
    const angle = (i * TAU) / MEMBRANE_SAMPLES
    const rest =
      1 +
      0.08 * Math.sin(2 * angle + phases[0]) +
      0.055 * Math.cos(3 * angle + phases[1]) +
      0.034 * Math.sin(5 * angle + phases[2])
    const rounded = 1 + 0.32 * (rest - 1)
    const stiffness = 0.91 + 0.24 * Math.sin(2 * angle + phases[3]) + 0.14 * Math.cos(3 * angle + phases[4])
    const shear = 0.11 * Math.sin(angle + phases[4]) + 0.09 * Math.cos(3 * angle + phases[1])
    return {
      dx: Math.cos(angle),
      dy: Math.sin(angle),
      rest,
      rounded,
      radius: rounded,
      next: rounded,
      stiffness,
      shear,
      surface: joint(),
      cue: 0,
      softness: 0,
      nextSoft: 0,
      activity: 0.18,
      adaptation: 0.18,
      adhesion: 0.4,
      flux: 0,
      fork: 0,
      nextFork: 0,
      sprout: 0,
    }
  })
  const area = sectors.reduce((sum, s, i) => sum + s.rest * sectors[(i + 1) % sectors.length].rest, 0)
  const grains = Array.from({ length: CYTOPLASM_GRAINS }, (_, i) => {
    const angle = random() * TAU,
      r = Math.sqrt(random()) * (i < 2 ? 0.6 : 0.94)
    const size = random(),
      tint = random() * 2 - 1
    const kind =
      i === 0
        ? inclusionType.vacuole
        : i === 1
          ? inclusionType.nucleus
          : tint > 0.09
            ? inclusionType.algae
            : tint < -0.53
              ? inclusionType.detritus
              : inclusionType.crystal
    return {
      u: Math.cos(angle) * r,
      v: Math.sin(angle) * r,
      x: 0,
      y: 0,
      radius: 0,
      size:
        i < 2
          ? 0.114 + 0.042 * size
          : kind === inclusionType.algae
            ? 0.034 + 0.104 * size ** 1.45
            : 0.016 + 0.031 * size,
      tint,
      kind,
    }
  })
  const membrane = {
    sectors,
    area,
    random,
    grains,
    wedgeAreas: new Float64Array(sectors.length + 1),
    flow: new Float64Array(6),
    streamX: 0,
    streamY: 0,
    aimX: 0,
    aimY: 0,
    quiet: 0.9,
    restLeft: 0,
  }
  const initial = 2 + Math.floor(random() * 4)
  for (let i = 0; i < initial; i++) softenCortex(membrane)
  // Local differences in compliance persist even in the rounded cell.
  for (const s of sectors) {
    s.softness *= 0.38
    s.activity += s.softness * 0.52
  }
  return membrane
}

function updateAmoebaRest(c, distance, dt) {
  const m = c.membrane,
    reserve = c.energy / c.reserve
  const grazing = c.mode === 'grazing' && c.target?.value > 0
  const engaged =
    c.grip ||
    c.mode === 'fleeing' ||
    c.mode === 'struggling' ||
    (c.mode === 'hunting' && c.target?.health > 0) ||
    (grazing && (reserve < 0.50 || (reserve < 0.82 && distance < 0.8)))
  if (engaged) m.restLeft = 0
  else if (m.restLeft > 0) m.restLeft = Math.max(0, m.restLeft - dt)
  else {
    const fullness = clamp((reserve - 0.45) / 0.65, 0, 1)
    const rate = (0.014 + 0.052 * fullness ** 2) * (grazing ? 0.55 : 1)
    if (m.random() < rate * dt) m.restLeft = 5 + 4 * fullness - 5 * Math.log(1 - m.random())
  }
  const resting = m.restLeft > 0
  m.quiet += ((resting ? 1 : 0) - m.quiet) * (1 - Math.exp(-dt * (resting ? 0.85 : engaged ? 2.4 : 1.1)))
}

function softenCortex(m) {
  const r = m.random,
    angle = r() * TAU
  let x = Math.cos(angle),
    y = Math.sin(angle)
  if (r() < 0.58) {
    // An active region can broaden or bifurcate; weak spots can also form
    // elsewhere. These are transient pressure variations, not body parts.
    const total = m.sectors.reduce((sum, s) => sum + s.activity * s.activity, 0)
    let pick = r() * total
    for (const s of m.sectors) {
      pick -= s.activity * s.activity
      if (pick <= 0) {
        const drift = (r() < 0.5 ? -1 : 1) * (0.24 + r() * 0.76),
          co = Math.cos(drift),
          si = Math.sin(drift)
        x = s.dx * co - s.dy * si
        y = s.dx * si + s.dy * co
        break
      }
    }
  }
  const left = 125 + 720 * r() ** 1.35,
    right = 125 + 720 * r() ** 1.35,
    amplitude = 0.68 + 1.08 * r()
  const flank = (0.38 * (right - left)) / (right + left)
  for (const s of m.sectors) {
    const difference = 1 - (x * s.dx + y * s.dy)
    const width = x * s.dy - y * s.dx > 0 ? left : right
    s.softness = Math.min(2.3, s.softness + amplitude * Math.exp(-width * difference * difference))
    if (difference < 0.18) {
      const arc = x * s.dy - y * s.dx - flank
      s.sprout = Math.min(0.74, s.sprout + 0.43 * amplitude * Math.exp((-arc * arc) / 0.021))
    }
  }
}

// Nearby sources stimulate the actual arc facing each one. Several sides
// can protrude at once; the strongest feeding direction supplies traction.
function stimulateMembrane(c, dx, dy, distance, strength) {
  if (distance < 0.001 || distance > c.length * 1.5 || strength <= 0.045) return
  const x = (dx * c.cos + dy * c.sin) / distance,
    y = (dy * c.cos - dx * c.sin) / distance
  const signal = Math.min(1, strength) * (1 - distance / (c.length * 1.65))
  for (const s of c.membrane.sectors) {
    const facing = (s.dx * x + s.dy * y - 0.72) / 0.28
    if (facing > 0) s.cue = Math.max(s.cue, signal * facing * facing)
  }
}

function streamCytoplasm(c, dt, R) {
  const m = c.membrane,
    ring = m.sectors,
    n = ring.length,
    flow = m.flow,
    area = m.wedgeAreas
  // The polar sectors span unequal areas as fingers extend. Map the
  // circulating material by cumulative triangle area, so a growing arm
  // receives the corresponding volume of cytoplasm and its inclusions.
  for (let i = 0; i < n; i++) {
    const a = ring[i].surface,
      b = ring[(i + 1) % n].surface
    area[i + 1] = area[i] + a.x * b.y - a.y * b.x
  }
  const separation = 1 - Math.exp(-9 * dt)
  const newMaterial = c.growth ? smoothFraction((c.age - c.growth.age) / 4) : 1
  for (let i = 0; i < m.grains.length; i++) {
    const g = m.grains[i]
    // Harmonic flow into the locally expanding sectors. A stream function
    // that vanishes at the boundary turns the current along the cortex.
    let re = 1,
      im = 0,
      vx = 0,
      vy = 0,
      psi = 0
    for (let k = 0; k < 3; k++) {
      const a = flow[2 * k],
        b = flow[2 * k + 1]
      vx += a * re + b * im
      vy += b * re - a * im
      const next = re * g.u - im * g.v
      im = re * g.v + im * g.u
      re = next
      psi += (a * im - b * re) / (k + 1)
    }
    const core = Math.max(0, 1 - g.u * g.u - g.v * g.v),
      speed = (dt * 1.75) / R
    const du = (core * vx - 2 * g.v * psi) * speed,
      dv = (core * vy + 2 * g.u * psi) * speed
    g.u += du
    g.v += dv
    // The nucleus and contractile vacuole take up space in the flowing material.
    for (let j = 0; j < Math.min(2, i); j++) {
      const other = m.grains[j],
        dx = g.u - other.u,
        dy = g.v - other.v
      const gap = Math.hypot(dx, dy),
        contact = g.size + other.size
      if (gap > 0.0001 && gap < contact) {
        const slide = (separation * (contact - gap)) / gap
        g.u += dx * slide
        g.v += dy * slide
      }
    }
    const radial = Math.hypot(g.u, g.v)
    if (radial > 0.965) {
      g.u *= 0.965 / radial
      g.v *= 0.965 / radial
    }
    const target = wrap(Math.atan2(g.v, g.u) / TAU, 1) * area[n]
    let lo = 0,
      hi = n
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1
      if (area[mid] <= target) lo = mid
      else hi = mid
    }
    const a = ring[lo],
      b = ring[hi % n]
    const t = (target - area[lo]) / Math.max(0.0001, area[hi] - area[lo])
    const x = a.surface.x + (b.surface.x - a.surface.x) * t
    const y = a.surface.y + (b.surface.y - a.surface.y) * t
    // The newly advancing hyaline cap contains fewer visible granules.
    g.radius = g.size * R * (1 + ((g.initialScale ?? 1) - 1) * (1 - newMaterial))
    const cap = 0.97 - 0.046 * clamp((a.flux + b.flux) / (R * 1.3), 0, 1)
    const reach = Math.min(radial, 0.965) * (cap - g.radius / Math.max(0.01, Math.hypot(x, y)))
    g.x = x * reach
    g.y = y * reach
  }
}

// A sustained broad front can divide at its tip. The two shoulders inherit
// the direction and width of that actual protrusion and relax as it withdraws.
function splitPseudopods(ring, activity, dt) {
  const n = ring.length
  const decay = Math.exp(-dt * (0.24 + 0.8 * (1 - activity)))
  for (const s of ring) {
    s.sprout *= decay
    s.nextFork = activity * s.sprout
  }
  for (let i = 0; i < n; i++) {
    const tip = ring[i],
      left = ring[(i + n - 1) % n].next,
      right = ring[(i + 1) % n].next
    if (tip.next < 1.25 || tip.next < left || tip.next <= right) continue
    const breadth = 0.5 * (ring[(i + n - 3) % n].next + ring[(i + 3) % n].next)
    const strength = activity * clamp((tip.next - 1.25) * 1.7, 0, 0.77) * clamp((breadth - 0.91) * 2.6, 0, 1)
    if (strength < 0.004) continue
    const center = clamp((0.5 * (left - right)) / Math.min(-0.001, left + right - 2 * tip.next), -0.5, 0.5)
    const forkWidth = 1.8 + 0.8 * clamp(breadth - 1, 0, 1)
    const bias = clamp(ring[(i + 2) % n].softness - ring[(i + n - 2) % n].softness + 1.8 * tip.shear, -1, 1)
    for (let j = -5; j <= 5; j++) {
      const u = j - center
      const shoulder = Math.exp(-((Math.abs(u) - forkWidth - 0.54 * Math.sign(u) * bias) ** 2) / 1.85)
      const cleft = Math.exp(-((u + 0.51 * bias) ** 2) / 1.32)
      ring[(i + n + j) % n].nextFork +=
        strength * ((0.46 + 0.31 * Math.sign(u) * bias) * shoulder - 0.68 * cleft)
    }
  }
  const blend = 1 - Math.exp(-dt * 1.9)
  for (const s of ring) s.fork += (s.nextFork - s.fork) * blend
}

const divisionTime = 3
function smoothFraction(t) {
  const u = clamp(t, 0, 1)
  return u * u * (3 - 2 * u)
}

// Split along the cell's existing long axis. Hold that direction in the
// cell's own frame while the two halves round up and the bridge narrows.
function cleavageAxis(ring) {
  let xx = 0, xy = 0
  for (const s of ring) {
    const r = s.radius ** 4
    xx += (s.dx * s.dx - s.dy * s.dy) * r
    xy += 2 * s.dx * s.dy * r
  }
  const angle = Math.atan2(xy, xx) / 2
  return { x: Math.cos(angle), y: Math.sin(angle) }
}

function splitCytoplasm(m, grains, dx, dy, radius) {
  m.quiet = 0.9
  for (const s of m.sectors) {
    s.radius = s.rounded
    s.fork = s.sprout = 0
  }
  // Carry each inclusion into the half of the cell that contains it.
  for (let i = 0; i < grains.length; i++) {
    const g = grains[i]
    if (g.x * dx + g.y * dy < 0) {
      m.grains[i].initialScale = 0.05
    } else {
      Object.assign(m.grains[i], g, {
        u: (g.x - dx) / radius, v: (g.y - dy) / radius,
        initialScale: g.radius / (radius * g.size),
      })
    }
  }
}

function deformMembrane(c, dt) {
  const m = c.membrane,
    ring = m.sectors,
    n = ring.length,
    R = 0.5 * Math.sqrt(c.length * c.width)
  const distance = Math.hypot(m.aimX, m.aimY)
  if (dt) updateAmoebaRest(c, distance, dt)
  const activity = 1 - m.quiet
  const biasX = distance ? m.aimX / distance : 0,
    biasY = distance ? m.aimY / distance : 0
  const holding = c.grip?.hunter === c
  const cup = holding
    ? clamp(Math.atan2(c.grip.prey.width * 0.52, Math.max(0.55 * R, distance * c.length)), 0.35, 0.95)
    : 0
  const cc = Math.cos(cup),
    ss = Math.sin(cup)
  if (dt && m.random() < dt * activity * (0.85 + 0.54 * c.genes.markings)) softenCortex(m)
  const activation = 1 - Math.exp(-dt * 2.6),
    adapt = 1 - Math.exp(-dt * 0.23)
  let mean = 0
  for (let i = 0; i < n; i++) {
    const s = ring[i],
      a = ring[(i + n - 1) % n],
      b = ring[(i + 1) % n]
    const forward = s.dx * biasX + s.dy * biasY
    let food = distance ? Math.exp((forward - 1) * 3.3) : 0
    if (holding) {
      const side = s.dy * biasX - s.dx * biasY
      food =
        0.74 * (Math.exp((forward * cc + side * ss - 1) * 12) + Math.exp((forward * cc - side * ss - 1) * 12))
    }
    const diffusion = 0.72 * ((a.softness + b.softness) * 0.5 - s.softness)
    const recovery = (0.14 + 0.17 * s.adaptation + m.quiet) * s.softness
    s.nextSoft = clamp(s.softness + dt * (diffusion - recovery), 0, 2.3)
    const drive = Math.max(
      0.035,
      0.1 + s.softness * 1.18 + food * (1.05 + 0.92 * s.softness) + s.cue * 1.1 - 0.27 * s.adaptation,
    )
    s.activity += activation * (drive - s.activity)
    s.adaptation += adapt * (s.activity - s.adaptation)
    mean += s.activity
  }
  mean /= n
  const pressure = c.length * activity * (holding ? 0.16 : c.mode === 'hunting' ? 0.46 : 0.34)
  const flow = m.flow
  flow.fill(0)
  for (const s of ring) {
    s.softness = s.nextSoft
    s.flux = (s.activity - mean) * pressure
    // The first moment transports the bulk; higher moments feed separate
    // lobes. All sectors contribute in the same instant.
    let re = 1,
      im = 0
    for (let k = 0; k < 3; k++) {
      const next = re * s.dx - im * s.dy
      im = re * s.dy + im * s.dx
      re = next
      flow[k * 2] += (s.flux * re * 2) / n
      flow[k * 2 + 1] += (s.flux * im * 2) / n
    }
    const localGrip = clamp(0.5 - 0.45 * (s.activity - mean) + 0.18 * c.cover, 0.1, 0.92)
    s.adhesion += activation * (localGrip - s.adhesion)
  }
  m.streamX += dt * flow[0] * 0.74
  m.streamY += dt * flow[1] * 0.74
  let area = 0
  for (let i = 0; i < n; i++) {
    const s = ring[i],
      adjacent = (ring[(i + n - 1) % n].radius + ring[(i + 1) % n].radius) * 0.5
    const bulk = flow[0] * s.dx + flow[1] * s.dy
    const drift = s.shear * s.activity + 0.19 * (s.dx * biasY - s.dy * biasX) * Math.min(1, s.activity)
    const gradient = drift > 0 ? s.radius - ring[(i + n - 1) % n].radius : ring[(i + 1) % n].radius - s.radius
    const relaxedRadius = s.rest + m.quiet * (s.rounded - s.rest)
    // Tangential transport lets one flank advance ahead of the other.
    // Differential cortical tension preserves round, unequal shoulders.
    const velocity =
      (s.flux - 0.64 * bulk) / R +
      (0.34 + 0.8 * m.quiet) * (relaxedRadius - s.radius) +
      2.35 * s.stiffness * (adjacent - s.radius) -
      (activity * drift * gradient * n) / TAU
    s.next = clamp(s.radius + dt * velocity, 0.42, 2.72)
  }
  for (let i = 0; i < n; i++) area += ring[i].next * ring[(i + 1) % n].next
  const scale = Math.sqrt(m.area / Math.max(0.001, area))
  splitPseudopods(ring, holding ? 0 : activity, dt)
  const division = smoothFraction(c.splitIn / divisionTime)
  if (!division) m.axis = null
  else m.axis ||= cleavageAxis(ring)
  for (const s of ring) {
    s.radius = s.next * scale
    s.contour = s.radius + s.fork
    if (division) {
      // Polar boundary of two overlapping discs. The area correction below
      // conserves the total area as their centres move apart.
      const along = Math.abs(s.dx * m.axis.x + s.dy * m.axis.y)
      const shift = 0.996 * division
      const extent = shift * along + Math.sqrt(1 - shift * shift * (1 - along * along))
      s.contour += division * (extent - s.contour)
    }
  }
  let shapedArea = 0
  for (let i = 0; i < n; i++) {
    shapedArea += ring[i].contour * ring[(i + 1) % n].contour
  }
  const areaCorrection = Math.sqrt(m.area / Math.max(0.001, shapedArea))
  place(c.nodes[0], 0, 0, R * 0.34, -1, dt)
  for (let i = 0; i < n; i++) {
    const s = ring[i]
    const radius = R * s.contour * areaCorrection * (0.29 + 0.71 * Math.sqrt(c.tissue?.[i + 1] ?? 1))
    const cap = Math.min(R * 0.2, radius * 0.32)
    place(s.surface, s.dx * radius, s.dy * radius, cap, 0, dt)
    place(c.nodes[i + 1], s.dx * (radius - cap), s.dy * (radius - cap), cap, 0, dt)
  }
  c.nodeCount = n + 1
  streamCytoplasm(c, dt, R)
}

// Local, deforming tissue. The same joints supply the optical surface,
// resistance elements, collision hull and attachment sites.
function shapeCell(c, dt) {
  if (c.membrane) {
    deformMembrane(c, dt)
    return
  }
  const p = c.plan,
    g = c.genes,
    L = c.length,
    R = c.width * 0.5
  const phase = c.gait,
    steer = c.steer
  const headFactor = p.bear ? 0.28 : p.worm ? 0.18 : p.flag ? 0.41 : p.slipper ? 0.69 : p.bell ? 0.81 : 0.1
  const tailFactor = p.bear ? 0.54 : p.worm ? 0.055 : p.green ? 0.26 : p.slipper ? 0.36 : 0.1
  const head = R * (headFactor + 0.10 * p.golden), tail = R * (tailFactor + 0.31 * p.golden)
  let x = L * 0.5 - head,
    y = 0
  const step = (L - head - tail) / (SPINE - 1)
  const rigid = p.glass || p.green || p.bell
  const bodyPhase = p.flag ? c.phase + 0.78 * c.age : phase
  const pinch = p.slipper || p.green ? smoothFraction(c.splitIn / divisionTime) : 0
  const gripping = c.grip?.hunter === c
  const amplitude = p.worm
    ? (0.62 + 0.45 * g.flagellum) * (gripping ? 0.27 : 1)
    : p.flag
    ? 0.015 + 0.024 * g.taper
    : p.slipper
    ? 0.055
    : 0
  for (let i = 0; i < SPINE; i++) {
    const u = i / (SPINE - 1)
    if (i) {
      const bend = rigid
        ? 0
        : amplitude * Math.sin(bodyPhase - u * (p.worm ? 6.7 + 2 * g.taper : 4.5)) +
          u * ((p.worm ? -1.04 : 0.23) * steer - c.flex) * (p.flag ? 0.012 : p.worm ? 1 : 0.32) +
          (p.slipper ? 0.23 : 0) * Math.sin(u * Math.PI)
      x -= step * Math.cos(bend)
      y -= step * Math.sin(bend)
    }
    const bulge = Math.sin(u * Math.PI)
    let radius = head * (1 - u) + tail * u + (R - (head + tail) * 0.5) * bulge ** (p.glass ? 0.9 : 0.66)
    if (p.bear) {
      const collar = 1 - 0.12 * (0.5 + 0.5 * Math.cos((u - 0.045) * TAU * 4.1)) ** 3
      const shoulders = 0.52 + 0.48 * Math.sin(Math.PI * u) ** 0.49
      radius = R * collar * shoulders * (0.52 + 0.48 * Math.min(1, u / 0.18))
      y += step * 0.023 * Math.sin(phase - u * 6)
    }
    if (p.bell) radius = R * (0.14 + 0.68 * (1 - u) + 0.26 * Math.exp(-((u - 0.13) ** 2) * 100))
    if (p.green)
      radius = R * (0.2 * (1 - bulge) + bulge ** 0.4 * (1 - 0.74 * Math.exp(-((u - 0.5) ** 2) * 105)))
    if (p.slipper) y += step * 0.06 * Math.sin(u * Math.PI)
    const neckInfluence = p.bear ? Math.max(0, 1 - u / 0.3) ** 2 : 0
    let px = x + neckInfluence * (c.bearState?.neckX || 0)
    let py = y + neckInfluence * (c.bearState?.neckY || 0)
    if (pinch) {
      // Two shorter profiles, end to end, still joined at the middle joint.
      const axis = 1 - 2 * u
      const cap = (axis > 0 ? head : tail) * Math.SQRT1_2
      const shoulder = Math.sin(Math.PI * Math.abs(axis)) ** 0.66
      const section = Math.max(Math.abs(axis) === 1 ? cap : R * 0.055, R * Math.SQRT1_2 * shoulder)
      px += pinch * (axis * (L * Math.SQRT1_2 - cap) - px)
      py *= 1 - 0.87 * pinch
      radius += pinch * (section - radius)
    }
    place(
      c.nodes[i],
      px,
      py,
      Math.max(0.4, radius),
      i - 1,
      dt,
    )
  }
  c.nodeCount = SPINE
  if (p.bear) placeBearFeet(c, dt)
  if (c.tissue) for (let i = 0; i < c.nodeCount; i++) c.nodes[i].r *= 0.29 + 0.71 * Math.sqrt(c.tissue[i])
  if (!p.flag) return
  const flagLength = L * (1.08 + 0.57 * g.flagellum)
  const tip = c.nodes[SPINE - 1]
  x = tip.x
  y = tip.y
  let z = 0
  const linkLength = flagLength / (c.tail.length - 1)
  for (let i = 0; i < c.tail.length; i++) {
    const u = i / (c.tail.length - 1)
    if (i) {
      // A travelling helical wave advances along a fixed-length filament.
      // Its axial projection stays steady throughout a straight stroke.
      const amplitude = (0.72 + 0.13 * g.flagellum) * (1 - Math.exp(-5.7 * u))
      const wave = phase - u * 7.6,
        transverse = amplitude * Math.sin(wave)
      const axial = Math.sqrt(1 - amplitude * amplitude),
        yaw = -steer * (0.16 + 0.73 * u)
      x -= linkLength * (axial * Math.cos(yaw) - transverse * Math.sin(yaw))
      y -= linkLength * (axial * Math.sin(yaw) + transverse * Math.cos(yaw))
      z -= linkLength * amplitude * Math.cos(wave)
    }
    place(c.tail[i], x, y, 0.24, i - 1, dt, z)
  }
}

// The two ends of a gliding diatom can take turns leading. Each cell runs
// its own clock so one reversal cannot reroll the rest of the drop.
function glideDrive(c, dt) {
  if (!c.glide) {
    const random = randomStream(c.pattern ^ 0xd1a70)
    c.glide = { random, drive: 1, direction: 1, resting: false, remaining: 0.3 + 11 * random() }
  }
  const state = c.glide
  state.remaining -= dt
  if (state.remaining <= 0) {
    if (state.resting) {
      if (state.random() < 0.68) state.direction *= -1
      state.remaining = 3 + 14 * state.random()
    } else {
      state.remaining = 0.6 + 2.5 * state.random() ** 2
    }
    state.resting = !state.resting
  }
  const target = state.resting ? 0 : state.direction
  state.drive += (target - state.drive) * (1 - Math.exp(-dt * 8))
  return state.drive
}

// Resistive-force approximation. Sum anisotropic drag along the deforming
// body and flagellum. Solve the 3×3 force/torque balance for planar swimming.
function swim(c, fluid, effort, dt) {
  let xx = 0,
    xy = 0,
    yy = 0,
    xt = 0,
    yt = 0,
    tt = 0,
    bx = 0,
    by = 0,
    bt = 0
  let count = 0
  const flow = c.flowSample,
    p = c.plan
  const stroke = p.slipper ? (23 + 32 * c.genes.cilia) * effort : 0
  const glide = p.glass ? glideDrive(c, dt) * (4 + 4 * c.genes.cilia) * effort : 0
  function element(x, y, vx, vy, tx, ty, weight, slipX, slipY, anchored, anisotropy = 1.85, tz = 0, vz = 0) {
    const wx = c.x + x * c.cos - y * c.sin,
      wy = c.y + x * c.sin + y * c.cos
    fluid.sample(wx, wy, flow)
    const fx = (flow.x * c.cos + flow.y * c.sin) * (1 - anchored)
    const fy = (flow.y * c.cos - flow.x * c.sin) * (1 - anchored)
    const parallel = weight * (1 + 4 * anchored),
      normal = parallel * anisotropy
    const kx = normal + (parallel - normal) * tx * tx,
      ky = normal + (parallel - normal) * ty * ty,
      kxy = (parallel - normal) * tx * ty
    const rx = -y * kx + x * kxy,
      ry = -y * kxy + x * ky
    const dx = fx - vx - slipX,
      dy = fy - vy - slipY
    const sx = kx * dx + kxy * dy - (parallel - normal) * tx * tz * vz,
      sy = kxy * dx + ky * dy - (parallel - normal) * ty * tz * vz
    xx += kx
    xy += kxy
    yy += ky
    xt += rx
    yt += ry
    tt += -y * rx + x * ry
    bx += sx
    by += sy
    bt += x * sy - y * sx
    const e = c.elements[count++] || (c.elements[count - 1] = {})
    e.x = x
    e.y = y
    e.wx = wx
    e.wy = wy
    e.kx = kx
    e.kxy = kxy
    e.ky = ky
    e.sx = sx
    e.sy = sy
    e.anchored = anchored
  }
  function strip(a, b, body) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      dz = b.z - a.z,
      len = Math.max(0.01, Math.hypot(dx, dy, dz))
    const x = (a.x + b.x) * 0.5,
      y = (a.y + b.y) * 0.5,
      vx = (a.vx + b.vx) * 0.5,
      vy = (a.vy + b.vy) * 0.5
    if (body) {
      const radius = (a.r + b.r) * 0.5
      for (const side of [-1, 1]) {
        const grip = p.glass ? 0.82 : 0
        const slip =
          -stroke * (1 - side * c.steer * 0.92) -
          glide * grip * (1 - side * c.steer * 0.68)
        element(
          x,
          y + side * radius * 0.72,
          vx,
          vy,
          dx / len,
          dy / len,
          len * 0.55,
          slip,
          ((-c.steer * x) / c.length) * stroke * 0.65,
          grip,
        )
      }
    } else element(x, y, vx, vy, dx / len, dy / len, len * 0.68, 0, 0, 0, 1.98, dz / len, (a.vz + b.vz) * 0.5)
  }
  if (c.membrane) {
    const { sectors, flow } = c.membrane
    for (let i = 0; i < sectors.length; i++) {
      const s = sectors[i],
        next = sectors[(i + 1) % sectors.length],
        a = s.surface,
        b = next.surface
      const dx = b.x - a.x,
        dy = b.y - a.y,
        d = Math.max(0.01, Math.hypot(dx, dy))
      const grip = (s.adhesion + next.adhesion) * 0.5
      // Continuous cortical slip against the substrate converts the
      // pressure imbalance into motion. It has no stride or reset phase.
      const ux = flow[0] + 0.22 * (flow[2] * s.dx + flow[3] * s.dy)
      const uy = flow[1] + 0.22 * (flow[3] * s.dx - flow[2] * s.dy)
      element(
        (a.x + b.x) * 0.5,
        (a.y + b.y) * 0.5,
        (a.vx + b.vx) * 0.5,
        (a.vy + b.vy) * 0.5,
        dx / d,
        dy / d,
        d,
        -ux * grip * 1.85,
        -uy * grip * 1.85,
        grip,
      )
    }
  } else for (let i = 1; i < c.nodeCount; i++) strip(c.nodes[c.nodes[i].parent], c.nodes[i], true)
  if (p.flag) for (let i = 1; i < c.tail.length; i++) strip(c.tail[i - 1], c.tail[i], false)
  function substrateContact(foot, leg, weight) {
    const wx = c.x + foot.x * c.cos - foot.y * c.sin,
      wy = c.y + foot.x * c.sin + foot.y * c.cos
    if (leg.anchorX === null) {
      leg.anchorX = wx
      leg.anchorY = wy
    }
    const dx = offset(leg.anchorX - wx, fluid.dx * fluid.nx),
      dy = offset(leg.anchorY - wy, fluid.dy * fluid.ny)
    const errorX = clamp(dx * c.cos + dy * c.sin, -5, 5),
      errorY = clamp(dy * c.cos - dx * c.sin, -5, 5)
    // Adhesion resists slip at this physical contact point.
    element(foot.x, foot.y, foot.vx - 6 * errorX, foot.vy - 6 * errorY, 1, 0, weight, 0, 0, 1, 1)
  }
  if (c.feet)
    for (const foot of c.feet)
      if (foot.planted) substrateContact(c.nodes[foot.tip], foot, c.length * (0.34 + 1.65 * c.cover))
  const det = Math.max(1e-7, xx * yy - xy * xy)
  const ux = (yy * bx - xy * by) / det,
    uy = (xx * by - xy * bx) / det
  const px = (yy * xt - xy * yt) / det,
    py = (xx * yt - xy * xt) / det
  const omega = clamp((bt - xt * ux - yt * uy) / Math.max(1e-7, tt - xt * px - yt * py), -6, 6)
  const u = ux - px * omega,
    v = uy - py * omega
  c.vx = c.cos * u - c.sin * v
  c.vy = c.sin * u + c.cos * v
  c.spin = omega
  const transfer = (dt * 0.95) / (fluid.dx * fluid.dy)
  for (let i = 0; i < count; i++) {
    const e = c.elements[i],
      vx = u - omega * e.y,
      vy = v + omega * e.x
    const fx = (e.kx * vx + e.kxy * vy - e.sx) * (1 - e.anchored),
      fy = (e.kxy * vx + e.ky * vy - e.sy) * (1 - e.anchored)
    fluid.push(e.wx, e.wy, (fx * c.cos - fy * c.sin) * transfer, (fx * c.sin + fy * c.cos) * transfer)
  }
}
