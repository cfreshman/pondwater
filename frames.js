'use strict'

function slideView(screenWidth, screenHeight, phone) {
  const scale = Math.sqrt((screenWidth * screenHeight) / REFERENCE_AREA) * (phone ? 1.25 : 1)
  return { left: 0, top: 0, width: screenWidth / scale, height: screenHeight / scale }
}

// The solver owns all model state. Keep just the last solved optical pose,
// then interpolate between real solutions at the display's refresh rate.
class SlideFrames {
  constructor() {
    this.history = new WeakMap()
    this.serial = 0
    this.previousTime = null
    this.bacteria = { agents: [] }
    this.view = { cells: [], remnants: [], silt: [], food: [], beds: [], microbes: null, volvox: [] }
  }

  remember(item, cell) {
    let record = this.history.get(item)
    if (!record) {
      const view = cell
        ? {
            source: item,
            plan: item.plan,
            genes: item.genes,
            pattern: item.pattern,
            phase: item.phase,
            feet: item.feet,
            nodeCount: item.nodeCount,
          }
        : { ...item, source: item }
      record = { view }
      if (cell) {
        view.nodes = item.nodes.slice(0, item.nodeCount).map((n) => ({ ...n }))
        view.tail = item.tail.map((n) => ({ ...n }))
        if (item.stalk) view.stalk = { ...item.stalk }
        if (item.membrane)
          view.membrane = { sectors: item.membrane.sectors, grains: item.membrane.grains.map((g) => ({ ...g })) }
        record.joints = new Float32Array(
          3 * (item.nodeCount + item.tail.length) + 2 * (item.membrane?.grains.length || 0),
        )
      }
      this.history.set(item, record)
    }
    record.serial = this.serial
    record.x = item.x
    record.y = item.y
    record.angle = item.angle
    if (!cell) return
    record.gait = item.gait
    record.age = item.age
    record.growth = item.growth
    record.splitIn = item.splitIn
    record.length = item.length
    record.width = item.width
    record.bound = item.bound
    let k = 0
    for (let i = 0; i < item.nodeCount; i++) {
      const node = item.nodes[i]
      record.joints[k++] = node.x
      record.joints[k++] = node.y
      record.joints[k++] = node.r
    }
    for (const node of item.tail) {
      record.joints[k++] = node.x
      record.joints[k++] = node.y
      record.joints[k++] = node.z
    }
    if (item.membrane) {
      record.streamX = item.membrane.streamX
      record.streamY = item.membrane.streamY
      for (const g of item.membrane.grains) {
        record.joints[k++] = g.x
        record.joints[k++] = g.y
      }
    }
    if (item.stalk) {
      record.ax = item.stalk.x
      record.ay = item.stalk.y
      record.contract = item.stalk.contract
    }
  }

  capture(pond) {
    this.serial++
    this.previousTime = pond.time
    for (const c of pond.cells) this.remember(c, true)
    for (const c of pond.remnants) this.remember(c, true)
    for (const b of pond.beds) if (b.loose) this.remember(b, false)
    for (const f of pond.food) this.remember(f, false)
    for (const f of pond.silt) this.remember(f, false)
    for (const c of pond.volvox) {
      this.remember(c, false)
      const old = this.history.get(c)
      old.roll = c.roll
      old.tilt = c.tilt
      old.z = c.z
    }
    if (pond.microbes) for (const b of pond.microbes.agents) this.remember(b, false)
  }

