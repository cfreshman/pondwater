'use strict'

function ellipse(ctx, x, y, rx, ry, angle = 0) {
  ctx.moveTo(x + rx * Math.cos(angle), y + rx * Math.sin(angle))
  ctx.ellipse(x, y, rx, ry, angle, 0, TAU)
}

function aroundEdges(x, y, r, w, h, draw, enteringAxis) {
  draw(x, y)
  const ox = enteringAxis === 'x' ? 0 : x < r ? w : x > w - r ? -w : 0,
    oy = enteringAxis === 'y' ? 0 : y < r ? h : y > h - r ? -h : 0
  if (ox) draw(x + ox, y)
  if (oy) draw(x, y + oy)
  if (ox && oy) draw(x + ox, y + oy)
}

function illumination(ctx, pond, rng) {
  const w = ctx.canvas.width,
    h = ctx.canvas.height
  const pixels = ctx.createImageData(w, h),
    data = pixels.data
  const cols = 17,
    rows = 13,
    noise = Array.from({ length: cols * rows }, () => rng() * 2 - 1)
  let salt = pond.seed | 0
  for (let y = 0; y < h; y++) {
    const fy = (y / h) * (rows - 1),
      j = Math.floor(fy),
      v = fy - j,
      sy = (y / h - 0.47) * 1.87
    for (let x = 0; x < w; x++) {
      const fx = (x / w) * (cols - 1),
        i = Math.floor(fx),
        u = fx - i,
        sx = (x / w - 0.46) * 1.77,
        k = j * cols + i
      const cloud =
        (noise[k] * (1 - u) + noise[k + 1] * u) * (1 - v) +
        (noise[k + cols] * (1 - u) + noise[k + cols + 1] * u) * v
      salt = (Math.imul(salt, 1664525) + 1013904223) | 0
      const grain = (salt >>> 27) * 0.13 - 2
      const l = 201 + 10.5 * (1 - sx * sx - sy * sy) + 3.8 * cloud + grain
      const p = (y * w + x) * 4
      data[p] = l - 2.2
      data[p + 1] = l + 1.35
      data[p + 2] = l - 0.85 + sy * 1.4
      data[p + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
}

function dust(ctx, x, y, r, alpha) {
  const g = ctx.createRadialGradient(x - r * 0.12, y - r * 0.19, r * 0.05, x, y, r * 1.45)
  g.addColorStop(0, 'rgba(72,65,45,' + alpha + ')')
  g.addColorStop(0.44, 'rgba(96,94,68,' + alpha * 0.85 + ')')
  g.addColorStop(0.67, 'rgba(86,87,69,' + alpha * 0.79 + ')')
  g.addColorStop(0.85, 'rgba(244,242,218,' + alpha * 0.85 + ')')
  g.addColorStop(1, 'rgba(223,225,206,0)')
  ctx.fillStyle = g
  ctx.fillRect(x - r * 1.5, y - r * 1.5, r * 3, r * 3)
}

function diatom(ctx, x, y, half, angle, rng, alpha = 1, width) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.globalAlpha = alpha
  const w = width ?? half * (0.12 + rng() * 0.13),
    chipped = rng() * 0.15 * half
  const shell = new Path2D()
  shell.moveTo(-half, 0)
  shell.bezierCurveTo(-half * 0.55, -w, half * 0.42, -w * 1.08, half, 0)
  shell.bezierCurveTo(half * 0.58, w * 0.68, -half * 0.46, w, -half, 0)
  ctx.strokeStyle = 'rgba(234,238,220,.88)'
  ctx.lineWidth = 1.42
  ctx.stroke(shell)
  ctx.fillStyle = 'rgba(167,150,94,.21)'
  ctx.fill(shell)
  ctx.strokeStyle = 'rgba(75,78,64,.58)'
  ctx.lineWidth = 0.59
  ctx.stroke(shell)
  ctx.save()
  ctx.clip(shell)
  ctx.fillStyle = 'rgba(146,119,52,.53)'
  for (let k = 0; k < 2; k++) {
    ctx.beginPath()
    ellipse(
      ctx,
      (k - 0.5) * half * 0.66 + chipped,
      w * (rng() - 0.5) * 0.25,
      half * (0.13 + 0.18 * rng()),
      w * 0.44,
      (rng() - 0.5) * 0.14,
    )
    ctx.fill()
  }
  ctx.beginPath()
  for (let s = -0.87; s < 0.9; s += 1.45 / half) {
    const r = w * (1 - s * s)
    ctx.moveTo(s * half - r * 0.11, -r)
    ctx.quadraticCurveTo(s * half + r * 0.18, 0, s * half, r)
  }
  ctx.strokeStyle = 'rgba(83,83,60,.37)'
  ctx.lineWidth = 0.37
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(-half * 0.9, 0)
  ctx.quadraticCurveTo(0, w * 0.18, half * 0.91, -w * 0.03)
  ctx.strokeStyle = 'rgba(229,227,192,.8)'
  ctx.lineWidth = 0.55
  ctx.stroke()
  ctx.restore()
  ctx.restore()
}

function floc(ctx, x, y, size, rng) {
  const islands = 5 + Math.floor(rng() * 8)
  for (let i = 0; i < islands; i++) {
    const px = x + (rng() - rng()) * size,
      py = y + (rng() - rng()) * size * 0.58
    const radius = size * (0.04 + 0.27 * rng() ** 2)
    const tint = rng()
    for (let j = 0; j < 38; j++) {
      const a = rng() * TAU,
        d = radius * Math.sqrt(rng()),
        r = 0.25 + rng() ** 2 * radius * 0.45
      ctx.beginPath()
      ellipse(ctx, px + Math.cos(a) * d, py + Math.sin(a) * d, r * 1.4, r, a)
      ctx.fillStyle = tint > 0.55 ? 'rgba(83,83,37,.24)' : 'rgba(120,87,42,.25)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(91,75,41,.21)'
      ctx.lineWidth = 0.39
      ctx.stroke()
    }
  }
}

function algalStrand(ctx, s, rng) {
  ctx.save()
  ctx.translate(s.x, s.y)
  ctx.rotate(s.angle)
  const count = s.cells,
    width = s.width,
    length = s.length
  const radius = (t) => width * (0.92 + 0.08 * Math.sin(t * 11 + s.phase))
  const membrane = new Path2D(),
    samples = Math.max(8, count * 3)
  for (let k = 0; k <= samples; k++) {
    const t = k / samples,
      x = (t - 0.5) * length,
      y = strandBend(s, t) - radius(t)
    if (k) membrane.lineTo(x, y)
    else membrane.moveTo(x, y)
  }
  for (let k = samples; k >= 0; k--) {
    const t = k / samples
    membrane.lineTo((t - 0.5) * length, strandBend(s, t) + radius(t))
  }
  membrane.closePath()
  ctx.strokeStyle = 'rgba(243,241,212,.83)'
  ctx.lineWidth = 1.7
  ctx.stroke(membrane)
  ctx.fillStyle = 'rgba(160,167,98,.27)'
  ctx.fill(membrane)
  ctx.strokeStyle = 'rgba(71,87,52,.66)'
  ctx.lineWidth = 0.75
  ctx.stroke(membrane)
  ctx.clip(membrane)

  // Bundle the fine marks into paths so a field-spanning strand is still
  // drawn with a handful of canvas calls. Cross walls enclose each coil.
  const ribbons = [new Path2D(), new Path2D()],
    grains = [new Path2D(), new Path2D()],
    walls = new Path2D()
  for (let i = 0; i < count; i++) {
    const phase = i * 0.43 + rng() * 0.4
    for (let layer = 0; layer < 2; layer++) {
      const ribbon = ribbons[layer]
      for (let k = 0; k <= 20; k++) {
        const f = k / 20,
          t = (i + f) / count
        const x = (t - 0.5) * length
        const y = strandBend(s, t) + radius(t) * 0.72 * Math.sin(f * TAU * s.turns + layer * Math.PI + phase)
        if (k) ribbon.lineTo(x, y)
        else ribbon.moveTo(x, y)
      }
    }
    for (let k = 0; k < 8 + width * 9; k++) {
      const f = rng(),
        t = (i + f) / count
      const y =
        strandBend(s, t) + radius(t) * (0.73 * Math.sin(f * TAU * s.turns + phase) + (rng() - 0.5) * 0.63)
      const grain = 0.2 + rng() ** 2 * 0.94
      ellipse(grains[Number(rng() < 0.55)], (t - 0.5) * length, y, grain * (1 + rng()), grain, rng() * TAU)
    }
    const t = i / count,
      x = (t - 0.5) * length,
      y = strandBend(s, t)
    walls.moveTo(x, y - radius(t))
    walls.quadraticCurveTo(x + 0.8, y, x - 0.2, y + radius(t))
  }
  ctx.strokeStyle = 'rgba(128,143,66,.44)'
  ctx.lineWidth = width * 0.53
  ctx.stroke(ribbons[0])
  ctx.strokeStyle = 'rgba(88,110,45,.66)'
  ctx.lineWidth = width * 0.65
  ctx.stroke(ribbons[1])
  ctx.fillStyle = 'rgba(204,199,103,.64)'
  ctx.fill(grains[0])
  ctx.fillStyle = 'rgba(54,75,26,.54)'
  ctx.fill(grains[1])
  ctx.strokeStyle = 'rgba(72,81,53,.65)'
  ctx.lineWidth = 0.72
  ctx.stroke(walls)
  ctx.restore()
}

function branchingAlga(ctx, g, rng) {
  const tissue = new Path2D(),
    grains = [new Path2D(), new Path2D()]
  for (const s of g.spans) {
    const { x, y, dx, dy, length, width, tipWidth } = s
    const co = dx / length,
      si = dy / length,
      ex = x + dx,
      ey = y + dy
    tissue.moveTo(x + si * width, y - co * width)
    tissue.quadraticCurveTo(
      x + dx * 0.46 + si * width * 1.1,
      y + dy * 0.46 - co * width * 1.1,
      ex + si * tipWidth,
      ey - co * tipWidth,
    )
    tissue.lineTo(ex - si * tipWidth, ey + co * tipWidth)
    tissue.quadraticCurveTo(
      x + dx * 0.46 - si * width * 1.08,
      y + dy * 0.46 + co * width * 1.08,
      x - si * width,
      y + co * width,
    )
    tissue.closePath()
    for (let j = 0; j < 6 + length * width * 0.36; j++) {
      const t = rng(),
        breadth = width + (tipWidth - width) * t,
        py = (rng() - 0.5) * 2 * breadth
      const size = Math.min(
        0.29 + rng() * width * 0.37,
        0.75 * Math.min(t * length, (1 - t) * length, breadth - Math.abs(py)),
      )
      const path = grains[Number(rng() > 0.34)],
        angle = s.angle + rng() * TAU
      if (size > 0.08)
        ellipse(path, x + dx * t - si * py, y + dy * t + co * py, size * 1.3, size * 0.72, angle)
    }
  }
  ctx.fillStyle = 'rgba(132,146,65,.34)'
  ctx.fill(tissue)
  ctx.lineWidth = 1.12
  ctx.strokeStyle = 'rgba(237,238,209,.84)'
  ctx.stroke(tissue)
  ctx.lineWidth = 0.61
  ctx.strokeStyle = 'rgba(73,94,48,.75)'
  ctx.stroke(tissue)
  ctx.fillStyle = 'rgba(187,177,73,.56)'
  ctx.fill(grains[0])
  ctx.fillStyle = 'rgba(73,107,42,.57)'
  ctx.fill(grains[1])
}

function leafFragment(ctx, g, rng) {
  // Cross walls share vertices. Place chloroplasts inside their own cell,
  // where they can be painted together without a separate clip for every wall.
  const tissue = [new Path2D(), new Path2D()],
    grains = [new Path2D(), new Path2D()]
  for (const pts of g.cells) {
    const dead = Number(rng() < 0.17),
      wall = tissue[dead]
    wall.moveTo(pts[0].x, pts[0].y)
    for (let i = 1; i < 4; i++) wall.lineTo(pts[i].x, pts[i].y)
    wall.closePath()
    const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4
    const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4
    const inradius = Math.min(
      ...pts.map((a, i) => {
        const b = pts[(i + 1) % 4],
          dx = b.x - a.x,
          dy = b.y - a.y
        return Math.abs(dx * (cy - a.y) - dy * (cx - a.x)) / Math.hypot(dx, dy)
      }),
    )
    for (let k = 0; k < (dead ? 4 : 18); k++) {
      const edge = Math.floor(rng() * 4),
        a = pts[edge],
        b = pts[(edge + 1) % 4]
      const t = rng(),
        inset = 0.18 + rng() * 0.37
      const px = (a.x + (b.x - a.x) * t) * (1 - inset) + cx * inset
      const py = (a.y + (b.y - a.y) * t) * (1 - inset) + cy * inset
      const size = Math.min(0.42 + rng() * 0.77, (inradius * inset) / 1.45)
      ellipse(grains[dead], px, py, size * 1.45, size * 0.81, rng() * TAU)
    }
  }
  ctx.fillStyle = 'rgba(138,156,74,.21)'
  ctx.fill(tissue[0])
  ctx.fillStyle = 'rgba(168,138,78,.21)'
  ctx.fill(tissue[1])
  const walls = new Path2D(tissue[0])
  walls.addPath(tissue[1])
  ctx.lineWidth = 1.41
  ctx.strokeStyle = 'rgba(227,231,202,.86)'
  ctx.stroke(walls)
  ctx.lineWidth = 0.62
  ctx.strokeStyle = 'rgba(81,100,58,.68)'
  ctx.stroke(walls)
  ctx.fillStyle = 'rgba(80,115,43,.69)'
  ctx.fill(grains[0])
  ctx.fillStyle = 'rgba(145,114,56,.55)'
  ctx.fill(grains[1])
}

function greenColony(ctx, colony, rng) {
  const { x, y, radius, aspect, angle, cells } = colony
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.beginPath()
  ellipse(ctx, 0, 0, radius * 1.04, radius * aspect)
  ctx.fillStyle = 'rgba(172,181,134,.11)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(123,139,112,.39)'
  ctx.lineWidth = 0.45
  ctx.stroke()
  const outlines = new Path2D(),
    grains = new Path2D()
  for (let i = 0; i < cells; i++) {
    const a = i * 2.39996 + ((rng() - 0.5) * 0.65) / Math.sqrt(i + 1)
    const d = radius * Math.sqrt((i + 0.35) / cells) * 0.89
    const px = d * Math.cos(a),
      py = d * Math.sin(a) * aspect
    const s = radius * Math.sqrt(aspect / cells) * (0.74 + rng() * 0.33)
    ellipse(outlines, px, py, s, s * 0.88, a)
    for (let k = 0; k < 5; k++) {
      const q = rng() * TAU,
        len = rng() * s * 0.66
      ellipse(grains, px + Math.cos(q) * len, py + Math.sin(q) * len, s * 0.31, s * 0.21, q)
    }
  }
  ctx.fillStyle = 'rgba(109,145,57,.53)'
  ctx.fill(outlines)
  ctx.lineWidth = 0.49
  ctx.strokeStyle = 'rgba(69,96,44,.7)'
  ctx.stroke(outlines)
  ctx.fillStyle = 'rgba(72,112,39,.67)'
  ctx.fill(grains)
  ctx.restore()
}

function drawBed(ctx, b, x, y) {
  const rng = randomStream(b.seed ^ 0x68754a1),
    g = b.shape
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(b.angle)
  if (g.strands) {
    for (const s of g.strands) algalStrand(ctx, s, rng)
    for (const d of g.debris) floc(ctx, d.x, d.y, d.size, rng)
  } else if (b.kind === 'branch') branchingAlga(ctx, g, rng)
  else if (g.cells) leafFragment(ctx, g, rng)
  else if (g.colonies) {
    for (const colony of g.colonies) greenColony(ctx, colony, rng)
  } else {
    if (g.flocSize) floc(ctx, 0, 0, g.flocSize, rng)
    for (const shell of g.shells)
      diatom(ctx, shell.x, shell.y, shell.half, shell.angle, rng, g.flocSize ? 0.74 : 0.85, shell.width)
  }
  ctx.restore()
}

function drawSubstrate(ctx, pond) {
  const w = pond.width,
    h = pond.height,
    rng = randomStream(pond.seed ^ 0x54e191)
  illumination(ctx, pond, rng)
  for (let i = 0; i < 345; i++)
    dust(ctx, rng() * w, rng() * h, 0.5 + rng() ** 3 * 4, 0.035 + rng() ** 2 * 0.25)
  for (let i = 0; i < 17; i++) {
    const x = rng() * w,
      y = rng() * h
    floc(ctx, x, y, 3 + rng() ** 1.9 * 12, rng)
    if (i % 3 === 0) diatom(ctx, x + 6, y - 3, 2 + rng() * 6, rng() * TAU, rng, 0.54)
  }
  for (const b of pond.beds)
    if (!b.loose) bedImages(b, w, h, 0, 0, w, h, (x, y) => drawBed(ctx, b, x, y))
}

function appendages(ctx, c, x, y, pond) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(c.angle)
  ctx.lineCap = 'round'
  if (c.feet) {
    // Short, paired recurved claws at the distal end of each lobopod.
    for (let i = 0; i < 8; i++) {
      const foot = c.feet[i],
        tip = c.nodes[foot.tip],
        shin = c.nodes[foot.tip - 1]
      const heading = Math.atan2(tip.y - shin.y, tip.x - shin.x),
        len = c.length * 0.039
      ctx.save()
      ctx.translate(tip.x, tip.y)
      ctx.rotate(heading)
      for (const side of [-1, 1]) {
        const y0 = side * tip.r * 0.52,
          y1 = side * tip.r * 0.76
        ctx.beginPath()
        ctx.moveTo(0, y0 - tip.r * 0.22)
        ctx.bezierCurveTo(
          len * 0.4,
          y1 - tip.r * 0.26,
          len * 1.06,
          y1 + side * tip.r * 0.27,
          len * 0.89,
          y1 + side * tip.r * 1.24,
        )
        ctx.quadraticCurveTo(len * 0.72, y1 + side * tip.r * 0.33, len * 0.34, y1)
        ctx.lineTo(len * 0.55, y1 + side * tip.r * 0.83)
        ctx.quadraticCurveTo(len * 0.28, y1 + side * tip.r * 0.19, 0, y0 + tip.r * 0.26)
        ctx.fillStyle = 'rgba(170,155,113,.44)'
        ctx.fill()
        ctx.strokeStyle = 'rgba(68,65,53,.73)'
        ctx.lineWidth = 0.52
        ctx.stroke()
      }
      ctx.restore()
    }
  }
  if (c.plan.flag) {
    ctx.beginPath()
    for (let i = 0; i < c.tail.length; i++) {
      const n = c.tail[i]
      if (i) ctx.lineTo(n.x, n.y)
      else ctx.moveTo(n.x, n.y)
    }
    ctx.strokeStyle = 'rgba(238,238,219,.75)'
    ctx.lineWidth = 1.05
    ctx.stroke()
    ctx.strokeStyle = 'rgba(83,85,76,.64)'
    ctx.lineWidth = 0.45
    ctx.stroke()
  }
  if (c.plan.slipper) {
    ctx.beginPath()
    for (let i = 1; i < SPINE - 1; i++) {
      const a = c.nodes[i - 1],
        b = c.nodes[i],
        dx = b.x - a.x,
        dy = b.y - a.y,
        d = Math.hypot(dx, dy) || 1
      const hairs = 1 + Math.round(3 * c.plan.fringe)
      for (let j = 0; j < hairs; j++) {
        const t = j / hairs,
          xx = a.x + dx * t,
          yy = a.y + dy * t,
          r = a.r + (b.r - a.r) * t
        const beat = Math.sin(c.gait * 2.4 - i * 1.2 - j * 0.57),
          len = (0.88 + c.genes.cilia * 2.7) * (0.5 + 0.5 * c.plan.fringe)
        for (const side of [-1, 1]) {
          const nx = (-dy / d) * side,
            ny = (dx / d) * side,
            px = xx + nx * r,
            py = yy + ny * r
          ctx.moveTo(px, py)
          ctx.quadraticCurveTo(
            px + nx * len * 0.67,
            py + ny * len * 0.67,
            px + nx * len + (dx / d) * len * (0.4 + 0.5 * beat),
            py + ny * len + (dy / d) * len * (0.4 + 0.5 * beat),
          )
        }
      }
    }
    ctx.lineWidth = 0.38
    ctx.strokeStyle = 'rgba(69,83,69,.6)'
    ctx.stroke()
  }
  if (c.stalk) {
    const wx = offset(c.stalk.x - c.x, pond.width),
      wy = offset(c.stalk.y - c.y, pond.height)
    const ax = wx * c.cos + wy * c.sin,
      ay = wy * c.cos - wx * c.sin,
      base = c.nodes[SPINE - 1]
    const dx = base.x - ax,
      dy = base.y - ay,
      d = Math.max(0.1, Math.hypot(dx, dy))
    ctx.beginPath()
    for (let i = 0; i <= 32; i++) {
      const u = i / 32,
        coil =
          Math.sin(u * Math.PI) *
          (c.stalk.contract * 2.5 * Math.sin(u * 31) + 0.8 * Math.sin(u * 4 + c.phase))
      const px = ax + dx * u - (dy / d) * coil,
        py = ay + dy * u + (dx / d) * coil
      if (i) ctx.lineTo(px, py)
      else ctx.moveTo(px, py)
    }
    ctx.strokeStyle = 'rgba(230,231,207,.8)'
    ctx.lineWidth = 1.7
    ctx.stroke()
    ctx.strokeStyle = 'rgba(80,89,65,.61)'
    ctx.lineWidth = 0.69
    ctx.stroke()
    const head = c.nodes[0]
    ctx.beginPath()
    for (let i = 0; i <= 24; i++) {
      const a = -1.19 + (i / 24) * 2.38,
        co = Math.cos(a),
        si = Math.sin(a)
      const len = (1.8 + 2 * c.genes.cilia) * (1 - 0.82 * c.stalk.contract),
        beat = 0.63 * Math.sin(c.gait * 2.4 - i * 0.63)
      const px = head.x + co * head.r,
        py = head.y + si * head.r
      ctx.moveTo(px, py)
      ctx.quadraticCurveTo(
        px + co * len * 0.7,
        py + si * len * 0.7,
        px + co * len - si * beat,
        py + si * len + co * beat,
      )
    }
    ctx.strokeStyle = 'rgba(82,88,74,.65)'
    ctx.lineWidth = 0.39
    ctx.stroke()
  }
  ctx.restore()
}

const grainPatterns = new WeakMap()
function grainsFor(c) {
  const source = c.source || c
  let groups = grainPatterns.get(source)
  if (groups) return groups
  groups = [[], []]
  const rng = randomStream(c.pattern),
    count = Math.min(550, Math.round(c.area * 0.115))
  for (let j = 0; j < count; j++) {
    const axial = rng() * (SPINE - 1),
      i = Math.floor(axial),
      v = (rng() - 0.5) * 1.9
    const grain = { i, t: axial - i, v, r: 0.2 + rng() ** 2 * 1.12, angle: rng() * 3 }
    groups[Math.abs(v) < 0.43 && rng() > 0.43 ? 1 : 0].push(grain)
  }
  grainPatterns.set(source, groups)
  return groups
}

// The same deforming capsule hull is used when WebGL is unavailable.
function drawTissue2D(ctx, c, x, y) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(c.angle)
  const hull = new Path2D()
  let perimeter
  if (c.membrane) {
    perimeter = c.membrane.sectors.map((s, i) => {
      const n = c.nodes[i + 1]
      return { x: n.x + s.dx * n.r, y: n.y + s.dy * n.r }
    })
    const count = perimeter.length
    hull.moveTo(perimeter[0].x, perimeter[0].y)
    for (let i = 0; i < count; i++) {
      const a = perimeter[(i + count - 1) % count],
        b = perimeter[i],
        c = perimeter[(i + 1) % count],
        d = perimeter[(i + 2) % count]
      hull.bezierCurveTo(
        b.x + (c.x - a.x) / 6,
        b.y + (c.y - a.y) / 6,
        c.x - (d.x - b.x) / 6,
        c.y - (d.y - b.y) / 6,
        c.x,
        c.y,
      )
    }
    hull.closePath()
  } else
    for (let i = 1; i < c.nodeCount; i++) {
      const b = c.nodes[i],
        a = c.nodes[b.parent],
        dx = b.x - a.x,
        dy = b.y - a.y,
        d = Math.hypot(dx, dy) || 1,
        nx = -dy / d,
        ny = dx / d
      for (const n of [a, b]) {
        hull.moveTo(n.x + n.r, n.y)
        hull.arc(n.x, n.y, n.r, 0, TAU)
      }
      hull.moveTo(a.x - nx * a.r, a.y - ny * a.r)
      hull.lineTo(b.x - nx * b.r, b.y - ny * b.r)
      hull.lineTo(b.x + nx * b.r, b.y + ny * b.r)
      hull.lineTo(a.x + nx * a.r, a.y + ny * a.r)
      hull.closePath()
    }
  ctx.save()
  ctx.clip(hull)
  const tone = ctx.createLinearGradient(0, -c.width * 0.53, 0, c.width * 0.56)
  tone.addColorStop(0, 'rgba(241,240,218,.66)')
  tone.addColorStop(0.28, 'rgba(112,116,89,.29)')
  tone.addColorStop(0.72, 'rgba(139,131,104,.46)')
  tone.addColorStop(1, 'rgba(71,81,69,.57)')
  ctx.fillStyle = tone
  ctx.fillRect(-c.length, -c.length, c.length * 2, c.length * 2)
  const groups = grainsFor(c)
  for (let k = 0; k < groups.length; k++) {
    ctx.beginPath()
    for (const p of groups[k]) {
      if (perimeter) {
        const pos = ((p.i + p.t) / (SPINE - 1)) * perimeter.length,
          i = Math.floor(pos),
          f = pos - i
        const a = perimeter[i],
          b = perimeter[(i + 1) % perimeter.length],
          r = Math.sqrt((p.v / 0.95 + 1) * 0.5)
        ellipse(ctx, (a.x + (b.x - a.x) * f) * r, (a.y + (b.y - a.y) * f) * r, p.r * 1.25, p.r * 0.8, p.angle)
        continue
      }
      const a = c.nodes[p.i],
        b = c.nodes[p.i + 1],
        width = a.r + (b.r - a.r) * p.t
      ellipse(
        ctx,
        a.x + (b.x - a.x) * p.t,
        a.y + (b.y - a.y) * p.t + p.v * width,
        p.r * 1.25,
        p.r * 0.8,
        p.angle,
      )
    }
    ctx.fillStyle = k
      ? c.genes.light > 0.55
        ? 'rgba(97,109,45,.67)'
        : 'rgba(139,107,59,.62)'
      : 'rgba(117,116,96,.33)'
    ctx.fill()
  }
  if (c.membrane)
    for (const g of c.membrane.grains) {
      ctx.beginPath()
      ellipse(ctx, g.x, g.y, g.radius * 1.06, g.radius * 0.94)
      ctx.fillStyle = g.tint < -0.28 ? 'rgba(219,224,207,.50)' : 'rgba(114,108,64,.64)'
      ctx.fill()
      ctx.lineWidth = 0.45
      ctx.strokeStyle = 'rgba(78,83,65,.44)'
      ctx.stroke()
    }
  if (c.plan.bear) {
    const mouth = c.nodes[0],
      bulb = c.nodes[2]
    ctx.beginPath()
    ctx.moveTo(mouth.x + mouth.r, mouth.y)
    ctx.lineTo(bulb.x, bulb.y)
    ctx.strokeStyle = 'rgba(88,84,65,.59)'
    ctx.lineWidth = 0.9
    ctx.stroke()
    ctx.beginPath()
    ellipse(ctx, bulb.x, bulb.y, c.length * 0.046, c.width * 0.087)
    ctx.strokeStyle = 'rgba(116,106,79,.66)'
    ctx.stroke()
  }
  ctx.restore()
  ctx.restore()
}

