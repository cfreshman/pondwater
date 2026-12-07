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

function diatom(ctx, x, y, half, angle, rng, alpha = 1) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.globalAlpha = alpha
  const w = half * (0.12 + rng() * 0.13),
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

function algalStrand(ctx, length, width, rng) {
  const phase = rng() * TAU,
    period = 1.5 + rng() * 2.7,
    bow = (0.026 + rng() * 0.062) * length
  const bend = (t) => bow * (Math.sin(t * period + phase) + 0.21 * Math.sin(6 * t + phase * 0.7))
  const count = Math.max(5, Math.round(length / (width * (2.8 + rng() * 1.9))))
  const point = (t) => ({ x: (t - 0.5) * length, y: bend(t) })
  const radius = (t) => width * (0.92 + 0.08 * Math.sin(t * 11 + phase))
  const membrane = new Path2D()
  for (let k = 0; k <= count * 3; k++) {
    const t = k / (count * 3),
      p = point(t)
    if (!k) membrane.moveTo(p.x, p.y - radius(t))
    else membrane.lineTo(p.x, p.y - radius(t))
  }
  for (let k = count * 3; k >= 0; k--) {
    const t = k / (count * 3),
      p = point(t)
    membrane.lineTo(p.x, p.y + radius(t))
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
  ctx.save()
  ctx.clip(membrane)
  // Helical chloroplasts pass alternately in front of and behind each cross wall.
  for (let i = 0; i < count; i++) {
    const phaseIn = rng() * 0.4
    for (let layer = 0; layer < 2; layer++) {
      ctx.beginPath()
      for (let k = 0; k <= 22; k++) {
        const f = k / 22,
          t = (i + f) / count,
          p = point(t)
        const yy = p.y + radius(t) * 0.72 * Math.sin(f * TAU + i * 0.43 + layer * Math.PI + phaseIn)
        if (!k) ctx.moveTo(p.x, yy)
        else ctx.lineTo(p.x, yy)
      }
      ctx.strokeStyle = layer ? 'rgba(88,110,45,.66)' : 'rgba(128,143,66,.44)'
      ctx.lineWidth = width * (0.53 + layer * 0.12)
      ctx.stroke()
    }
    for (let k = 0; k < Math.ceil(9 + width * 11); k++) {
      const f = rng(),
        t = (i + f) / count,
        p = point(t)
      const yy = p.y + radius(t) * (0.73 * Math.sin(f * TAU + i * 0.43 + phaseIn) + (rng() - 0.5) * 0.63)
      const s = 0.2 + rng() * 0.49
      ctx.beginPath()
      ellipse(ctx, p.x, yy, s * (1 + rng()), s, rng() * TAU)
      ctx.fillStyle = rng() < 0.55 ? 'rgba(54,75,26,.54)' : 'rgba(204,199,103,.64)'
      ctx.fill()
    }
    const t = i / count,
      p = point(t)
    ctx.beginPath()
    ctx.moveTo(p.x, p.y - radius(t))
    ctx.quadraticCurveTo(p.x + 0.8, p.y, p.x - 0.2, p.y + radius(t))
    ctx.strokeStyle = 'rgba(72,81,53,.65)'
    ctx.lineWidth = 0.72
    ctx.stroke()
  }
  ctx.restore()
}

function branchingAlga(ctx, extent, rng) {
  // Each daughter filament grows from a cross wall of the parent.
  function shoot(x, y, angle, radius, count, depth) {
    for (let i = 0; i < count; i++) {
      const length = radius * (3.4 + rng() * 2.4),
        next = radius * (0.94 + rng() * 0.06)
      angle += (rng() - 0.49) * 0.22
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angle)
      const cell = new Path2D()
      cell.moveTo(0, -radius)
      cell.quadraticCurveTo(length * 0.46, -radius * 1.15, length, -next)
      cell.lineTo(length, next)
      cell.quadraticCurveTo(length * 0.46, radius * 1.11, 0, radius)
      cell.closePath()
      ctx.fillStyle = 'rgba(132,146,65,.34)'
      ctx.fill(cell)
      ctx.lineWidth = 1.12
      ctx.strokeStyle = 'rgba(237,238,209,.84)'
      ctx.stroke(cell)
      ctx.lineWidth = 0.61
      ctx.strokeStyle = 'rgba(73,94,48,.75)'
      ctx.stroke(cell)
      ctx.clip(cell)
      for (let j = 0; j < 17 + radius * 4; j++) {
        const px = rng() * length,
          py = (rng() - 0.5) * 2 * radius,
          sz = 0.29 + rng() * radius * 0.37
        ctx.beginPath()
        ellipse(ctx, px, py, sz * 1.3, sz * 0.72, rng() * TAU)
        ctx.fillStyle = rng() > 0.34 ? 'rgba(73,107,42,.57)' : 'rgba(187,177,73,.56)'
        ctx.fill()
      }
      ctx.restore()
      x += length * Math.cos(angle)
      y += length * Math.sin(angle)
      radius = next
      if (depth && i > 0 && i < count - 2 && i % 3 === 1)
        shoot(
          x,
          y,
          angle + (i % 2 ? -1 : 1) * (0.45 + rng() * 0.68),
          radius * 0.65,
          3 + Math.floor(rng() * 3),
          depth - 1,
        )
    }
  }
  shoot(-extent * 0.48, 0, (rng() - 0.5) * 0.16, extent / 41, 10, 1)
}

