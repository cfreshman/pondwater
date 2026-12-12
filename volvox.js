'use strict'

// Each patch has a fixed position in the colony's three-dimensional frame.
// The surface cells turn with the gelatinous matrix.
const VOLVOX_STRIDE = 9
const VOLVOX_MATRIX = 0,
  VOLVOX_DAUGHTER = 1,
  VOLVOX_CELL = 2,
  VOLVOX_YOUNG_CELL = 3

function seedVolvox(pond) {
  const r = randomStream(pond.seed ^ 0x6fc73e91)
  if (r() >= 1 / 7) return null
  const radius = Math.min(33 + 37 * r() ** 1.35, 0.39 * Math.min(pond.width, pond.height))
  const colony = {
    radius,
    x: 0,
    y: 0,
    angle: TAU * r(),
    roll: TAU * r(),
    tilt: (r() - 0.5) * 0.76,
    speed: radius * (0.19 + 0.2 * r()),
    spin: (0.64 + 0.7 * r()) * (r() < 0.5 ? -1 : 1),
    asymmetry: 0.025 + 0.074 * r(),
    restZ: -radius * (0.17 + 0.73 * r()),
    daughters: [],
    vertices: null,
  }
  colony.z = colony.restZ
  // Prefer a pocket of open water without requiring one particular habitat.
  let lowestCover = Infinity
  for (let i = 0; i < 7; i++) {
    const site = { x: r() * pond.width, y: r() * pond.height }
    const cover = pond.shelter(site)
    if (cover < lowestCover) {
      colony.x = site.x
      colony.y = site.y
      lowestCover = cover
    }
    if (cover < 0.17) break
  }
  const vertices = []
  function put(x, y, z, size, nx, ny, nz, tone, kind) {
    vertices.push(x, y, z, size, nx, ny, nz, tone, kind)
  }
  function surface(x, y, z, size, spacing, kind) {
    const area = 4 * Math.PI * size * size
    const count = Math.min(kind === VOLVOX_YOUNG_CELL ? 480 : 1700, Math.round(area / (spacing * spacing)))
    spacing = Math.sqrt(area / count)
    const phase = r() * TAU,
      family = r()
    const goldenAngle = Math.PI * (3 - Math.sqrt(5))
    for (let i = 0; i < count; i++) {
      // Equal-area packing on the sphere with a small tangential displacement.
      const latitude = clamp(
        Math.acos(1 - (2 * (i + 0.5)) / count) + ((r() - 0.5) * 0.55 * spacing) / size,
        0,
        Math.PI,
      )
      const axial = Math.cos(latitude),
        ring = Math.sin(latitude)
      const lon = phase + i * goldenAngle + ((r() - 0.5) * 0.65 * spacing) / (size * Math.max(0.09, ring))
      const nx = axial,
        ny = ring * Math.cos(lon),
        nz = ring * Math.sin(lon)
      const cell = spacing * (0.19 + 0.104 * r())
      const shell = size - (0.26 + 0.48 * r()) * cell
      put(x + shell * nx, y + shell * ny, z + shell * nz, cell, nx, ny, nz, family * 0.25 + 0.75 * r(), kind)
    }
  }
  put(0, 0, 0, radius, 0, 0, 1, r(), VOLVOX_MATRIX)
  surface(0, 0, 0, radius, 5.7 + 2.6 * r(), VOLVOX_CELL)
  // Daughter spheroids are visible at different stages inside the posterior
  // half. A young colony can still be hollow throughout.
  const maturity = r()
  const brood = maturity < 0.23 ? 0 : 1 + Math.floor(5.4 * r() ** 0.86)
  for (let i = 0; i < 130 && colony.daughters.length < brood; i++) {
    const size = radius * (0.062 + 0.145 * maturity + 0.145 * r() ** 1.35)
    const x = radius * (0.27 - 0.97 * r()),
      y = radius * (r() - 0.5) * 1.5,
      z = radius * (r() - 0.5) * 1.5
    if (Math.hypot(x, y, z) + size > 0.94 * radius) continue
    if (colony.daughters.some((d) => Math.hypot(x - d.x, y - d.y, z - d.z) < size + d.radius + 0.7)) continue
    colony.daughters.push({ x, y, z, radius: size })
    put(x, y, z, size, 0, 0, 1, clamp((size / radius - 0.1) / 0.23, 0, 1), VOLVOX_DAUGHTER)
    surface(x, y, z, size * 0.89, 1.66 + 1.05 * r(), VOLVOX_YOUNG_CELL)
  }
  colony.vertices = new Float32Array(vertices)
  return colony
}

