'use strict'

function slideCanvas() {
  return typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')
}

function ellipse(ctx, x, y, rx, ry, angle = 0) {
  ctx.moveTo(x + rx * Math.cos(angle), y + rx * Math.sin(angle))
  ctx.ellipse(x, y, rx, ry, angle, 0, TAU)
}

function aroundEdges(x, y, r, w, h, draw, enteringAxis, view) {
  function visit(px, py) {
    if (
      view &&
      (px + r < view.left ||
        py + r < view.top ||
        px - r > view.left + view.width ||
        py - r > view.top + view.height)
    )
      return
    draw(px, py)
  }
  visit(x, y)
  const ox = enteringAxis === 'x' ? 0 : x < r ? w : x > w - r ? -w : 0,
    oy = enteringAxis === 'y' ? 0 : y < r ? h : y > h - r ? -h : 0
  if (ox) visit(x + ox, y)
  if (oy) visit(x, y + oy)
  if (ox && oy) visit(x + ox, y + oy)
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
      const l = 218 + 6.8 * (1 - sx * sx - sy * sy) + 3.6 * cloud + grain * 0.72
      const p = (y * w + x) * 4
      data[p] = l - 7.2
      data[p + 1] = l + 9.2
      data[p + 2] = l + 0.8 + sy * 1.2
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

// Settled fragments stay registered to the slide. Open water has isolated
// grains; torn material leaves much smaller crumbs gathered around the break.
function settledDebris(focal, distant, pond) {
  const rng = randomStream(pond.seed ^ 0x52f341c9)
  const w = pond.width,
    h = pond.height,
    area = (w * h) / REFERENCE_AREA
  const beds = pond.beds.filter((b) => !b.loose && b.shape.spans?.length)
  const layers = [focal, distant].map((ctx) => ({
    ctx,
    dark: new Path2D(),
    rust: new Path2D(),
    olive: new Path2D(),
    shell: new Path2D(),
    rim: new Path2D(),
    fiber: new Path2D(),
  }))
  const abundance = (0.65 + 1.0 * rng()) * area * (pond.conditions?.sediment ?? 1)
  const pockets = Math.round(24 * abundance),
    scattered = Math.round(330 * abundance)
  for (let i = 0; i < pockets + scattered; i++) {
    const clustered = i < pockets
    let x = rng() * w,
      y = rng() * h
    if (clustered && beds.length && rng() < 0.56) {
      const point = bedPoint(beds[Math.floor(rng() * beds.length)], rng)
      x = point.x + (rng() - 0.5) * 32
      y = point.y + (rng() - 0.5) * 32
    }
    const dir = rng() * TAU,
      co = Math.cos(dir),
      si = Math.sin(dir)
    const radius = clustered ? 3 + 23 * rng() ** 1.6 : 1.1
    const count = clustered ? 7 + Math.floor(rng() ** 1.1 * 27) : 1 + (rng() < 0.27 ? 2 : 0)
    const layer = layers[rng() < 0.78 ? 0 : 1]
    for (let j = 0; j < count; j++) {
      const u = (rng() - rng()) * radius,
        v = (rng() - rng()) * radius * 0.52
      const px = wrap(x + u * co - v * si, w),
        py = wrap(y + u * si + v * co, h)
      const r = (0.16 + 0.94 * rng() ** 2) * (clustered ? 1.18 : 1),
        a = dir + (rng() - 0.5) * 3.8,
        c = Math.cos(a),
        s = Math.sin(a)
      const type = rng()
      if (type < 0.81) {
        const ink = type < 0.44 ? layer.dark : type < 0.68 ? layer.rust : layer.olive
        const long = r * (0.7 + 1.4 * rng()),
          short = r * (0.4 + 0.51 * rng())
        ink.moveTo(px - long * c, py - long * s)
        ink.lineTo(px - 0.23 * long * c - short * s, py - 0.23 * long * s + short * c)
        ink.lineTo(px + long * c, py + long * s)
        ink.lineTo(px + 0.28 * long * c + 0.64 * short * s, py + 0.28 * long * s - 0.64 * short * c)
        ink.closePath()
      } else if (type < 0.97) {
        const long = r * (1.15 + 1.8 * rng()),
          short = r * (0.54 + 0.56 * rng())
        ellipse(layer.shell, px, py, long, short, a)
        // The lit lower lip and broken dark rim leave the interior clear.
        layer.rim.moveTo(px - long * c, py - long * s)
        layer.rim.quadraticCurveTo(px + 1.52 * short * s, py - 1.52 * short * c, px + long * c, py + long * s)
      } else {
        const len = 1.3 + 3.6 * rng() ** 1.3,
          bend = (rng() - 0.5) * 1.8
        layer.fiber.moveTo(px - len * c, py - len * s)
        layer.fiber.quadraticCurveTo(px + bend * s, py - bend * c, px + len * c, py + len * s)
      }
    }
  }
  for (const { ctx, dark, rust, olive, shell, rim, fiber } of layers) {
    ctx.save()
    ctx.fillStyle = 'rgba(48,47,37,.67)'
    ctx.fill(dark)
    ctx.fillStyle = 'rgba(126,71,31,.63)'
    ctx.fill(rust)
    ctx.fillStyle = 'rgba(110,119,45,.49)'
    ctx.fill(olive)
    ctx.fillStyle = 'rgba(222,221,181,.20)'
    ctx.fill(shell)
    ctx.strokeStyle = 'rgba(141,138,103,.43)'
    ctx.lineWidth = 0.28
    ctx.stroke(shell)
    ctx.strokeStyle = 'rgba(74,72,51,.65)'
    ctx.lineWidth = 0.39
    ctx.stroke(rim)
    ctx.strokeStyle = 'rgba(95,88,60,.48)'
    ctx.lineWidth = 0.32
    ctx.stroke(fiber)
    ctx.restore()
  }
}

function diatomOutline(half, w) {
  const shell = new Path2D()
  shell.moveTo(-half, 0)
  shell.bezierCurveTo(-half * 0.55, -w, half * 0.42, -w * 1.08, half, 0)
  shell.bezierCurveTo(half * 0.58, w * 0.68, -half * 0.46, w, -half, 0)
  return shell
}

function diatom(ctx, x, y, half, angle, rng, alpha = 1, width) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.globalAlpha = alpha
  const w = width ?? half * (0.12 + rng() * 0.13),
    chipped = rng() * 0.15 * half
  const shell = diatomOutline(half, w)
  ctx.strokeStyle = 'rgba(245,239,202,.79)'
  ctx.lineWidth = 1.42
  ctx.stroke(shell)
  ctx.fillStyle = 'rgba(201,164,79,.31)'
  ctx.fill(shell)
  ctx.strokeStyle = 'rgba(56,48,29,.85)'
  ctx.lineWidth = 0.59
  ctx.stroke(shell)
  ctx.save()
  ctx.clip(shell)
  // Paired golden chloroplasts flank the clear longitudinal raphe.
  const pigment = 0.58 + 0.4 * rng()
  for (const side of [-1, 1]) {
    const cx = side * (chipped + 0.085 * half),
      cy = side * w * (0.22 + rng() * 0.1)
    const rx = half * (0.42 + 0.19 * rng()),
      ry = w * (0.19 + 0.085 * rng())
    ctx.fillStyle = 'rgba(160,96,23,' + pigment + ')'
    ctx.beginPath()
    ellipse(ctx, cx, cy, rx, ry, (rng() - 0.5) * 0.055)
    ctx.fill()
    ctx.beginPath()
    for (let j = 0; j < 7; j++) {
      const u = rng() - 0.5
      const x = cx + u * rx * 1.65,
        y = cy + (rng() - 0.5) * ry * (1 - u * u * 3)
      ellipse(ctx, x, y, Math.max(0.13, ry * 0.31), Math.max(0.1, ry * 0.21))
    }
    ctx.fillStyle = 'rgba(98,64,19,.61)'
    ctx.fill()
  }
  ctx.beginPath()
  for (let s = -0.87; s < 0.9; s += 1.45 / half) {
    const r = w * (1 - s * s)
    ctx.moveTo(s * half - r * 0.11, -r)
    ctx.quadraticCurveTo(s * half + r * 0.18, 0, s * half, r)
  }
  ctx.strokeStyle = 'rgba(96,71,34,.55)'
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
    const radius = size * (0.04 + 0.27 * rng() ** 2),
      tint = rng()
    // A few translucent deposits build up a dark centre where they overlap.
    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath()
      for (let j = 0; j < 13; j++) {
        const a = rng() * TAU,
          d = radius * Math.sqrt(rng()),
          r = 0.25 + rng() ** 2 * radius * 0.45
        const x = px + Math.cos(a) * d,
          y = py + Math.sin(a) * d,
          phase = rng() * TAU
        for (let k = 0; k < 6; k++) {
          const theta = phase + (k * TAU) / 6,
            span = r * (0.62 + 0.62 * rng())
          const ex = x + Math.cos(theta) * span * 1.32,
            ey = y + Math.sin(theta) * span
          if (k) ctx.lineTo(ex, ey)
          else ctx.moveTo(ex, ey)
        }
        ctx.closePath()
      }
      ctx.fillStyle = tint > 0.55 ? 'rgba(70,66,25,.53)' : 'rgba(134,67,22,.56)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(84,52,27,.36)'
      ctx.lineWidth = 0.39
      ctx.stroke()
    }
  }
}