function leafFragment(ctx, extent, rng) {
  // A torn lamina: adjacent cells share vertices, with chloroplasts against
  // their walls and occasional empty cells along the broken edge.
  const rows = 4,
    cols = 7,
    width = extent / cols,
    height = width * (0.46 + 0.19 * rng())
  const grid = Array.from({ length: rows + 1 }, (_, j) =>
    Array.from({ length: cols + 1 }, (_, i) => ({
      x: (i - cols / 2 + (rng() - 0.5) * 0.4 + 0.19 * j) * width,
      y: (j - rows / 2 + (rng() - 0.5) * 0.28 + 0.17 * Math.sin(i * 0.76)) * height,
    })),
  )
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      if ((j === 0 || j === rows - 1) && (i === 0 || i === cols - 1 || rng() < 0.22)) continue
      const pts = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]
      const cell = new Path2D()
      cell.moveTo(pts[0].x, pts[0].y)
      for (const p of pts.slice(1)) cell.lineTo(p.x, p.y)
      cell.closePath()
      const dead = rng() < 0.17
      ctx.fillStyle = dead ? 'rgba(168,138,78,.21)' : 'rgba(138,156,74,.21)'
      ctx.fill(cell)
      ctx.lineWidth = 1.41
      ctx.strokeStyle = 'rgba(227,231,202,.86)'
      ctx.stroke(cell)
      ctx.lineWidth = 0.62
      ctx.strokeStyle = 'rgba(81,100,58,.68)'
      ctx.stroke(cell)
      ctx.save()
      ctx.clip(cell)
      const cx = pts.reduce((s, p) => s + p.x, 0) * 0.25,
        cy = pts.reduce((s, p) => s + p.y, 0) * 0.25
      for (let k = 0; k < (dead ? 4 : 18); k++) {
        const edge = Math.floor(rng() * 4),
          a = pts[edge],
          b = pts[(edge + 1) % 4],
          t = rng(),
          inset = 0.11 + rng() * 0.33
        const px = (a.x + (b.x - a.x) * t) * (1 - inset) + cx * inset,
          py = (a.y + (b.y - a.y) * t) * (1 - inset) + cy * inset
        const s = 0.42 + rng() * 0.77
        ctx.beginPath()
        ellipse(ctx, px, py, s * 1.45, s * 0.81, rng() * TAU)
        ctx.fillStyle = dead ? 'rgba(145,114,56,.55)' : 'rgba(80,115,43,.69)'
        ctx.fill()
        ctx.lineWidth = 0.28
        ctx.strokeStyle = 'rgba(178,188,105,.75)'
        ctx.stroke()
      }
      ctx.restore()
    }
}