function swimVolvox(c, pond, dt) {
  const fluid = pond.fluid,
    q = pond.scratch,
    r = c.radius
  const co = Math.cos(c.angle),
    si = Math.sin(c.angle)
  fluid.sample(c.x - r * si, c.y + r * co, q)
  const tx = q.x,
    ty = q.y
  fluid.sample(c.x + r * si, c.y - r * co, q)
  const shear = ((q.x - tx) * co + (q.y - ty) * si) / (2 * r)
  const flowX = (tx + q.x) * 0.5,
    flowY = (ty + q.y) * 0.5
  const swim = c.speed * Math.cos(c.tilt)
  let vx = flowX + swim * co,
    vy = flowY + swim * si
  let steering = 0.54 * shear + c.asymmetry * c.spin * Math.cos(c.roll)
  // Near a stem the colony slides along its surface. A stem on a different
  // level only interacts with the corresponding cross-section of the sphere.
  for (const b of pond.beds) {
    bedImages(b, pond.width, pond.height, c.x - r, c.y - r, c.x + r, c.y + r, (x, y, bc, bs) => {
      const dx = c.x - x,
        dy = c.y - y,
        lx = dx * bc + dy * bs,
        ly = dy * bc - dx * bs
      const gap = plantDistance(b.shape, lx, ly, r, q)
      if (gap >= r) return
      const dz = c.z - plantHeight(b, q.x, q.y)
      if (Math.abs(dz) >= r) return
      const overlap = Math.sqrt(r * r - dz * dz) - gap
      if (overlap <= 0) return
      const ax = lx - q.x,
        ay = ly - q.y,
        distance = Math.hypot(ax, ay)
      if (distance < 0.01) return
      const nx = (ax * bc - ay * bs) / distance,
        ny = (ax * bs + ay * bc) / distance
      const slip = Math.min(1, overlap / (r * 0.12))
      const pressure = Math.min(r * 0.22, overlap * 0.7) - Math.min(0, vx * nx + vy * ny) * slip
      vx += nx * pressure
      vy += ny * pressure
      steering += 0.63 * (co * ny - si * nx) * slip
    })
  }
  c.x = wrap(c.x + vx * dt, pond.width)
  c.y = wrap(c.y + vy * dt, pond.height)
  c.angle += clamp(steering, -0.8, 0.8) * dt
  c.roll += dt * c.spin
  c.tilt += dt * ((0.11 * (c.restZ - c.z)) / r - 0.13 * c.tilt + c.asymmetry * 0.21 * Math.sin(c.roll))
  c.z += dt * c.speed * Math.sin(c.tilt)
  // Opposite forces from the body and the beating surface displace the
  // surrounding water without adding net linear momentum to the slide.
  const thrust = dt * c.speed * 0.28,
    span = r * 0.79
  fluid.push(c.x + span * co, c.y + span * si, -co * thrust, -si * thrust)
  fluid.push(c.x - span * co, c.y - span * si, co * thrust, si * thrust)
}

function settleVolvoxContact(c, pond, dt) {
  // Other swimmers occupy the central plane. They can pass in projection
  // over the outer cap while the section of gel in their plane displaces them.
  if (Math.abs(c.z) >= c.radius) return
  const section = Math.sqrt(c.radius * c.radius - c.z * c.z)
  for (const cell of pond.cells) {
    if (cell.health <= 0 || !sharesBoundary(cell, c, pond)) continue
    const dx = offset(cell.x - c.x, pond.width),
      dy = offset(cell.y - c.y, pond.height)
    if (dx * dx + dy * dy > (section + cell.bound) ** 2) continue
    let overlap = 0,
      nx = 0,
      ny = 0
    for (let i = 1; i < cell.nodeCount; i++) {
      const b = cell.nodes[i],
        a = cell.nodes[b.parent]
      const sx = b.wx - a.wx,
        sy = b.wy - a.wy,
        ax = dx + a.wx,
        ay = dy + a.wy
      const t = clamp(-(ax * sx + ay * sy) / Math.max(0.0001, sx * sx + sy * sy), 0, 1)
      const x = ax + sx * t,
        y = ay + sy * t,
        gap = Math.hypot(x, y)
      const intrusion = section + a.r + (b.r - a.r) * t - gap
      if (intrusion <= overlap || gap < 0.001) continue
      overlap = intrusion
      nx = x / gap
      ny = y / gap
    }
    if (!overlap) continue
    const shift = Math.min(c.radius * 0.08, overlap * (1 - Math.exp(-12 * dt)))
    const share = cell.stalk || cell.grip ? 0 : c.radius / (c.radius + cell.length * 0.55)
    placeCell(cell, cell.x + nx * shift * share, cell.y + ny * shift * share, pond)
    c.x = wrap(c.x - nx * shift * (1 - share), pond.width)
    c.y = wrap(c.y - ny * shift * (1 - share), pond.height)
    c.angle += ((Math.sin(c.angle) * nx - Math.cos(c.angle) * ny) * shift) / c.radius
  }
}

// Columns are the swimming axis and the two transverse axes as the spheroid rolls.
function volvoxBasis(c, out) {
  const a = Math.cos(c.angle),
    b = Math.sin(c.angle),
    p = Math.cos(c.tilt),
    z = Math.sin(c.tilt)
  const co = Math.cos(c.roll),
    si = Math.sin(c.roll)
  out[0] = a * p
  out[1] = b * p
  out[2] = z
  out[3] = -b * co - a * z * si
  out[4] = a * co - b * z * si
  out[5] = p * si
  out[6] = b * si - a * z * co
  out[7] = -a * si - b * z * co
  out[8] = p * co
  return out
}