  sampleGroup(input, output, pond, a, cell = false) {
    output.length = input.length
    for (let i = 0; i < input.length; i++) {
      const item = input[i],
        old = this.history.get(item)
      // A division replaces the old outline with two halves. Interpolating
      // the whole parent into one half would briefly double the other one.
      if (!old || old.serial !== this.serial || (cell && item.growth && old.growth !== item.growth)) {
        output[i] = item
        continue
      }
      const view = old.view
      output[i] = view
      view.x = frameCoordinate(old.x, item.x, pond.width, a, item.entry?.axis === 'x')
      view.y = frameCoordinate(old.y, item.y, pond.height, a, item.entry?.axis === 'y')
      view.angle = old.angle + turn(old.angle, item.angle) * a
      if (!cell) {
        view.value = item.value
        view.resting = item.resting
        continue
      }
      view.cos = Math.cos(view.angle)
      view.sin = Math.sin(view.angle)
      view.gait = old.gait + (item.gait - old.gait) * a
      view.age = old.age + (item.age - old.age) * a
      view.splitIn = old.splitIn + (item.splitIn - old.splitIn) * a
      view.length = old.length + (item.length - old.length) * a
      view.width = old.width + (item.width - old.width) * a
      view.bound = Math.max(old.bound, item.bound)
      view.area = item.area
      view.reserve = item.reserve
      view.energy = item.energy
      view.grip = item.grip
      view.gulp = item.gulp
      view.fade = item.fade
      view.entry = item.entry
      let k = 0
      for (let j = 0; j < item.nodeCount; j++) {
        const src = item.nodes[j],
          dst = view.nodes[j],
          values = old.joints
        dst.x = values[k] + (src.x - values[k]) * a
        k++
        dst.y = values[k] + (src.y - values[k]) * a
        k++
        dst.r = values[k] + (src.r - values[k]) * a
        k++
      }
      for (let j = 0; j < item.tail.length; j++) {
        const src = item.tail[j],
          dst = view.tail[j],
          values = old.joints
        dst.x = values[k] + (src.x - values[k]) * a
        k++
        dst.y = values[k] + (src.y - values[k]) * a
        k++
        dst.z = values[k] + (src.z - values[k]) * a
        k++
      }
      if (item.membrane) {
        view.membrane.streamX = old.streamX + (item.membrane.streamX - old.streamX) * a
        view.membrane.streamY = old.streamY + (item.membrane.streamY - old.streamY) * a
        for (let j = 0; j < item.membrane.grains.length; j++) {
          const g = item.membrane.grains[j],
            out = view.membrane.grains[j],
            values = old.joints
          out.x = values[k] + (g.x - values[k]) * a
          k++
          out.y = values[k] + (g.y - values[k]) * a
          k++
          out.radius = g.radius
        }
      }
      if (item.stalk) {
        view.stalk.x = frameCoordinate(old.ax, item.stalk.x, pond.width, a)
        view.stalk.y = frameCoordinate(old.ay, item.stalk.y, pond.height, a)
        view.stalk.contract = old.contract + (item.stalk.contract - old.contract) * a
      }
    }
  }

  sample(pond, a) {
    if (this.previousTime === null || a >= 1) return pond
    const v = this.view
    v.width = pond.width
    v.height = pond.height
    v.time = this.previousTime + (pond.time - this.previousTime) * a
    this.sampleGroup(pond.cells, v.cells, pond, a, true)
    this.sampleGroup(pond.remnants, v.remnants, pond, a, true)
    this.sampleGroup(pond.beds, v.beds, pond, a)
    this.sampleGroup(pond.silt, v.silt, pond, a)
    this.sampleGroup(pond.food, v.food, pond, a)
    v.microbes = pond.microbes ? this.bacteria : null
    if (v.microbes) this.sampleGroup(pond.microbes.agents, v.microbes.agents, pond, a)
    v.volvox.length = pond.volvox.length
    for (let i = 0; i < pond.volvox.length; i++) {
      const c = pond.volvox[i], old = this.history.get(c)
      if (!old || old.serial !== this.serial) {
        v.volvox[i] = c
        continue
      }
      const out = old.view
      out.x = frameCoordinate(old.x, c.x, pond.width, a)
      out.y = frameCoordinate(old.y, c.y, pond.height, a)
      out.z = old.z + (c.z - old.z) * a
      out.angle = old.angle + turn(old.angle, c.angle) * a
      out.roll = old.roll + (c.roll - old.roll) * a
      out.tilt = old.tilt + (c.tilt - old.tilt) * a
      v.volvox[i] = out
    }
    return v
  }
}

function frameCoordinate(before, after, period, t, openEdge = false) {
  let delta = after - before
  if (!openEdge && Math.abs(delta) > period * 0.5) delta = offset(delta, period)
  const value = before + delta * t
  return !openEdge && (value < 0 || value >= period) ? wrap(value, period) : value
}