function greenColony(ctx, x, y, radius, rng) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rng() * TAU)
  const cells = 10 + Math.floor(rng() * 12)
  ctx.beginPath()
  ellipse(ctx, 0, 0, radius * 1.06, radius * 0.83)
  ctx.fillStyle = 'rgba(172,181,134,.11)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(123,139,112,.39)'
  ctx.lineWidth = 0.45
  ctx.stroke()
  for (let i = 0; i < cells; i++) {
    const a = i * 2.39996,
      d = radius * Math.sqrt((i + 0.35) / cells) * 0.89
    const px = d * Math.cos(a),
      py = d * Math.sin(a) * 0.77,
      s = (radius / Math.sqrt(cells)) * (0.74 + rng() * 0.33)
    ctx.beginPath()
    ellipse(ctx, px, py, s, s * 0.88, a)
    ctx.fillStyle = 'rgba(109,145,57,.53)'
    ctx.fill()
    ctx.lineWidth = 0.49
    ctx.strokeStyle = 'rgba(69,96,44,.7)'
    ctx.stroke()
    for (let k = 0; k < 5; k++) {
      const q = rng() * TAU,
        len = rng() * s * 0.66
      ctx.beginPath()
      ellipse(ctx, px + Math.cos(q) * len, py + Math.sin(q) * len, s * 0.31, s * 0.21, q)
      ctx.fillStyle = 'rgba(72,112,39,.67)'
      ctx.fill()
    }
  }
  ctx.restore()
}

function drawBed(ctx, b, x, y) {
  const rng = randomStream(b.seed)
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(b.angle)
  if (b.kind === 'branch') branchingAlga(ctx, b.extent, rng)
  else if (b.kind === 'sheet') leafFragment(ctx, b.extent, rng)
  else if (b.kind === 'colonies') {
    for (let i = 0; i < 3; i++)
      greenColony(ctx, (i - 1) * b.extent * 0.3, (rng() - 0.5) * b.extent * 0.36, 5 + rng() * 6, rng)
  } else if (b.kind === 'fragment') {
    algalStrand(ctx, b.extent, 1.2 + rng() * 0.95, rng)
  } else if (b.kind === 'thread') {
    const radius = 2.8 + rng() * 3.6
    algalStrand(ctx, b.extent, radius, rng)
    if (rng() < 0.54) {
      ctx.save()
      ctx.translate(b.extent * 0.19, radius * 2.8)
      ctx.rotate((rng() - 0.5) * 0.54)
      algalStrand(ctx, b.extent * 0.59, radius * 0.46, rng)
      ctx.restore()
    }
    floc(ctx, (rng() - 0.5) * b.extent, 0, 12 + rng() * 12, rng)
  } else if (b.kind === 'floc') {
    floc(ctx, 0, 0, 15 + b.extent * 0.28, rng)
    for (let i = 0; i < 4; i++)
      diatom(
        ctx,
        (rng() - rng()) * b.extent * 0.45,
        (rng() - rng()) * 13,
        4 + rng() * 9,
        rng() * 3,
        rng,
        0.74,
      )
  } else {
    const angle = rng() * Math.PI
    for (let i = 0; i < 6; i++)
      diatom(
        ctx,
        (rng() - rng()) * b.extent * 0.44,
        (rng() - rng()) * 17,
        3 + rng() ** 1.4 * 12,
        angle + (rng() - 0.5) * 2,
        rng,
        0.65 + 0.3 * rng(),
      )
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
    if (!b.loose) aroundEdges(b.x, b.y, b.extent * 0.74, w, h, (x, y) => drawBed(ctx, b, x, y))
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
    const half = Math.max(34, b.extent * 0.96 + 7),
      ratio = 2.5
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = Math.ceil(2 * half * ratio)
    const local = canvas.getContext('2d')
    local.setTransform(ratio, 0, 0, ratio, half * ratio, half * ratio)
    drawBed(local, { ...b, angle: 0 }, 0, 0)
    cached = { canvas, half, size: canvas.width / ratio }
    looseArtwork.set(source, cached)
  }
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(b.angle)
  ctx.drawImage(cached.canvas, -cached.half, -cached.half, cached.size, cached.size)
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
    if (b.loose) aroundEdges(b.x, b.y, b.extent + 10, w, h, (x, y) => drawLooseBed(ctx, b, x, y))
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