const looseArtwork = new WeakMap()
function drawLooseBed(ctx, b, x, y) {
  const source = b.source || b
  let cached = looseArtwork.get(source)
  if (!cached) {
    const { left, right, top, bottom } = b.shape,
      ratio = 2.5
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil((right - left) * ratio)
    canvas.height = Math.ceil((bottom - top) * ratio)
    const local = canvas.getContext('2d')
    local.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio)
    drawBed(local, { ...b, angle: 0 }, 0, 0)
    cached = { canvas, left, top, width: canvas.width / ratio, height: canvas.height / ratio }
    looseArtwork.set(source, cached)
  }
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(b.angle)
  ctx.drawImage(cached.canvas, cached.left, cached.top, cached.width, cached.height)
  ctx.restore()
}

function drawSuspension2D(ctx, pond) {
  if (pond.microbes)
    for (let plane = 0; plane < 3; plane++) {
      ctx.beginPath()
      for (const b of pond.microbes.agents) {
        if (Math.min(2, Math.floor(b.depth * 3)) !== plane) continue
        const r = Math.sqrt(b.value) * 0.65
        ellipse(ctx, b.x, b.y, r * b.aspect, r, b.angle)
      }
      ctx.fillStyle = ['rgba(111,114,93,.22)', 'rgba(89,94,72,.37)', 'rgba(70,79,65,.50)'][plane]
      ctx.fill()
      ctx.lineWidth = 0.32
      ctx.strokeStyle = 'rgba(235,237,219,.56)'
      ctx.stroke()
    }
  for (const f of pond.silt) {
    ctx.beginPath()
    ellipse(ctx, f.x, f.y, f.r * (1.2 + 0.7 * f.depth), f.r * 0.72, f.angle)
    ctx.fillStyle = 'rgba(88,91,74,' + (0.11 + f.depth * 0.37) + ')'
    ctx.fill()
    if (f.r > 0.9) {
      ctx.strokeStyle = 'rgba(240,237,217,.6)'
      ctx.lineWidth = 0.52
      ctx.stroke()
    }
  }
  for (const f of pond.food) {
    if (f.resting) {
      const size = 1.1 + Math.sqrt(f.value) * 0.65
      ctx.beginPath()
      ellipse(ctx, f.x, f.y, size * 1.16, size * 0.87, f.angle)
      ctx.fillStyle = 'rgba(165,153,112,.18)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(101,107,82,.55)'
      ctx.lineWidth = 0.58
      ctx.stroke()
      ctx.beginPath()
      ellipse(ctx, f.x, f.y, size * 0.71, size * 0.42, f.angle + 0.22)
      ctx.fillStyle = 'rgba(113,125,80,.44)'
      ctx.fill()
      continue
    }
    const s = 0.5 + Math.sqrt(f.value) * 0.64
    ctx.beginPath()
    ellipse(ctx, f.x, f.y, s * 1.18, s * 0.69, f.angle)
    ctx.fillStyle = f.detritus
      ? 'rgba(120,92,53,.73)'
      : 'rgba(' + Math.round(105 + 35 * f.chemistry) + ',124,66,.7)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(219,226,190,.72)'
    ctx.lineWidth = 0.43
    ctx.stroke()
  }
}

function drawSlide(ctx, pond, gpu) {
  const w = pond.width,
    h = pond.height
  ctx.clearRect(0, 0, w, h)
  for (const b of pond.beds)
    if (b.loose) bedImages(b, w, h, 0, 0, w, h, (x, y) => drawLooseBed(ctx, b, x, y))
  if (!gpu) drawSuspension2D(ctx, pond)
  if (!gpu)
    for (const c of pond.remnants) {
      ctx.save()
      ctx.globalAlpha = c.fade
      aroundEdges(c.x, c.y, c.bound + 3, w, h, (x, y) => drawTissue2D(ctx, c, x, y), c.entry?.axis)
      ctx.restore()
    }
  for (const c of pond.cells)
    aroundEdges(
      c.x,
      c.y,
      Math.max(c.bound + c.length * 1.55 * c.plan.flag, c.stalk ? c.stalk.length + c.length : 0),
      w,
      h,
      (x, y) => {
        appendages(ctx, c, x, y, pond)
        if (!gpu) drawTissue2D(ctx, c, x, y)
      },
      c.entry?.axis,
    )
}