function strandRadius(s, t) {
  return s.width * (0.92 + 0.08 * Math.sin(t * 11 + s.phase))
}

function strandOutline(s) {
  const membrane = new Path2D(),
    samples = Math.max(8, s.cells * 3)
  for (let k = 0; k <= samples; k++) {
    const t = k / samples,
      x = (t - 0.5) * s.length,
      y = strandBend(s, t) - strandRadius(s, t)
    if (k) membrane.lineTo(x, y)
    else membrane.moveTo(x, y)
  }
  for (let k = samples; k >= 0; k--) {
    const t = k / samples
    membrane.lineTo((t - 0.5) * s.length, strandBend(s, t) + strandRadius(s, t))
  }
  membrane.closePath()
  return membrane
}

function algalStrand(ctx, s, rng) {
  ctx.save()
  ctx.translate(s.x, s.y)
  ctx.rotate(s.angle)
  const { cells: count, width, length } = s
  const radius = (t) => strandRadius(s, t)
  const olive = rng()
  const membrane = strandOutline(s)
  ctx.strokeStyle = 'rgba(243,241,212,.83)'
  ctx.lineWidth = 1.7
  ctx.stroke(membrane)
  ctx.fillStyle = 'rgba(159,192,72,.40)'
  ctx.fill(membrane)
  ctx.strokeStyle = 'rgba(44,62,27,.82)'
  ctx.lineWidth = 0.75
  ctx.stroke(membrane)
  ctx.clip(membrane)

  // Bundle the fine marks into paths so a field-spanning strand is still
  // drawn with a handful of canvas calls. Cross walls enclose each coil.
  const ribbons = [new Path2D(), new Path2D()],
    grains = [new Path2D(), new Path2D()],
    walls = new Path2D()
  for (let i = 0; i < count; i++) {
    const phase = i * 0.43 + rng() * 0.56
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
  ctx.strokeStyle = olive < 0.5 ? 'rgba(159,186,40,.82)' : 'rgba(136,175,53,.78)'
  ctx.lineWidth = width * 0.68
  ctx.stroke(ribbons[0])
  ctx.strokeStyle = olive < 0.5 ? 'rgba(95,132,19,.94)' : 'rgba(76,123,32,.92)'
  ctx.lineWidth = width * 0.78
  ctx.stroke(ribbons[1])
  ctx.fillStyle = 'rgba(186,190,57,.74)'
  ctx.fill(grains[0])
  ctx.fillStyle = 'rgba(48,83,15,.71)'
  ctx.fill(grains[1])
  ctx.strokeStyle = 'rgba(46,57,24,.85)'
  ctx.lineWidth = 0.72
  ctx.stroke(walls)
  ctx.restore()
}

// A chamber follows one actual cross-wall interval. The optical core can
// withdraw from either end while the outer cellulose wall keeps its shape.
function branchChamber(path, s, start, end, width, shift, roundness) {
  const co = s.dx / s.length,
    si = s.dy / s.length
  const a = start * s.length,
    b = end * s.length,
    mid = (a + b) * 0.5
  const ra = width * (s.width + (s.tipWidth - s.width) * start)
  const rb = width * (s.width + (s.tipWidth - s.width) * end)
  const y1 = s.width * shift,
    y2 = s.tipWidth * shift * 0.66
  const cap = Math.min((b - a) * 0.24, (ra + rb) * 0.5 * roundness)
  const line = (u, v) => path.lineTo(s.x + co * u - si * v, s.y + si * u + co * v)
  const curve = (u, v, ex, ey) =>
    path.quadraticCurveTo(
      s.x + co * u - si * v,
      s.y + si * u + co * v,
      s.x + co * ex - si * ey,
      s.y + si * ex + co * ey,
    )
  path.moveTo(s.x + co * (a + cap) - si * (y1 - ra), s.y + si * (a + cap) + co * (y1 - ra))
  curve(mid, (y1 + y2) * 0.5 - (ra + rb) * 0.55, b - cap, y2 - rb)
  curve(b, y2 - rb, b, y2 - rb * (1 - roundness))
  line(b, y2 + rb * (1 - roundness))
  curve(b, y2 + rb, b - cap, y2 + rb)
  curve(mid, (y1 + y2) * 0.5 + (ra + rb) * 0.54, a + cap, y1 + ra)
  curve(a, y1 + ra, a, y1 + ra * (1 - roundness))
  line(a, y1 - ra * (1 - roundness))
  curve(a, y1 - ra, a + cap, y1 - ra)
  path.closePath()
}

function* shootRanges(spans) {
  for (let first = 0; first < spans.length; ) {
    let last = first
    while (last + 1 < spans.length) {
      const a = spans[last],
        b = spans[last + 1]
      if (Math.abs(a.x + a.dx - b.x) + Math.abs(a.y + a.dy - b.y) > 1e-6) break
      last++
    }
    yield { first, last }
    first = last + 1
  }
}

// Trace the two sides of a shoot with one shared normal at each joint.
// Only the free end has a rounded terminal wall.
function branchWalls(spans, divisions) {
  const wall = new Path2D()
  for (const { first, last } of shootRanges(spans)) {
    const upper = [],
      lower = []
    for (let i = first; i <= last + 1; i++) {
      const a = spans[Math.max(first, i - 1)],
        b = spans[Math.min(last, i)]
      const u = a.dx / a.length + b.dx / b.length,
        v = a.dy / a.length + b.dy / b.length
      const r = i <= last ? b.width : a.tipWidth,
        n = r / Math.max(0.01, Math.hypot(u, v))
      let x = b.x,
        y = b.y
      if (i === last + 1) {
        const t = 1 - Math.min(0.35, (r * 0.76) / a.length)
        x = a.x + a.dx * t
        y = a.y + a.dy * t
      }
      upper.push({ x: x + v * n, y: y - u * n })
      lower.push({ x: x - v * n, y: y + u * n })
      if (divisions && i > first && i <= last) {
        divisions.moveTo(x + v * n, y - u * n)
        divisions.quadraticCurveTo(x + u * n * 0.18, y + v * n * 0.18, x - v * n, y + u * n)
      }
    }
    wall.moveTo(upper[0].x, upper[0].y)
    for (let j = 1; j < upper.length; j++) wall.lineTo(upper[j].x, upper[j].y)
    const end = spans[last],
      tip = lower[lower.length - 1],
      top = upper[upper.length - 1]
    const cap = (Math.min(end.length * 0.35, end.tipWidth * 0.76) * 1.32) / end.length
    wall.bezierCurveTo(
      top.x + end.dx * cap,
      top.y + end.dy * cap,
      tip.x + end.dx * cap,
      tip.y + end.dy * cap,
      tip.x,
      tip.y,
    )
    for (let j = lower.length - 2; j >= 0; j--) wall.lineTo(lower[j].x, lower[j].y)
    wall.closePath()
  }
  return wall
}

function branchingAlga(ctx, g, rng, family = rng()) {
  const divisions = new Path2D(),
    walls = branchWalls(g.spans, divisions),
    shadow = new Path2D(),
    granules = new Path2D()
  const tones = ['#c8d943', '#aec832', '#96b62b', '#769721', '#566f1b']
  const plastids = tones.map(() => new Path2D())
  for (const s of g.spans) {
    const withdrawn = rng() < 0.19
    const start = 0.014 + rng() * (withdrawn ? 0.36 : 0.045)
    const end = 0.982 - rng() * (withdrawn ? 0.28 : 0.04)
    const width = 0.75 + rng() * 0.2,
      shift = (rng() - 0.5) * 0.11
    const tone = Math.floor((family * 0.29 + rng() * 0.71) * tones.length)
    const core = plastids[tone]
    branchChamber(core, s, start, end, width, shift, withdrawn ? 0.89 : 0.51)
    const co = s.dx / s.length,
      si = s.dy / s.length
    if (rng() < 0.42) {
      const spot = start + (end - start) * (0.23 + rng() * 0.53)
      for (let j = 0; j < 7; j++) {
        const u = spot + (rng() - rng()) * (end - start) * 0.19
        const w = width * (s.width + (s.tipWidth - s.width) * u)
        const v = w * (rng() - 0.5) * 0.96
        const r = Math.min(w * (0.23 + 0.32 * rng()), s.length * 0.17)
        ellipse(shadow, s.x + s.dx * u - si * v, s.y + s.dy * u + co * v, r * 1.23, r * 0.84, s.angle + rng())
      }
    }
    for (let j = 0; j < 5 + s.length * s.width * 0.46; j++) {
      const t = start + (end - start) * (0.09 + 0.82 * rng())
      const w = s.width + (s.tipWidth - s.width) * t,
        v = w * (shift + (rng() - 0.5) * width * 1.53)
      const px = s.x + s.dx * t - si * v,
        py = s.y + s.dy * t + co * v
      const radius = Math.min(w * 0.22, 0.18 + rng() ** 1.8 * w * 0.29)
      const angle = s.angle + rng() * TAU
      if (rng() < 0.3) {
        // Reverse winding leaves a clear lacuna in the chloroplast.
        core.moveTo(px + radius * Math.cos(angle), py + radius * Math.sin(angle))
        core.ellipse(px, py, radius, radius * 0.71, angle, 0, -TAU, true)
      } else ellipse(granules, px, py, radius, radius * 0.74, angle)
    }
  }
  ctx.fillStyle = 'rgba(157,181,73,.27)'
  ctx.fill(walls)
  for (let i = 0; i < tones.length; i++) {
    ctx.fillStyle = tones[i]
    ctx.fill(plastids[i])
  }
  ctx.fillStyle = 'rgba(52,64,18,.79)'
  ctx.fill(shadow)
  ctx.fillStyle = 'rgba(52,79,15,.65)'
  ctx.fill(granules)
  ctx.lineWidth = 1.23
  ctx.strokeStyle = 'rgba(174,184,123,.55)'
  ctx.stroke(walls)
  ctx.lineWidth = 0.53
  ctx.strokeStyle = 'rgba(34,45,24,.82)'
  ctx.stroke(walls)
  ctx.lineWidth = 0.53
  ctx.strokeStyle = 'rgba(52,66,27,.68)'
  ctx.stroke(divisions)
}

function traceLeafCell(wall, pts) {
  wall.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < 4; i++) wall.lineTo(pts[i].x, pts[i].y)
  wall.closePath()
}

