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
  const plankton = Math.sqrt(pond.conditions?.plankton ?? 1)
  if (r() >= 0.12 + 0.076 * plankton) return []
  const fraction = Math.min(1.4, (pond.width * pond.height) / REFERENCE_AREA)
  // A pipette can catch the fringe or the concentrated centre of a patch.
  const abundance = (0.3 + 19 * r() ** 4.0) * (0.56 + 0.48 * plankton) * fraction
  const count = Math.min(Math.max(2, Math.round(26 * fraction)), 1 + poisson(abundance, r))
  let lowestCover = Infinity,
    centerX = 0,
    centerY = 0
  for (let i = 0; i < 7; i++) {
    const site = { x: r() * pond.width, y: r() * pond.height }
    const cover = pond.shelter(site)
    if (cover < lowestCover) {
      centerX = site.x
      centerY = site.y
      lowestCover = cover
    }
    if (cover < 0.17) break
  }
  const familyRadius = 34 + 29 * r(),
    patchAngle = r() * TAU
  const spread = familyRadius * (1.6 + 1.36 * r()) * Math.sqrt(count)
  const aspect = 0.55 + 0.4 * r(),
    co = Math.cos(patchAngle),
    si = Math.sin(patchAngle)
  const colonies = []
  for (let i = 0; i < count; i++) {
    const age = r()
    const radius = Math.min(
      familyRadius * (0.34 + 0.88 * age ** 0.71),
      0.39 * Math.min(pond.width, pond.height),
    )
    const level = 2 * r() - 1
    const z = radius * level * (0.11 + 0.33 * level * level)
    let x = centerX,
      y = centerY,
      best = -Infinity
    for (let attempt = 0; i > 0 && attempt < 24; attempt++) {
      const along = (r() - r()) * spread,
        across = (r() - r()) * spread * aspect
      const px = wrap(centerX + co * along - si * across, pond.width),
        py = wrap(centerY + si * along + co * across, pond.height)
      let clearance = Infinity
      for (const other of colonies) {
        const dx = offset(px - other.x, pond.width),
          dy = offset(py - other.y, pond.height)
        clearance = Math.min(clearance, Math.hypot(dx, dy, z - other.z) - radius - other.radius)
      }
      if (clearance > best) {
        x = px
        y = py
        best = clearance
      }
      if (clearance > 0) break
    }
    colonies.push(makeVolvox(r, radius, age, x, y, z))
  }
  return colonies
}

function makeVolvox(r, radius, age, x, y, z) {
  const colony = {
    radius,
    x,
    y,
    z,
    restZ: z,
    angle: TAU * r(),
    roll: TAU * r(),
    tilt: (r() - 0.5) * 0.38,
    speed: radius * (0.19 + 0.2 * r()),
    spin: (0.64 + 0.7 * r()) * (r() < 0.5 ? -1 : 1),
    asymmetry: 0.025 + 0.074 * r(),
    daughters: [],
    vertices: null,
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
  const maturity = 0.57 * age + 0.43 * r()
  const brood = age < 0.22 || maturity < 0.31 ? 0 : 1 + Math.floor(5.4 * r() ** 0.86)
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
  c.tilt += dt * ((0.25 * (c.restZ - c.z)) / r - 0.26 * c.tilt + c.asymmetry * 0.17 * Math.sin(c.roll))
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
    if (cell.stalk) {
      brushBell(cell, c, pond, section)
      continue
    }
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
    const share = cell.grip ? 0 : c.radius / (c.radius + cell.length * 0.55)
    placeCell(cell, cell.x + nx * shift * share, cell.y + ny * shift * share, pond)
    c.x = wrap(c.x - nx * shift * (1 - share), pond.width)
    c.y = wrap(c.y - ny * shift * (1 - share), pond.height)
    c.angle += ((Math.sin(c.angle) * nx - Math.cos(c.angle) * ny) * shift) / c.radius
  }
}

function separateVolvox(colonies, pond, dt) {
  for (let i = 0; i < colonies.length; i++)
    for (let j = 0; j < i; j++) {
      const a = colonies[i],
        b = colonies[j]
      const dx = offset(a.x - b.x, pond.width),
        dy = offset(a.y - b.y, pond.height),
        dz = a.z - b.z
      const touch = a.radius + b.radius,
        squared = dx * dx + dy * dy + dz * dz
      if (squared >= touch * touch || squared < 0.000001) continue
      const gap = Math.sqrt(squared),
        shift = ((touch - gap) * (1 - Math.exp(-9 * dt))) / gap
      const part = b.radius / touch,
        push = shift * part,
        back = shift * (1 - part)
      a.x = wrap(a.x + dx * push, pond.width)
      a.y = wrap(a.y + dy * push, pond.height)
      a.z += dz * push
      b.x = wrap(b.x - dx * back, pond.width)
      b.y = wrap(b.y - dy * back, pond.height)
      b.z -= dz * back
      a.angle += ((Math.cos(a.angle) * dy - Math.sin(a.angle) * dx) * push) / a.radius
      b.angle -= ((Math.cos(b.angle) * dy - Math.sin(b.angle) * dx) * back) / b.radius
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
