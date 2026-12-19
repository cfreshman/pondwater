'use strict'

// Bacteria are individual swimmers. Below their scale, dissolved material
// travels as a concentration on the fluid grid rather than as visible dots.
class MicrobialWater {
  constructor(pond, sampleFraction = 1) {
    const density = pond.conditions?.bacteria ?? 1
    const capacity = Math.min(780, Math.round(640 * density))
    this.capacity = Math.max(1, Math.round(capacity * sampleFraction))
    this.agents = []
    this.clock = 0
    this.bind(pond)
    const r = pond.random
    this.solute.fill(0.29 * Math.sqrt(density))
    for (const b of pond.beds) {
      const supply = b.kind === 'floc' ? 32 : 12
      this.solute[this.tile(b.x, b.y)] += supply
    }
    const population = Math.round(242 * density)
    for (let i = 0; i < Math.round(population * sampleFraction); i++) {
      const b = pond.beds[Math.floor(r() * pond.beds.length)]
      const near = b && r() < 0.56
      const x = near ? b.x + (r() - r()) * 85 : r() * pond.width
      const y = near ? b.y + (r() - r()) * 66 : r() * pond.height
      this.agents.push(this.found(pond, x, y))
    }
  }

  bind(pond) {
    const previous = this.solute,
      old = this.fluid
    this.fluid = pond.fluid
    this.solute = new Float32Array(this.fluid.size)
    this.delta = new Float32Array(this.fluid.size)
    this.flow = { x: 0, y: 0 }
    this.cols = Math.max(1, Math.floor(pond.width / 55))
    this.rows = Math.max(1, Math.floor(pond.height / 55))
    this.sx = this.cols / pond.width
    this.sy = this.rows / pond.height
    this.bins = Array.from({ length: this.cols * this.rows }, () => [])
    this.neighbors = []
    this.indexed = null

    if (!previous) return
    for (let j = 0; j < old.ny; j++)
      for (let i = 0; i < old.nx; i++) {
        const index =
          Math.floor((j * this.fluid.ny) / old.ny) * this.fluid.nx + Math.floor((i * this.fluid.nx) / old.nx)
        this.solute[index] += previous[j * old.nx + i]
      }
  }

  // Sensing and oral-contact checks only visit buckets intersecting their
  // search area. A periodic bucket is visited once, even in a narrow field.
  nearby(x, y, radius) {
    const out = this.neighbors
    out.length = 0
    if (!this.agents.length) return out
    if (this.indexed !== this.agents || this.indexedCount !== this.agents.length) {
      for (const bin of this.bins) bin.length = 0
      for (const b of this.agents) {
        const i = wrap(Math.floor(b.x * this.sx), this.cols),
          j = wrap(Math.floor(b.y * this.sy), this.rows)
        this.bins[j * this.cols + i].push(b)
      }
      this.indexed = this.agents
      this.indexedCount = this.agents.length
    }
    const left = Math.floor((x - radius) * this.sx),
      top = Math.floor((y - radius) * this.sy)
    const nx = Math.min(this.cols, Math.floor((x + radius) * this.sx) - left + 1)
    const ny = Math.min(this.rows, Math.floor((y + radius) * this.sy) - top + 1)
    for (let j = 0; j < ny; j++) {
      const row = wrap(j + top, this.rows) * this.cols
      for (let i = 0; i < nx; i++) {
        const bin = this.bins[row + wrap(i + left, this.cols)]
        for (const b of bin) out.push(b)
      }
    }
    return out
  }

  tile(x, y) {
    return this.fluid.index(Math.floor(x / this.fluid.dx), Math.floor(y / this.fluid.dy))
  }
  found(pond, x, y) {
    const r = pond.random,
      base = 0.17 + r() ** 1.6 * 0.56
    return {
      x: wrap(x, pond.width),
      y: wrap(y, pond.height),
      value: base * (0.86 + 0.45 * r()),
      base,
      motility: r() ** 1.4,
      speed: 6 + 24 * r(),
      angle: r() * TAU,
      aspect: 1.05 + 1.9 * r(),
      chemistry: r(),
      memory: 0,
      run: 0.24 + r(),
      depth: r(),
    }
  }