function leafFragment(ctx, g, rng) {
  // Cross walls share vertices. Place chloroplasts inside their own cell,
  // where they can be painted together without a separate clip for every wall.
  const tissue = [new Path2D(), new Path2D()],
    grains = [new Path2D(), new Path2D()]
  const neighbours = new Map()
  for (const pts of g.cells) for (const p of pts) neighbours.set(p, (neighbours.get(p) || 0) + 1)
  for (const pts of g.cells) {
    const torn = pts.some((p) => neighbours.get(p) < 4)
    const dead = Number(rng() < (torn ? 0.28 : 0.055)),
      wall = tissue[dead]
    traceLeafCell(wall, pts)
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
      ellipse(
        grains[dead],
        px,
        py,
        size * 1.65,
        size * 0.78,
        Math.atan2(b.y - a.y, b.x - a.x) + (rng() - 0.5) * 0.78,
      )
    }
  }
  ctx.fillStyle = 'rgba(158,194,90,.37)'
  ctx.fill(tissue[0])
  ctx.fillStyle = 'rgba(187,133,56,.44)'
  ctx.fill(tissue[1])
  const walls = new Path2D(tissue[0])
  walls.addPath(tissue[1])
  ctx.lineWidth = 1.41
  ctx.strokeStyle = 'rgba(227,231,202,.86)'
  ctx.stroke(walls)
  ctx.lineWidth = 0.62
  ctx.strokeStyle = 'rgba(64,86,37,.82)'
  ctx.stroke(walls)
  ctx.fillStyle = 'rgba(60,120,32,.90)'
  ctx.fill(grains[0])
  ctx.fillStyle = 'rgba(145,86,25,.78)'
  ctx.fill(grains[1])
}

function greenColony(ctx, colony, rng) {
  const { x, y, radius, aspect, angle, cells } = colony
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.beginPath()
  ellipse(ctx, 0, 0, radius * 1.04, radius * aspect)
  ctx.fillStyle = 'rgba(196,212,153,.13)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(123,139,112,.39)'
  ctx.lineWidth = 0.45
  ctx.stroke()
  const outlines = new Path2D(),
    cups = new Path2D(),
    grains = new Path2D()
  for (let i = 0; i < cells; i++) {
    const a = i * 2.39996 + ((rng() - 0.5) * 0.65) / Math.sqrt(i + 1)
    const d = radius * Math.sqrt((i + 0.35) / cells) * 0.89
    const px = d * Math.cos(a),
      py = d * Math.sin(a) * aspect
    const s = radius * Math.sqrt(aspect / cells) * (0.74 + rng() * 0.33)
    ellipse(outlines, px, py, s, s * 0.88, a)
    const dir = a + (rng() - 0.5) * 1.3,
      dx = s * Math.cos(dir),
      dy = s * Math.sin(dir)
    cups.moveTo(px - 0.81 * dx, py - 0.81 * dy)
    cups.bezierCurveTo(
      px - 0.75 * dx - 0.91 * dy,
      py - 0.75 * dy + 0.91 * dx,
      px + 0.74 * dx - 0.85 * dy,
      py + 0.74 * dy + 0.85 * dx,
      px + 0.8 * dx,
      py + 0.8 * dy,
    )
    cups.quadraticCurveTo(px - 0.4 * dy, py + 0.4 * dx, px - 0.81 * dx, py - 0.81 * dy)
    cups.closePath()
    ellipse(grains, px + 0.12 * dx - 0.35 * dy, py + 0.12 * dy + 0.35 * dx, s * 0.18, s * 0.16, dir)
    for (let k = 0; k < 3; k++) {
      const q = rng() * TAU,
        len = rng() * s * 0.66
      ellipse(grains, px + Math.cos(q) * len, py + Math.sin(q) * len, s * 0.31, s * 0.21, q)
    }
  }
  ctx.fillStyle = 'rgba(141,184,66,.66)'
  ctx.fill(outlines)
  ctx.lineWidth = 0.49
  ctx.strokeStyle = 'rgba(48,89,30,.87)'
  ctx.stroke(outlines)
  ctx.fillStyle = 'rgba(66,128,39,.88)'
  ctx.fill(cups)
  ctx.fillStyle = 'rgba(61,108,33,.82)'
  ctx.fill(grains)
  ctx.restore()
}

// Several optical surfaces can move together as one bed.
// Draw these parts once, in order, so both illuminations use the same pigment
// pattern even when several wrapped copies of the plant are visible.
function* plantLayers(b, separate) {
  const rng = randomStream(b.seed ^ 0x68754a1),
    g = b.shape
  function round(x, y, r, draw) {
    return { left: x - r, top: y - r, right: x + r, bottom: y + r, draw }
  }
  function shoot(spans, draw) {
    const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, draw }
    for (const s of spans) {
      includePlantBounds(bounds, s.x, s.y, s.radius + 2)
      includePlantBounds(bounds, s.x + s.dx, s.y + s.dy, s.radius + 2)
    }
    return bounds
  }
  if (g.strands) {
    let start = 0
    for (const s of g.strands) {
      const end = start + strandSteps(s)
      const draw = (ctx) => algalStrand(ctx, s, rng)
      yield separate ? shoot(g.spans.slice(start, end), draw) : { draw }
      start = end
    }
    for (const d of g.debris)
      yield round(d.x, d.y, d.size * 1.55 + 2, (ctx) => floc(ctx, d.x, d.y, d.size, rng))
  } else if (b.kind === 'branch' && separate) {
    const family = rng()
    for (const { first, last } of shootRanges(g.spans)) {
      const spans = g.spans.slice(first, last + 1)
      yield shoot(spans, (ctx) => branchingAlga(ctx, { spans }, rng, family))
    }
  } else if (b.kind === 'branch') yield { ...g, draw: (ctx) => branchingAlga(ctx, g, rng) }
  else if (g.cells) yield { ...g, draw: (ctx) => leafFragment(ctx, g, rng) }
  else if (g.colonies) {
    for (const c of g.colonies)
      yield round(c.x, c.y, c.radius * 1.09 + 1, (ctx) => greenColony(ctx, c, rng))
  } else {
    if (g.flocSize) yield round(0, 0, g.flocSize * 1.55 + 2, (ctx) => floc(ctx, 0, 0, g.flocSize, rng))
    for (const s of g.shells)
      yield round(s.x, s.y, s.half + 2, (ctx) =>
        diatom(ctx, s.x, s.y, s.half, s.angle, rng, g.flocSize ? 0.74 : 0.85, s.width))
  }
}

