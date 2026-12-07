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
      b = this.index(i + 1, j)
    const c = this.index(i, j + 1),
      d = this.index(i + 1, j + 1)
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
    for (let b = 0; b < 2; b++)
      for (let a = 0; a < 2; a++) {
        const k = this.index(i + a, j + b)
        const weight = (a ? sx : 1 - sx) * (b ? sy : 1 - sy)
        this.u[k] += weight * fx
        this.v[k] += weight * fy
      }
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
          l = this.index(i - 1, j),
          r = this.index(i + 1, j)
        const t = this.index(i, j - 1),
          b = this.index(i, j + 1)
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
        this.div[k] =
          (this.du[k] - this.du[this.index(i - 1, j)]) / hx +
          (this.dv[k] - this.dv[this.index(i, j - 1)]) / hy
      }
    this.p.fill(0)
    const ix = 1 / (hx * hx),
      iy = 1 / (hy * hy)
    for (let pass = 0; pass < 16; pass++) {
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i
          this.q[k] =
            (ix * (this.p[this.index(i - 1, j)] + this.p[this.index(i + 1, j)]) +
              iy * (this.p[this.index(i, j - 1)] + this.p[this.index(i, j + 1)]) -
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
        this.u[k] = this.du[k] - (this.p[this.index(i + 1, j)] - this.p[k]) / hx
        this.v[k] = this.dv[k] - (this.p[this.index(i, j + 1)] - this.p[k]) / hy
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
  const dimensions = {
    worm: [63 + 63 * g.size, 0.065 + 0.105 * g.breadth],
    flagellate: [12 + 19 * g.size, 0.3 + 0.2 * g.breadth],
    ciliate: [30 + 52 * g.size, 0.31 + 0.23 * g.breadth],
    amoeba: [24 + 37 * g.size, 0.59 + 0.3 * g.breadth],
    diatom: [21 + 52 * g.size, 0.103 + 0.14 * g.breadth],
    bell: [18 + 22 * g.size, 0.54 + 0.22 * g.breadth],
    desmid: [13 + 21 * g.size, 0.65 + 0.22 * g.breadth],
  }
  const [length, breadth] = dimensions[g.form]
  const area = length * length * breadth * 0.76
  return {
    worm,
    flag,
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
const MAX_NODES = 17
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

// Local, deforming tissue. The same joints supply the optical surface,
// resistance elements, collision hull and attachment sites.
function shapeCell(c, dt) {
  const p = c.plan,
    g = c.genes,
    L = c.length,
    R = c.width * 0.5
  const phase = c.gait,
    steer = c.steer
  const head = R * (p.worm ? 0.18 : p.flag ? 0.41 : p.slipper ? 0.69 : p.bell ? 0.81 : p.lobe ? 0.64 : 0.1)
  const tail = R * (p.worm ? 0.055 : p.green ? 0.26 : p.lobe ? 0.66 : p.slipper ? 0.36 : 0.1)
  let x = L * 0.5 - head,
    y = 0
  const step = (L - head - tail) / (SPINE - 1)
  const rigid = p.glass || p.green || p.bell
  const bodyPhase = p.flag ? c.phase + 0.78 * c.age : phase
  const amplitude = p.worm
    ? 0.62 + 0.45 * g.flagellum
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
          u * (0.23 * steer - c.flex) * (p.flag ? 0.012 : p.worm ? 1 : 0.32) +
          (p.slipper ? 0.23 : 0) * Math.sin(u * Math.PI)
      x -= step * Math.cos(bend)
      y -= step * Math.sin(bend)
    }
    const bulge = Math.sin(u * Math.PI)
    let radius = head * (1 - u) + tail * u + (R - (head + tail) * 0.5) * bulge ** (p.glass ? 0.9 : 0.66)
    if (p.bell) radius = R * (0.14 + 0.68 * (1 - u) + 0.26 * Math.exp(-((u - 0.13) ** 2) * 100))
    if (p.green)
      radius = R * (0.2 * (1 - bulge) + bulge ** 0.4 * (1 - 0.74 * Math.exp(-((u - 0.5) ** 2) * 105)))
    if (p.slipper) y += step * 0.06 * Math.sin(u * Math.PI)
    const division = 1 - 0.54 * clamp(c.splitIn / 3, 0, 1) * Math.exp(-100 * (u - 0.5) ** 2)
    place(c.nodes[i], x, y, Math.max(0.4, radius * division), i - 1, dt)
  }
  const branches = p.lobe ? 4 + Math.round(g.taper * 2) : 0
  c.nodeCount = SPINE + branches
  for (let i = 0; i < branches; i++) {
    const parent = 1 + ((i * 3) % 8),
      base = c.nodes[parent],
      side = i % 2 ? -1 : 1
    const pulse = 0.5 + 0.5 * Math.sin(c.phase + phase * 0.47 + i * 2.39)
    place(
      c.nodes[SPINE + i],
      base.x + R * (0.37 + 1.12 * Math.cos(i * 2.9 + phase * 0.21)),
      base.y + side * base.r * (0.81 + 1.25 * pulse),
      base.r * (0.24 + 0.34 * pulse),
      parent,
      dt,
    )
  }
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
    Object.assign(e, { x, y, wx, wy, kx, kxy, ky, sx, sy, anchored })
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
      // Ciliary slip on opposing flanks turns the cell. Lobose forms gain
      // traction by alternately attaching and retracting at the substrate.
      for (const side of [-1, 1]) {
        const grip = p.glass
          ? 0.82
          : p.lobe
          ? (0.4 + 0.6 * c.cover) * (0.5 + 0.5 * Math.sin(c.gait * 0.53 + side + (x / c.length) * 4))
          : 0
        const glide = p.glass ? (4 + 4 * c.genes.cilia) * effort : 7 * effort
        const slip = -stroke * (1 - side * c.steer * 0.92) - grip * glide * (1 - side * c.steer * 0.68)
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
  for (let i = 1; i < c.nodeCount; i++) strip(c.nodes[c.nodes[i].parent], c.nodes[i], true)
  if (p.flag) for (let i = 1; i < c.tail.length; i++) strip(c.tail[i - 1], c.tail[i], false)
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