  transport(pond, dt) {
    const f = this.fluid,
      q = this.solute,
      d = this.delta
    d.fill(0)
    const diffusionX = Math.min(0.07, (165 * dt) / (f.dx * f.dx)),
      diffusionY = Math.min(0.07, (165 * dt) / (f.dy * f.dy))
    // One flux per shared face transfers an equal amount out of one cell
    // and into its neighbour, including across the periodic boundary.
    for (let j = 0; j < f.ny; j++)
      for (let i = 0; i < f.nx; i++) {
        const k = j * f.nx + i,
          right = f.right[k],
          down = f.down[k]
        const vx = clamp(((f.u[k] + f.u[right]) * 0.5 * dt) / f.dx, -0.18, 0.18)
        const vy = clamp(((f.v[k] + f.v[down]) * 0.5 * dt) / f.dy, -0.18, 0.18)
        const qx = vx * (vx > 0 ? q[k] : q[right]) + diffusionX * (q[k] - q[right])
        const qy = vy * (vy > 0 ? q[k] : q[down]) + diffusionY * (q[k] - q[down])
        d[k] -= qx + qy
        d[right] += qx
        d[down] += qy
      }
    for (let k = 0; k < q.length; k++) q[k] += d[k]
    for (const b of pond.beds) q[this.tile(b.x, b.y)] += dt * (b.kind === 'floc' ? 0.082 : 0.024)
  }

  step(pond, dt) {
    this.clock += dt
    if (this.clock >= 0.13) {
      this.transport(pond, this.clock)
      this.clock = 0
    }
    const r = pond.random,
      n = this.agents.length,
      rootDt = Math.sqrt(dt),
      memoryGain = 1 - Math.exp(-dt * 1.7)
    for (let i = 0; i < n; i++) {
      const b = this.agents[i]
      if (b.value <= 0.012) continue
      const index = this.tile(b.x, b.y),
        concentration = this.solute[index]
      const improvement = clamp((concentration - b.memory) / (concentration + 0.12), -0.8, 0.85)
      b.memory += (concentration - b.memory) * memoryGain
      b.run -= dt * (1 - 0.76 * improvement)
      if (b.run <= 0) {
        b.angle += (r() < 0.5 ? -1 : 1) * (0.43 + r() * 2.33)
        b.run = 0.16 - Math.log(Math.max(0.0001, r())) * 0.76
      }
      b.angle += ((r() - r()) * 0.87 * rootDt) / b.aspect
      const v = pond.particleFlow(b.x, b.y, this.flow)
      const brownian = (rootDt * 0.87) / Math.sqrt(0.15 + b.base)
      b.x = wrap(
        b.x + (v.x + Math.cos(b.angle) * b.speed * b.motility) * dt + (r() - r()) * brownian,
        pond.width,
      )
      b.y = wrap(
        b.y + (v.y + Math.sin(b.angle) * b.speed * b.motility) * dt + (r() - r()) * brownian,
        pond.height,
      )
      const uptake = Math.min(
        this.solute[index],
        (dt * 0.039 * b.value * concentration) / (0.55 + concentration),
      )
      this.solute[index] -= uptake
      const upkeep = dt * b.value * (0.0018 + 0.0018 * b.motility)
      // Maintenance spends reserves. Grazing can still remove the entire cell.
      b.value += uptake - Math.min(upkeep, Math.max(0, b.value - b.base * 0.55))
      if (b.value > b.base * 1.8 && this.agents.length < this.capacity) {
        b.value *= 0.49
        const side = 1.15 * Math.sqrt(b.base)
        this.agents.push({
          ...b,
          x: wrap(b.x + Math.sin(b.angle) * side, pond.width),
          y: wrap(b.y - Math.cos(b.angle) * side, pond.height),
          angle: b.angle + (r() - 0.5) * 0.49,
          run: 0.2 + r(),
          motility: clamp(b.motility + (r() - r()) * 0.045, 0, 1),
        })
      }
    }
    let live = 0
    for (const b of this.agents) if (b.value > 0.012) this.agents[live++] = b
    this.agents.length = live
    this.indexed = null
  }
}