function drawBed(ctx, b) {
  for (const layer of plantLayers(b, false)) layer.draw(ctx)
}

function plantCrop(layer, piece) {
  return {
    ...piece,
    left: Math.max(layer.left - 5, piece.left),
    top: Math.max(layer.top - 5, piece.top),
    right: Math.min(layer.right + 5, piece.right),
    bottom: Math.min(layer.bottom + 5, piece.bottom),
  }
}

// Filter the high-resolution specimen before compositing it onto the slide.
// Convolve premultiplied color when native canvas filters are unavailable.
function softenArtwork(source, sigma, readback = false) {
  const canvas = slideCanvas()
  const ctx = canvas.getContext('2d', { willReadFrequently: readback })
  if ('filter' in ctx) {
    canvas.width = source.width
    canvas.height = source.height
    ctx.filter = 'blur(' + sigma + 'px)'
    ctx.drawImage(source, 0, 0)
    ctx.filter = 'none'
    return canvas
  }
  // The two separable binomial passes add premultiplied samples. Start from
  // full-size artwork and keep several source samples across the blur width.
  const scale = Math.min(1, 1.85 / sigma)
  const w = (canvas.width = Math.max(1, Math.ceil(source.width * scale)))
  const h = (canvas.height = Math.max(1, Math.ceil(source.height * scale)))
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, w, h)
  const scratch = slideCanvas()
  scratch.width = w
  scratch.height = h
  const temporary = scratch.getContext('2d', { willReadFrequently: readback })
  const weights = [1, 8, 28, 56, 69, 56, 28, 8, 1]
  const step = (sigma * scale) / Math.SQRT2
  for (let axis = 0; axis < 2; axis++) {
    const dest = axis ? ctx : temporary,
      input = axis ? scratch : canvas
    dest.clearRect(0, 0, w, h)
    dest.globalCompositeOperation = 'lighter'
    for (let i = 0; i < weights.length; i++) {
      const delta = (i - 4) * step
      dest.globalAlpha = weights[i] / 255
      dest.drawImage(input, axis ? 0 : delta, axis ? delta : 0)
    }
    dest.globalAlpha = 1
    dest.globalCompositeOperation = 'source-over'
  }
  scratch.width = scratch.height = 0
  return canvas
}

function focusLoss(z) {
  return 1 - Math.exp((-z * z) / 200)
}

// The microscope is orthographic. Height varies continuously across a tilted
// specimen. Interpolate nearby blur radii and transmitted contrast along that slope.
function plantRaster(ratio, left, top, right, bottom, draw, readback = false) {
  const source = slideCanvas()
  source.width = Math.max(1, Math.ceil((right - left) * ratio))
  source.height = Math.max(1, Math.ceil((bottom - top) * ratio))
  const width = source.width / ratio,
    height = source.height / ratio
  const local = source.getContext('2d', { willReadFrequently: readback })
  local.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio)
  local.globalCompositeOperation = 'multiply'
  draw(local)
  return { canvas: source, ratio, left, top, width, height, opacity: 1 }
}

function plantArtwork(b, ratio, left, top, right, bottom, layer) {
  // Darkfield artwork is read back for scattering. Keep these small rasters
  // in CPU memory to avoid waiting for the GPU once per fragment.
  const draw = layer ? layer.draw : (ctx) => drawBed(ctx, b)
  const result = plantRaster(ratio, left, top, right, bottom, draw, Boolean(layer))
  const { canvas: source, width, height } = result
  const middle = plantHeight(b, left + width / 2, top + height / 2)
  const spread = (Math.abs(b.dzdx) * width + Math.abs(b.dzdy) * height) / 2
  const low = focusLoss(Math.max(0, Math.abs(middle) - spread)),
    high = focusLoss(Math.abs(middle) + spread)
  const range = high - low
  if (range < 0.013) {
    const amount = focusLoss(middle)
    result.opacity = 1 - 0.8 * amount
    if (amount * ratio > 0.25) {
      result.canvas = softenArtwork(source, amount * ratio, Boolean(layer))
      source.width = source.height = 0
    }
    return result
  }
  const output = slideCanvas()
  output.width = source.width
  output.height = source.height
  const out = output.getContext('2d', { willReadFrequently: Boolean(layer) })
  out.globalCompositeOperation = 'lighter'
  out.imageSmoothingQuality = 'high'
  const intervals = range * ratio < 0.24 ? 0 : range * ratio < 1.2 ? 1 : 2
  const gradientScale = spread / (b.dzdx * b.dzdx + b.dzdy * b.dzdy)
  for (let i = 0; i <= intervals; i++) {
    const amount = intervals ? low + (range * i) / intervals : (low + high) / 2
    let part
    if (amount * ratio > 0.25) part = softenArtwork(source, amount * ratio, Boolean(layer))
    else {
      part = slideCanvas()
      part.width = source.width
      part.height = source.height
      part.getContext('2d', { willReadFrequently: Boolean(layer) }).drawImage(source, 0, 0)
    }
    const plane = part.getContext('2d')
    const dx = (gradientScale * b.dzdx * part.width) / width,
      dy = (gradientScale * b.dzdy * part.height) / height
    const cx = part.width / 2,
      cy = part.height / 2
    const mask = plane.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy)
    for (let j = 0; j <= 24; j++) {
      const t = j / 24,
        loss = focusLoss(middle + (2 * t - 1) * spread)
      const blend = intervals ? Math.max(0, 1 - Math.abs(((loss - low) * intervals) / range - i)) : 1
      mask.addColorStop(t, 'rgba(0,0,0,' + blend * (1 - 0.8 * loss) + ')')
    }
    plane.globalCompositeOperation = 'destination-in'
    plane.fillStyle = mask
    plane.fillRect(0, 0, part.width, part.height)
    out.drawImage(part, 0, 0, output.width, output.height)
    part.width = part.height = 0
  }
  source.width = source.height = 0
  result.canvas = output
  return result
}

// Canvas fallback and drifting fragments use the same independent exposures.
function* darkPlantArtwork(piece, ratio) {
  for (const layer of plantLayers(piece.b, true)) {
    const { left, top, right, bottom } = plantCrop(layer, piece)
    const art = plantArtwork(piece.b, ratio, left, top, right, bottom, layer)
    const source = art.canvas
    const visible = right > left && bottom > top
    if (visible) art.canvas = darkArtwork(source, ratio, 'plant')
    source.width = source.height = 0
    if (visible) yield art
  }
}

function placePlant(ctx, b, x, y, image) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(b.angle)
  ctx.globalAlpha *= image.opacity
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image.canvas, image.left, image.top, image.width, image.height)
  ctx.restore()
}

function visibleFixedBeds(pond, view) {
  const visible = []
  for (const b of pond.beds) {
    if (b.loose) continue
    bedImages(
      b,
      pond.width,
      pond.height,
      view.left - 5,
      view.top - 5,
      view.left + view.width + 5,
      view.top + view.height + 5,
      (x, y, co, si) => {
        // Clip large or periodic plants in their own coordinates, with room for
        // optical spread just outside the visible rectangle.
        const px = view.left + view.width / 2 - x,
          py = view.top + view.height / 2 - y
        const cx = co * px + si * py,
          cy = co * py - si * px
        const rx = (Math.abs(co) * view.width + Math.abs(si) * view.height) / 2
        const ry = (Math.abs(si) * view.width + Math.abs(co) * view.height) / 2
        const g = b.shape,
          left = Math.max(g.left, cx - rx) - 5,
          right = Math.min(g.right, cx + rx) + 5
        const top = Math.max(g.top, cy - ry) - 5,
          bottom = Math.min(g.bottom, cy + ry) + 5
        if (right <= left || bottom <= top) return
        visible.push({ b, x, y, co, si, left, top, right, bottom })
      },
    )
  }
  return visible
}

function drawSubstrate(ctx, pond, optics, view, darkfield = false) {
  const passes = substratePasses(ctx, pond, optics, view, false, darkfield)
  while (!passes.next().done) {
    // The visible slide is being painted synchronously.
  }
}

function* substratePasses(ctx, pond, optics, view, keepOnGPU = false, darkfield = false) {
  const w = pond.width,
    h = pond.height,
    rng = randomStream(pond.seed ^ 0x54e191)
  const soft = slideCanvas()
  const sx = ctx.canvas.width / view.width,
    sy = ctx.canvas.height / view.height
  // Include material just outside the glass so its blur can enter the view.
  const pad = Math.ceil(7 * Math.max(sx, sy))
  soft.width = ctx.canvas.width + 2 * pad
  soft.height = ctx.canvas.height + 2 * pad
  const left = view.left - pad / sx,
    top = view.top - pad / sy
  const right = left + soft.width / sx,
    bottom = top + soft.height / sy
  const distant = soft.getContext('2d', { alpha: false })
  distant.fillStyle = '#fff'
  distant.fillRect(0, 0, soft.width, soft.height)
  distant.setTransform(sx, 0, 0, sy, -left * sx, -top * sy)
  distant.globalCompositeOperation = 'multiply'
  ctx.save()
  if (optics) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
  } else illumination(ctx, pond, randomStream(pond.seed ^ 0x21be3))
  ctx.globalCompositeOperation = 'multiply'
  const sediment = pond.conditions?.sediment ?? 1
  for (let i = 0; i < Math.round(345 * (0.24 + 0.76 * sediment)); i++)
    dust(i % 4 ? distant : ctx, rng() * w, rng() * h, 0.46 + rng() ** 3 * 3.8, 0.032 + rng() ** 2 * 0.24)
  for (let i = 0; i < Math.round(17 * sediment); i++) {
    const x = rng() * w,
      y = rng() * h
    floc(i % 4 === 0 ? distant : ctx, x, y, 3 + rng() ** 1.9 * 12, rng)
    if (i % 3 === 0) diatom(ctx, x + 6, y - 3, 2 + rng() * 6, rng() * TAU, rng, 0.7)
  }
  settledDebris(ctx, distant, pond)
  yield
  if (optics) {
    optics.substrate(ctx.canvas)
    yield* optics.plate.exposurePasses(ctx, soft, pond, view, keepOnGPU, darkfield)
  } else {
    const blurred = softenArtwork(soft, 0.74 * sx)
    ctx.imageSmoothingQuality = 'high'
    ctx.globalAlpha *= 0.39
    ctx.drawImage(blurred, left, top, right - left, bottom - top)
    blurred.width = blurred.height = 0
    ctx.globalAlpha = 1
    const pieces = visibleFixedBeds(pond, view)
    if (darkfield) {
      scatterRaster(ctx.canvas, ctx.canvas, sx, 'plate')
      yield* scatterPlants(ctx, pieces, sx)
    } else {
      for (const { b, x, y, left, top, right, bottom } of pieces) {
        const image = plantArtwork(b, sx, left, top, right, bottom)
        placePlant(ctx, b, x, y, image)
        image.canvas.width = image.canvas.height = 0
        yield
      }
    }
  }
  ctx.restore()
  soft.width = soft.height = 0
}

function traceStalk(path, c, pond) {
  const wx = offset(c.stalk.x - c.x, pond.width),
    wy = offset(c.stalk.y - c.y, pond.height)
  const ax = wx * c.cos + wy * c.sin,
    ay = wy * c.cos - wx * c.sin,
    base = c.nodes[SPINE - 1]
  const dx = base.x - ax,
    dy = base.y - ay,
    d = Math.max(0.1, Math.hypot(dx, dy))
  for (let i = 0; i <= 32; i++) {
    const u = i / 32,
      coil =
        Math.sin(u * Math.PI) *
        (c.stalk.contract * 2.5 * Math.sin(u * 31) + 0.8 * Math.sin(u * 4 + c.phase))
    const px = ax + dx * u - (dy / d) * coil,
      py = ay + dy * u + (dx / d) * coil
    if (i) path.lineTo(px, py)
    else path.moveTo(px, py)
  }
}

function appendages(ctx, c, x, y, pond, darkfield = false) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(c.angle)
  ctx.lineCap = 'round'
  if (c.feet) {
    // Short, paired recurved claws at the distal end of each lobopod.
    for (const foot of c.feet) {
      const tip = c.nodes[foot.tip], shin = c.nodes[tip.parent]
      const len = c.length * 0.039
      const heading = Math.atan2(tip.y - shin.y, tip.x - shin.x)
      ctx.save()
      ctx.translate(tip.x, tip.y)
      ctx.rotate(heading)
      for (const side of [-1, 1]) {
        const y0 = side * tip.r * 0.52,
          y1 = side * tip.r * 0.76,
          hookX = len * 0.89,
          hookY = y1 + side * tip.r * 1.24
        ctx.beginPath()
        ctx.moveTo(0, y0 - tip.r * 0.22)
        ctx.bezierCurveTo(
          len * 0.4,
          y1 - tip.r * 0.26,
          len * 1.06,
          y1 + side * tip.r * 0.27,
          hookX,
          hookY,
        )
        ctx.quadraticCurveTo(len * 0.72, y1 + side * tip.r * 0.33, len * 0.34, y1)
        ctx.lineTo(len * 0.55, y1 + side * tip.r * 0.83)
        ctx.quadraticCurveTo(len * 0.28, y1 + side * tip.r * 0.19, 0, y0 + tip.r * 0.26)
        ctx.fillStyle = darkfield ? 'rgba(178,159,105,.40)' : 'rgba(170,155,113,.44)'
        ctx.fill()
        ctx.strokeStyle = darkfield ? 'rgba(231,222,179,.79)' : 'rgba(62,51,30,.83)'
        ctx.lineWidth = 0.52
        ctx.stroke()
      }
      ctx.restore()
    }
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
    ctx.strokeStyle = darkfield ? 'rgba(211,223,204,.64)' : 'rgba(65,85,76,.70)'
    ctx.stroke()
  }
  if (c.stalk) {
    ctx.beginPath()
    traceStalk(ctx, c, pond)
    ctx.strokeStyle = darkfield ? 'rgba(167,183,145,.17)' : 'rgba(230,231,207,.8)'
    ctx.lineWidth = 1.7
    ctx.stroke()
    ctx.strokeStyle = darkfield ? 'rgba(202,214,170,.74)' : 'rgba(84,91,65,.74)'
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
    ctx.strokeStyle = darkfield ? 'rgba(217,224,203,.62)' : 'rgba(82,88,74,.65)'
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
    count = c.membrane ? Math.min(1200, Math.round(c.area * 0.68)) : Math.min(550, Math.round(c.area * 0.115))
  for (let j = 0; j < count; j++) {
    const axial = rng() * (SPINE - 1),
      i = Math.floor(axial),
      v = (rng() - 0.5) * 1.9
    const grain = { i, t: axial - i, v, r: 0.2 + rng() ** 2 * 1.12, angle: rng() * 3 }
    if (c.membrane) grain.r *= 0.55
    groups[Math.abs(v) < 0.43 && rng() > 0.43 ? 1 : 0].push(grain)
  }
  grainPatterns.set(source, groups)
  return groups
}

// A procedural transmitted-light section for Canvas. The surface clips it
// to the moving flagellate. Its platelets keep their positions as it swims.
const flagellateSections = new WeakMap()
function flagellateSection(c) {
  const owner = c.source || c
  let film = flagellateSections.get(owner)
  if (film) return film
  film = slideCanvas()
  film.width = 160
  film.height = Math.max(38, Math.round(160 * c.width / c.length))
  const ink = film.getContext('2d'), w = film.width, h = film.height
  if (c.plan.golden < 1) paintEuglenoidSection(ink, c, w, h)
  if (c.plan.golden > 0) paintGoldenSection(ink, c, w, h)
  flagellateSections.set(owner, film)
  return film
}

function paintEuglenoidSection(ink, c, w, h) {
  const rng = randomStream(c.pattern ^ 0x17ec834b)
  const green = clamp((c.genes.light - .33) / .49, 0, 1)
  const color = (warm, olive) => 'rgb(' + warm.map((v, i) => Math.round(v + green * (olive[i] - v))).join(',') + ')'
  ink.fillStyle = color([228,220,196], [214,225,172])
  ink.fillRect(0, 0, w, h)
  const pitch = w / c.length * (.48 + .099 * c.width)
  const deep = color([151,128,80], [113,134,56]), lit = color([215,201,166], [196,209,137])
  for (let plane = 0; plane < 2; plane++) {
    for (let y = -pitch; y < h + pitch; y += pitch) for (let x = -pitch; x < w + pitch; x += pitch) {
      const px = x + rng() * pitch, py = y + rng() * pitch, r = pitch * (.40 + .37 * rng())
      ink.globalAlpha = (plane ? .37 : .21) + rng() * .34
      const gradient = ink.createLinearGradient(px - r, py - r * .5, px + r, py + r * .5)
      gradient.addColorStop(0, lit)
      gradient.addColorStop(.28, rng() < .20 ? '#f1f2da' : lit)
      gradient.addColorStop(.82, deep)
      gradient.addColorStop(1, lit)
      ink.fillStyle = gradient
      ink.beginPath()
      ellipse(ink, px, py, r * 1.1, r * (.61 + .29 * rng()), rng() * Math.PI)
      ink.fill()
    }
  }
  const clearing = (x, y, rx, ry, alpha) => {
    ink.save()
    ink.translate(x * w, y * h)
    ink.scale(rx * w, ry * h)
    const fade = ink.createRadialGradient(0, 0, .4, 0, 0, 1)
    fade.addColorStop(0, 'white')
    fade.addColorStop(1, 'rgba(255,255,255,0)')
    ink.globalAlpha = alpha
    ink.fillStyle = fade
    ink.fillRect(-1, -1, 2, 2)
    ink.restore()
  }
  const side = c.genes.markings < .5 ? -1 : 1
  clearing(.17, .5 + .09 * side, .11, .18, .81)
  clearing(.60 - .1 * c.genes.markings, .5 - .09 * side, .09, .14, .49)
  ink.fillStyle = '#a55e2a'
  ink.globalAlpha = green * (.24 + .39 * c.genes.markings)
  for (let j = 0; j < 4; j++) {
    ink.beginPath()
    ellipse(ink, w*(.17+.019*(rng()-.5)), h*(.5+.21*side+.068*(rng()-.5)), pitch*.20, pitch*.12, rng()*Math.PI)
    ink.fill()
  }
}

function paintGoldenSection(ink, c, w, h) {
  const k = c.plan.golden,
    mark = c.genes.markings,
    side = mark < 0.5 ? -1 : 1
  const film = k === 1 ? ink.createImageData(w, h) : ink.getImageData(0, 0, w, h)
  const rng = randomStream(c.pattern ^ 0xa51c236e)
  const phase = rng() * TAU,
    tilt = 0.36 + 0.36 * mark
  const edge = (a, b, value) => {
    const t = clamp((value - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)
  }
  for (let x = 0; x < w; x++) {
    const u = 0.5 - ((x + 0.5) / w - 0.5) * 1.02
    for (let y = 0; y < h; y++) {
      const v = side * (0.5 - (y + 0.5) / h) * 1.06
      const mottling = Math.sin(16 * u + phase) * Math.cos(12 * v + 4 * u)
      const cx = (u - 0.47) / 0.475,
        cy = v / 0.47 + 0.11 * Math.sin(5 * u + 3 * mark) + 0.018 * mottling
      const r2 = cx * cx + cy * cy,
        z = Math.sqrt(Math.max(0, 1 - r2))
      const opening = cy + 0.24 - 0.12 * Math.sin(4 * u + 2 * mark)
      const faces = 0.8 * edge(-0.13, 0.12, opening + tilt * z) + 0.58 * edge(-0.18, 0.16, opening - tilt * z)
      const groove = u - (0.39 + 0.17 * mark + 0.32 * v + 0.036 * Math.sin(v * 8 + mark))
      const cleft = Math.exp((-groove * groove) / 0.0015) * edge(-0.13, 0.17, v)
      const bend = v - (0.062 + 0.11 * Math.sin(4.5 * u + 0.68 * mark)) + 0.009 * mottling
      const fold = edge(0.08, 0.28, u) * (1 - edge(0.69, 0.91, u))
      const lip = Math.exp((-bend * bend) / 0.0019),
        ridge = Math.exp(-((bend - 0.052) ** 2) / 0.0027)
      const pocket = 1 - edge(0.56, 1.1, ((u - 0.81) / 0.081) ** 2 + ((v + 0.045) / 0.14) ** 2)
      const mass =
        (1 - edge(0.85, 1.04, r2)) *
        faces *
        (1 - (0.2 + 0.49 * mark) * cleft) *
        (1 + fold * (0.47 * ridge - 0.55 * lip)) *
        (1 - 0.54 * pocket)
      const density = mass * (1.02 + 0.16 * mottling + 0.12 * (rng() - 0.5))
      const stigma =
        (1 - edge(0.56, 1.1, ((u - 0.828) / 0.027) ** 2 + ((v - 0.225) / 0.071) ** 2)) * (0.1 + 0.14 * mark)
      const i = (y * w + x) * 4,
        data = film.data
      data[i] = (1 - k) * data[i] + k * 255 * Math.exp(-0.35 * density - 0.14 * stigma)
      data[i + 1] = (1 - k) * data[i + 1] + k * 255 * Math.exp(-0.58 * density - 0.74 * stigma)
      data[i + 2] = (1 - k) * data[i + 2] + k * 255 * Math.exp(-1.35 * density - 0.97 * stigma)
      data[i + 3] = 255
    }
  }
  ink.putImageData(film, 0, 0)
}

// Paint recognisable anatomy on the solved spine when WebGL is unavailable.
// Water collects slowly and is expelled quickly. The two clear chambers
// pulse out of phase, independently of the swimming stroke.
function vacuoleRadius(c, pole) {
  const cycle = 5.5 + 4.5 * c.genes.markings
  const t = wrap(c.age / cycle + c.phase / TAU + pole * 0.5, 1)
  const fill = t < 0.94 ? Math.cbrt(t / 0.94) : (1 - t) / 0.06
  return 0.15 + 0.92 * fill
}

function drawAnatomy2D(ctx, c, darkfield) {
  if (c.membrane) return
  const L = c.length,
    W = c.width,
    side = c.genes.markings < 0.5 ? -1 : 1
  const at = (u, v) => {
    const t = u * (SPINE - 1),
      i = Math.min(SPINE - 2, Math.floor(t))
    const a = c.nodes[i],
      b = c.nodes[i + 1],
      dx = b.x - a.x,
      dy = b.y - a.y
    const n = (W * v) / Math.max(0.01, Math.hypot(dx, dy))
    return { x: a.x + (t - i) * dx + dy * n, y: a.y + (t - i) * dy - dx * n, angle: Math.atan2(dy, dx) }
  }
  const body = (u, v, rx, ry, tint, tilt = 0, rim = false) => {
    const p = at(u, v)
    ctx.beginPath()
    ellipse(ctx, p.x, p.y, L * rx, W * ry, p.angle + tilt)
    ctx.fillStyle = darkfield && rim ? 'rgba(142,159,141,.075)' : tint
    ctx.fill()
    if (rim) {
      ctx.lineWidth = 0.46
      ctx.strokeStyle = darkfield ? 'rgba(207,216,201,.52)' : 'rgba(57,61,57,.67)'
      ctx.stroke()
    }
  }
  const canal = (points, tint, width) => {
    ctx.beginPath()
    for (let i = 0; i < points.length; i++) {
      const p = at(points[i][0], points[i][1])
      if (i) ctx.lineTo(p.x, p.y)
      else ctx.moveTo(p.x, p.y)
    }
    ctx.strokeStyle = tint
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
  }
  if (c.plan.glass) {
    body(0.43, 0.15, 0.33, 0.13, 'rgba(160,102,20,.75)')
    body(0.6, -0.15, 0.31, 0.14, 'rgba(142,88,18,.76)')
    canal(
      [
        [0.08, 0],
        [0.38, 0.027],
        [0.65, -0.024],
        [0.92, 0],
      ],
      'rgba(238,229,176,.82)',
      0.57,
    )
    for (let i = 0; i < 16; i++) {
      const u = 0.1 + i * 0.052,
        v = 0.36 * Math.sin(Math.PI * u)
      canal(
        [
          [u, -v],
          [u + 0.009, -0.04],
          [u + 0.002, v],
        ],
        'rgba(81,65,33,.37)',
        0.4,
      )
    }
  } else if (c.plan.green) {
    for (const u of [0.26, 0.74]) {
      body(u, 0, 0.205, 0.33, 'rgba(107,155,37,.73)')
      for (const v of [-0.18, 0.13]) body(u + v * 0.23, v, 0.146, 0.074, 'rgba(79,114,23,.66)', v * 2.4)
      body(u + 0.024 * side, 0.027 * side, 0.037, 0.061, 'rgba(89,95,37,.65)')
    }
  } else if (c.plan.flag) {
    const section = flagellateSection(c)
    ctx.drawImage(darkfield ? darkArtwork(section, section.width / L, 'cell') : section, -0.51 * L, -0.53 * W, 1.02 * L, 1.06 * W)
  } else if (c.plan.slipper) {
    const division = smoothFraction(c.splitIn / divisionTime)
    const parts = division > 0 ? [0, 1] : [0]
    for (const half of parts) {
      ctx.save()
      const scale = 1 - 0.3 * division
      const shift = (half ? 0.25 : -0.25) * division
      ctx.globalAlpha *= half ? division : 1
      body(0.54 + shift, -0.07 * side, 0.16 * scale, 0.12 * scale, 'rgba(126,127,102,.42)', -0.13)
      for (let pole = 0; pole < 2; pole++) {
        const r = vacuoleRadius(c, pole) * scale
        const u = 0.5 + ((pole ? 0.78 : 0.19) - 0.5) * (1 - 0.5 * division) + shift
        body(u, 0.035 * side, 0.055 * r, 0.09 * r, 'rgba(231,239,222,.58)', 0, true)
      }
      ctx.restore()
    }
    canal(
      [
        [0.15, 0.3 * side],
        [0.26, 0.22 * side],
        [0.42, 0.1 * side],
      ],
      'rgba(101,110,83,.55)',
      0.67,
    )
  } else if (c.plan.bell) {
    body(0.55, -0.07 * side, 0.21, 0.18, 'rgba(161,125,70,.50)')
    canal(
      [
        [0.08, 0.31 * side],
        [0.11, 0.15 * side],
        [0.35, 0.016 * side],
      ],
      'rgba(100,104,77,.63)',
      0.64,
    )
    canal(
      [
        [0.12, -0.34],
        [0.1, 0],
        [0.12, 0.34],
      ],
      'rgba(89,100,83,.59)',
      0.59,
    )
  } else if (c.plan.worm) {
    const gut = []
    for (let i = 1; i < SPINE - 1; i++) gut.push([i / (SPINE - 1), 0.05 * Math.sin(i * 0.8 + c.phase)])
    canal(gut, 'rgba(147,102,49,.66)', 0.098 * W + 0.42)
    body(0.155, 0, 0.07, 0.095, 'rgba(164,159,127,.46)')
  } else if (c.plan.bear && darkfield) {
    // A darkfield section through the gut has one tapering lumen.
    const edges = [[], []]
    for (let i = 0; i <= 16; i++) {
      const t = i / 16, u = .18 + .66*t
      const y = .045*Math.sin(u*8+c.phase)
      const r = .16*Math.sin(Math.PI*t)**.74*(.83+.17*Math.cos(u*27+c.phase))
      edges[0].push(at(u,y-r))
      edges[1].push(at(u,y+r))
    }
    const contour = edges[0].concat(edges[1].reverse())
    ctx.beginPath()
    ctx.moveTo(contour[0].x,contour[0].y)
    for (const p of contour) ctx.lineTo(p.x,p.y)
    ctx.closePath()
    const first=contour[0], last=edges[0][16]
    const fill=ctx.createLinearGradient(first.x,first.y,last.x,last.y)
    fill.addColorStop(0,'rgba(191,155,92,.08)')
    fill.addColorStop(.30,'rgba(190,139,63,.49)')
    fill.addColorStop(.68,'rgba(173,118,49,.42)')
    fill.addColorStop(1,'rgba(186,148,88,.08)')
    ctx.fillStyle=fill;ctx.fill()
  } else if (c.plan.bear) {
    for (let i = 0; i < 5; i++)
      body(0.28 + i * 0.102, 0.05 * Math.sin(c.phase + i * 1.6), 0.096, 0.142, 'rgba(139,89,34,.51)')
  }
}

// The solver supplies equally spaced joints. Use the same continuous tangents
// for both renderers, and limit the radial slope at a taper or a bite.
function wormSpineTangents(nodes, out) {
  for (let i = 0; i < SPINE; i++) {
    const p = nodes[Math.max(0, i - 1)],
      n = nodes[Math.min(SPINE - 1, i + 1)]
    const end = i === 0 || i === SPINE - 1,
      scale = end ? 1 : 0.5
    const before = nodes[i].r - p.r,
      after = n.r - nodes[i].r
    out[i * 3] = (n.x - p.x) * scale
    out[i * 3 + 1] = (n.y - p.y) * scale
    out[i * 3 + 2] = end ? n.r - p.r : before * after > 0 ? (2 * before * after) / (before + after) : 0
  }
  return out
}

function wormCurvePad(c) {
  return c.plan.worm ? (0.5 * c.length) / (SPINE - 1) : 0
}

// The first flagellum point coincides with the last body joint.
function opticalNodeCount(c) {
  return c.nodeCount + (c.plan.flag ? Math.max(0, c.tail.length - 1) : 0)
}
function opticalNode(c, i) {
  return i < c.nodeCount ? c.nodes[i] : c.tail[i - c.nodeCount + 1]
}
function opticalReach(c) {
  let reach = c.bound + wormCurvePad(c)
  if (c.plan.flag) {
    for (const point of c.tail) reach = Math.max(reach, Math.hypot(point.x, point.y) + point.r)
  }
  return reach
}

function traceWormOutline(path, c, tangents) {
  let lastX, lastY, lastTX, lastTY, lastAngle, firstAngle
  for (const side of [1, -1]) {
    for (let j = 0; j < SPINE; j++) {
      const i = side === 1 ? j : SPINE - j - 1,
        p = c.nodes[i]
      const dx = tangents[3 * i],
        dy = tangents[3 * i + 1],
        speed = Math.max(1e-6, Math.hypot(dx, dy))
      // The skin touches a tapering cross section toward its thinner end.
      const taper = clamp(tangents[3 * i + 2] / speed, -1, 1)
      const lateral = side * Math.sqrt(1 - taper * taper)
      const nx = (-taper * dx - lateral * dy) / speed,
        ny = (-taper * dy + lateral * dx) / speed
      const x = p.x + nx * p.r,
        y = p.y + ny * p.r
      const angle = Math.atan2(ny, nx)
      if (j) {
        const handle = Math.hypot(x - lastX, y - lastY) / 3
        path.bezierCurveTo(
          lastX + handle * lastTX,
          lastY + handle * lastTY,
          x - handle * ny,
          y + handle * nx,
          x,
          y,
        )
      } else if (side === 1) {
        path.moveTo(x, y)
        firstAngle = angle
      } else path.arc(p.x, p.y, p.r, lastAngle, angle, true)
      lastX = x
      lastY = y
      lastTX = ny
      lastTY = -nx
      lastAngle = angle
    }
  }
  const head = c.nodes[0]
  path.arc(head.x, head.y, head.r, lastAngle, firstAngle, true)
  path.closePath()
}

let tissueRimCanvas, canvasWormTangents
function drawRim2D(ctx, c, hull, darkfield) {
  const transform = ctx.getTransform(),
    scale = Math.hypot(transform.a, transform.b)
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  const padding = 3 + wormCurvePad(c)
  for (let i = 0; i < c.nodeCount; i++) {
    const n = c.nodes[i],
      r = n.r + padding
    left = Math.min(left, n.x - r)
    right = Math.max(right, n.x + r)
    top = Math.min(top, n.y - r)
    bottom = Math.max(bottom, n.y + r)
  }
  const w = Math.max(1, Math.ceil((right - left) * scale)),
    h = Math.max(1, Math.ceil((bottom - top) * scale))
  tissueRimCanvas ||= slideCanvas()
  if (w > tissueRimCanvas.width) tissueRimCanvas.width = Math.ceil(w / 32) * 32
  if (h > tissueRimCanvas.height) tissueRimCanvas.height = Math.ceil(h / 32) * 32
  const mask = tissueRimCanvas.getContext('2d')
  mask.resetTransform()
  mask.clearRect(0, 0, w + 2, h + 2)
  mask.setTransform(scale, 0, 0, scale, -left * scale, -top * scale)
  mask.globalCompositeOperation = 'source-over'
  mask.strokeStyle = darkfield ? 'rgba(214,228,211,.83)' : 'rgba(63,70,62,.40)'
  mask.lineWidth = 0.54 + Math.min(0.34, c.width * 0.007) + 0.36 / scale
  mask.shadowColor = darkfield ? 'rgba(178,197,143,.24)' : 'rgba(249,250,235,.42)'
  mask.shadowBlur = 0.42 * scale
  mask.shadowOffsetX = -0.6 * scale
  mask.shadowOffsetY = -0.4 * scale
  mask.stroke(hull)
  // Remove the whole filled silhouette, including seams between joined capsules.
  mask.shadowColor = 'transparent'
  mask.globalCompositeOperation = 'destination-out'
  mask.fillStyle = '#000'
  mask.fill(hull)
  ctx.drawImage(tissueRimCanvas, 0, 0, w, h, left, top, w / scale, h / scale)
}

// Both inspection and the Canvas renderer follow the displayed pose.
function tissueOutline(c) {
  const hull = new Path2D()
  let perimeter
  if (c.plan.worm) {
    canvasWormTangents ||= new Float32Array(SPINE * 3)
    traceWormOutline(hull, c, wormSpineTangents(c.nodes, canvasWormTangents))
  } else if (c.membrane) {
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
  return { hull, perimeter }
}

// Draw the optical silhouette from the current pose when WebGL is unavailable.
function drawTissue2D(ctx, c, x, y, darkfield = false) {
  ctx.save()
  if (c.plan.flag && !darkfield) ctx.globalCompositeOperation = 'multiply'
  ctx.translate(x, y)
  ctx.rotate(c.angle)
  if (c.plan.flag && c.tail.length) {
    // The filament transmits the same substrate as the body. A subpixel
    // shaft needs a line profile of its own; a full body rim is too wide.
    ctx.save()
    const opacity = ctx.globalAlpha
    ctx.strokeStyle = darkfield ? 'rgba(217,222,167,.83)' : 'rgba(98,94,68,.72)'
    ctx.lineWidth = 0.45
    for (let i = 1; i < c.tail.length; i++) {
      const a = c.tail[i - 1],
        b = c.tail[i],
        z = (a.z + b.z) * 0.5
      ctx.globalAlpha = opacity * (0.2 + 0.53 * Math.exp(-0.054 * z * z))
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    ctx.restore()
  }
  const { hull, perimeter } = tissueOutline(c)
  drawRim2D(ctx, c, hull, darkfield)
  ctx.save()
  const tone = ctx.createLinearGradient(0, -c.width * 0.53, 0, c.width * 0.56)
  tone.addColorStop(0, darkfield ? 'rgba(175,193,162,.15)' : 'rgba(237,240,229,.48)')
  tone.addColorStop(0.28, darkfield ? 'rgba(125,145,116,.038)' : 'rgba(143,150,140,.29)')
  tone.addColorStop(0.72, darkfield ? 'rgba(125,145,116,.05)' : 'rgba(128,136,126,.33)')
  tone.addColorStop(1, darkfield ? 'rgba(193,207,181,.22)' : 'rgba(65,72,65,.48)')
  ctx.fillStyle = tone
  ctx.fill(hull)
  ctx.clip(hull)
  drawAnatomy2D(ctx, c, darkfield)
  const groups = c.plan.flag ? [] : grainsFor(c)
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
    ctx.fillStyle = c.membrane
      ? k
        ? 'rgba(233,236,219,.64)'
        : 'rgba(71,74,65,.39)'
      : k
        ? c.plan.glass
          ? 'rgba(150,95,26,.56)'
          : c.genes.light > 0.55
            ? 'rgba(83,121,33,.58)'
            : 'rgba(133,104,62,.47)'
        : 'rgba(107,113,92,.35)'
    if (darkfield) ctx.fillStyle = k ? (c.plan.green ? 'rgba(170,202,75,.66)' : 'rgba(204,167,99,.55)') : 'rgba(190,206,181,.30)'
    ctx.fill()
  }
  if (c.membrane)
    for (const g of c.membrane.grains) {
      const r = g.radius
      ctx.beginPath()
      ellipse(ctx, g.x, g.y, r * 1.04, r * 0.97, g.tint * 0.6)
      const shade = ctx.createLinearGradient(g.x - r, g.y - r * 0.5, g.x + r, g.y + r * 0.5)
      shade.addColorStop(0, darkfield ? 'rgba(193,208,172,.48)' : 'rgba(240,242,221,.90)')
      shade.addColorStop(
        0.7,
        g.kind === inclusionType.detritus
          ? 'rgba(106,50,25,.88)'
          : g.kind === inclusionType.nucleus
            ? 'rgba(111,120,111,.68)'
            : 'rgba(201,211,202,.63)',
      )
      shade.addColorStop(1, darkfield ? 'rgba(168,185,157,.27)' : 'rgba(111,118,105,.63)')
      ctx.fillStyle = shade
      ctx.fill()
      if (g.kind === inclusionType.algae) {
        ctx.beginPath()
        ellipse(ctx, g.x + 0.1 * r, g.y + 0.08 * r, 0.8 * r, 0.74 * r, g.tint)
        ctx.fillStyle = darkfield ? 'rgba(168,194,65,.75)' : g.tint > 0.53 ? '#849133' : '#969633'
        ctx.fill()
        ctx.beginPath()
        for (let j = 0; j < 7; j++) {
          const a = j * 2.4 + g.tint,
            d = 0.64 * r * Math.sqrt(j / 7)
          ellipse(ctx, g.x + d * Math.cos(a), g.y + d * Math.sin(a), 0.17 * r, 0.14 * r, a)
        }
        ctx.fillStyle = 'rgba(53,68,20,.69)'
        ctx.fill()
      }
    }
  if (c.plan.bear) {
    const mouth = c.nodes[0],
      bulb = c.nodes[2]
    ctx.beginPath()
    ctx.moveTo(mouth.x + mouth.r, mouth.y)
    ctx.lineTo(bulb.x, bulb.y)
    ctx.strokeStyle = darkfield ? 'rgba(196,191,145,.56)' : 'rgba(88,84,65,.59)'
    ctx.lineWidth = 0.9
    ctx.stroke()
    ctx.beginPath()
    ellipse(ctx, bulb.x, bulb.y, c.length * 0.046, c.width * 0.087)
    ctx.strokeStyle = darkfield ? 'rgba(197,190,141,.53)' : 'rgba(116,106,79,.66)'
    ctx.stroke()
  }
  ctx.restore()
  ctx.restore()
}

const looseArtwork = new WeakMap()
function drawLooseBed(ctx, b, x, y, ratio, darkfield) {
  const source = b.source || b
  let cached = looseArtwork.get(source)
  if (!cached || cached.ratio !== ratio) {
    const g = b.shape
    cached = { ratio, left: g.left - 5, top: g.top - 5, right: g.right + 5, bottom: g.bottom + 5 }
    looseArtwork.set(source, cached)
  }
  const { left, top, right, bottom } = cached
  if (darkfield) {
    cached.dark ||= plantRaster(ratio, left, top, right, bottom, (local) => {
      const piece = { b: { ...b, angle: 0 }, x: 0, y: 0, left, top, right, bottom }
      const passes = scatterPlants(local, [piece], ratio)
      while (!passes.next().done) {
        // Cache the complete fragment before it starts drifting.
      }
    })
  } else cached.bright ||= plantArtwork(b, ratio, left, top, right, bottom)
  placePlant(ctx, b, x, y, darkfield ? cached.dark : cached.bright)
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
      ctx.fillStyle = ['rgba(119,132,103,.24)', 'rgba(83,100,75,.43)', 'rgba(64,85,63,.58)'][plane]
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
      ? 'rgba(125,78,32,.78)'
      : 'rgba(' + Math.round(105 + 35 * f.chemistry) + ',135,48,.72)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(219,226,190,.72)'
    ctx.lineWidth = 0.43
    ctx.stroke()
  }
}

function drawSlide(ctx, pond, gpu, view, field, darkfield = false) {
  const w = pond.width,
    h = pond.height
  if (!gpu && field && !darkfield) {
    // Give the Canvas material the same local illumination as the GPU sampler.
    ctx.save()
    ctx.resetTransform()
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(field, 0, 0)
    ctx.restore()
  } else ctx.clearRect(0, 0, w, h)
  ctx.save()
  if (darkfield) ctx.globalCompositeOperation = 'screen'
  const ratio = ctx.canvas.width / view.width
  for (const b of pond.beds)
    if (b.loose)
      bedImages(
        b,
        w,
        h,
        view.left - 12,
        view.top - 12,
        view.left + view.width + 12,
        view.top + view.height + 12,
        (x, y) => drawLooseBed(ctx, b, x, y, ratio, darkfield),
      )
  if (!gpu) {
    drawSuspension2D(ctx, pond)
    for (const colony of pond.volvox || []) drawVolvox2D(ctx, colony, pond, view, darkfield)
  }
  if (!gpu)
    for (const c of pond.remnants) {
      ctx.save()
      ctx.globalAlpha = c.fade
      aroundEdges(
        c.x,
        c.y,
        opticalReach(c) + 3,
        w,
        h,
        (x, y) => drawTissue2D(ctx, c, x, y, darkfield),
        c.entry?.axis,
        view,
      )
      ctx.restore()
    }
  for (const c of pond.cells) {
    if (gpu && !c.feet && !c.plan.slipper && !c.stalk) continue
    aroundEdges(
      c.x,
      c.y,
      Math.max(opticalReach(c) + 3, c.stalk ? c.stalk.length + c.length : 0),
      w,
      h,
      (x, y) => {
        appendages(ctx, c, x, y, pond, darkfield)
        if (!gpu) drawTissue2D(ctx, c, x, y, darkfield)
      },
      c.entry?.axis,
      view,
    )
  }
  ctx.restore()
}
