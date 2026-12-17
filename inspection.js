'use strict'

// These are representative taxa for the forms on the slide.
const specimens = {
  tardigrade: ['Water bear', 'Tardigrada',
    'A tardigrade walks on eight legs, hooking its curved claws into the surface with each step.'],
  bell: ['Bell animalcule', 'Vorticella',
    'Tiny hairs sweep food into the bell. A touch makes its stalk coil like a spring.'],
  ciliate: ['Slipper ciliate', 'Paramecium',
    'Rows of beating cilia propel the cell and sweep food into a groove along its side.'],
  amoeba: ['Amoeba', 'Amoebozoa',
    'The cell extends temporary arms called pseudopods to crawl and surround prey.'],
  worm: ['Roundworm', 'Nematoda',
    'Waves of muscle contractions pass from head to tail, pushing the worm forward.'],
  flagellate: ['Green flagellate', 'Euglena',
    'A whiplike flagellum propels the cell. Its green chloroplasts capture sunlight.'],
  golden: ['Golden flagellate', 'Chrysophyceae',
    'Golden pigments help this cell collect light. It can also feed on bacteria as it swims.'],
  diatom: ['Boat-shaped diatom', 'Navicula',
    'Its glassy shell has two halves that fit like a box and lid. A narrow slit helps the cell glide.'],
  desmid: ['Desmid', 'Cosmarium',
    'The two green halves belong to a single cell. Its nucleus sits in the narrow bridge between them.'],
  volvox: ['Globe alga', 'Volvox',
    'A hollow sphere of green cells rolls through the water. Daughter colonies grow inside.'],
  bacterium: ['Rod-shaped bacterium', 'Bacteria',
    'This single cell absorbs dissolved nutrients. Its short runs and sudden turns help it find food.'],
  thread: ['Spiral water silk', 'Spirogyra',
    'Each thread is a chain of cells. The green ribbons spiraling through them are chloroplasts.'],
  branch: ['Branched green alga', 'Cladophora',
    'Side branches grow from the joints between cells. The filaments can tangle into thick green mats.'],
  sheet: ['Waterweed leaf', 'Elodea',
    'The lines in this leaf fragment are cell walls. The little green bodies inside each cell capture light.'],
  colonies: ['Green algal colony', 'Sphaerocystis',
    'A clear layer of jelly holds these green cells together. Small groups form as the cells divide.'],
  shell: ['Diatom shell', 'Bacillariophyceae',
    'A diatom builds its shell from silica. The fine rows of pores can remain visible long after the cell dies.'],
}

function specimenKind(c) {
  if (c.shape) {
    if (c.shape.strands) return 'thread'
    if (c.shape.shells) return c.shape.shells.length ? 'shell' : null
    return c.kind
  }
  if (!c.plan) return c.radius ? 'volvox' : 'bacterium'
  return c.plan.golden > 0.5 ? 'golden' : c.genes.form
}

function specimenReach(c) {
  if (c.radius) return c.radius
  if (!c.plan) return 0.65 * Math.sqrt(c.value) * c.aspect
  return Math.max(opticalReach(c), c.stalk ? c.stalk.length + c.length : 0)
}

function specimenPaths(c, scene) {
  if (!c.plan) {
    const hull = new Path2D()
    const r = c.radius || 0.65 * Math.sqrt(c.value)
    hull.ellipse(0, 0, c.radius || r * c.aspect, r, 0, 0, TAU)
    return { hull }
  }
  const { hull } = tissueOutline(c)
  if (!c.stalk && !c.tail.length && !c.feet) return { hull }
  const thread = new Path2D()
  if (c.stalk) traceStalk(thread, c, scene)
  if (c.tail.length) {
    thread.moveTo(c.tail[0].x, c.tail[0].y)
    for (let i = 1; i < c.tail.length; i++) thread.lineTo(c.tail[i].x, c.tail[i].y)
  }
  if (c.feet) {
    for (const foot of c.feet) {
      const tip = c.nodes[foot.tip], knee = c.nodes[tip.parent]
      const a = Math.atan2(tip.y - knee.y, tip.x - knee.x)
      for (const side of [-1, 1]) {
        thread.moveTo(tip.x, tip.y)
        thread.lineTo(tip.x + Math.cos(a + side * 0.7) * c.length * 0.05,
          tip.y + Math.sin(a + side * 0.7) * c.length * 0.05)
      }
    }
  }
  return { hull, thread }
}

// The pointer and the spotlight use the same pose, including the copies
// visible on the other side of the slide during a boundary crossing.
function pickSpecimen(ctx, scene, x, y, pixel, touch) {
  let closest = null, distance = Infinity
  const padding = pixel * (touch ? 9 : 1.5)
  ctx.lineJoin = ctx.lineCap = 'round'
  for (const group of [scene.cells, scene.volvox, scene.microbes?.agents || []]) {
    if (closest && group === scene.microbes?.agents) break
    for (let i = group.length - 1; i >= 0; i--) {
      const c = group[i]
      const microbe = !c.plan && !c.radius
      if (microbe && c.value <= 0.012) continue
      const dx = c.entry?.axis === 'x' ? x - c.x : offset(x - c.x, scene.width)
      const dy = c.entry?.axis === 'y' ? y - c.y : offset(y - c.y, scene.height)
      const pad = microbe ? pixel * (touch ? 2 : 0.35) : Math.max(padding, c.plan?.fringe ? 3 : 0)
      const reach = specimenReach(c) + pad
      const d2 = dx * dx + dy * dy
      if (d2 > reach * reach) continue
      const co = Math.cos(c.angle), si = Math.sin(c.angle)
      const px = dx * co + dy * si, py = dy * co - dx * si
      const { hull, thread } = specimenPaths(c, scene)
      ctx.lineWidth = 2 * pad
      if (ctx.isPointInPath(hull, px, py)) return c
      if (d2 < distance && (ctx.isPointInStroke(hull, px, py) || (thread && ctx.isPointInStroke(thread, px, py)))) {
        closest = c
        distance = d2
      }
    }
  }
  return closest
}

// A single patch can contain several independent strands, colonies or shells.
// Keep their paths in plant coordinates, shared by every wrap and every pose.
const plantPaths = new WeakMap()
function plantSpecimens(plant) {
  const g = plant.shape
  if (plantPaths.has(g)) return plantPaths.get(g)
  const parts = []
  function place(hull, item) {
    const placed = new Path2D()
    const co = Math.cos(item.angle), si = Math.sin(item.angle)
    placed.addPath(hull, { a: co, b: si, c: -si, d: co, e: item.x, f: item.y })
    parts.push(placed)
  }
  if (g.strands) {
    for (const strand of g.strands) place(strandOutline(strand), strand)
  } else if (plant.kind === 'branch') {
    parts.push(branchWalls(g.spans))
  } else if (g.cells) {
    const leaf = new Path2D()
    for (const cell of g.cells) traceLeafCell(leaf, cell)
    parts.push(leaf)
  } else if (g.colonies) {
    for (const c of g.colonies) {
      const hull = new Path2D()
      hull.ellipse(c.x, c.y, c.radius * 1.04, c.radius * c.aspect, c.angle, 0, TAU)
      parts.push(hull)
    }
  } else {
    for (const s of g.shells) place(diatomOutline(s.half, s.width), s)
  }
  plantPaths.set(g, parts)
  return parts
}

function pickPlant(ctx, scene, x, y, pixel, touch) {
  const pad = pixel * (touch ? 6 : 1)
  ctx.lineWidth = 2 * pad
  let best = null, bestDepth = Infinity, direct = false
  for (const plant of scene.beds) {
    bedImages(plant, scene.width, scene.height, x - pad, y - pad, x + pad, y + pad, (cx, cy, co, si) => {
      const px = (x - cx) * co + (y - cy) * si
      const py = (y - cy) * co - (x - cx) * si
      const depth = Math.abs(plantHeight(plant, px, py))
      for (const hull of plantSpecimens(plant)) {
        const inside = ctx.isPointInPath(hull, px, py)
        if (!inside && (direct || !ctx.isPointInStroke(hull, px, py))) continue
        // At a crossing, prefer a direct hit, then the sharper plant.
        if (inside === direct && depth > bestDepth) continue
        best = { plant: plant.source || plant, hull, px, py }
        bestDepth = depth
        direct = inside
      }
    })
  }
  return best
}

function findSpecimen(scene, target) {
  const source = target.plant || target
  const group = target.plant ? scene.beds
    : target.plan ? scene.cells
    : target.radius ? scene.volvox
    : scene.microbes?.agents
  return group?.find((c) => (c.source || c) === source && (c.value === undefined || c.value > 0.012))
}

// Start at the top. Once the card is readable, leave it there until the
// specimen needs that space. A little slack prevents repeated swaps at a seam.
function cardCorner(current, topClearance, bottomClearance) {
  if (!current) return topClearance < 0 && bottomClearance > topClearance ? 'bottom' : 'top'
  if (current === 'top' && topClearance < 0 && bottomClearance > topClearance + 8) return 'bottom'
  if (current === 'bottom' && bottomClearance < 0 && topClearance > bottomClearance + 8) return 'top'
  return current
}

class Inspection {
  constructor(stage) {
    this.stage = stage
    this.shade = document.getElementById('shade')
    this.ctx = this.shade.getContext('2d')
    this.card = document.getElementById('specimen')
    document.getElementById('close-specimen').addEventListener('click', () => this.close())
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.selected) this.close()
    })
    stage.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'touch') this.pointer = { x: event.clientX, y: event.clientY }
    })
    stage.addEventListener('pointerleave', () => {
      this.pointer = null
      this.stage.classList.remove('over-organism')
    })
    // Remember what was under the finger at press time. A fast swimmer can
    // move its entire body length between pointerdown and click.
    stage.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0) return
      this.press = { target: this.hit(event.clientX, event.clientY, event.pointerType === 'touch', true) }
    })
    stage.addEventListener('pointercancel', () => { this.press = null })
    stage.addEventListener('click', (event) => {
      const target = this.press ? this.press.target : this.hit(event.clientX, event.clientY, false, true)
      this.press = null
      if (!this.scene) return
      if (!target || this.selected === target || (target.plant && target.hull === this.selected?.hull))
        return this.close()
      const c = findSpecimen(this.scene, target)
      if (c) this.open(c, target)
    })
  }

  fit(rect, view) {
    this.rect = rect
    this.view = view
    this.side = null
    if (this.selected) this.size()
  }

  size() {
    const ratio = Math.min(1.5, drawingRatio(this.rect.width, this.rect.height, window.devicePixelRatio))
    this.shade.width = Math.round(this.rect.width * ratio)
    this.shade.height = Math.round(this.rect.height * ratio)
    this.cardTop = document.getElementById('review-badge').getBoundingClientRect().bottom - this.rect.top + 12
    this.cardBottom = this.rect.height - 48
    this.card.style.maxHeight = Math.max(0, this.cardBottom - this.cardTop) + 'px'
    this.cardWidth = this.card.offsetWidth
    this.cardHeight = this.card.offsetHeight
  }

  hit(clientX, clientY, touch, includePlants = false) {
    if (!this.scene) return null
    const { rect, view } = this
    const pixel = view.width / rect.width
    const x = view.left + (clientX - rect.left) * pixel
    const y = view.top + (clientY - rect.top) * view.height / rect.height
    const c = pickSpecimen(this.ctx, this.scene, x, y, pixel, touch)
    if (c) return c.source || c
    return includePlants ? pickPlant(this.ctx, this.scene, x, y, pixel, touch) : null
  }

  open(c, target = c.source || c) {
    const [common, taxon, description] = specimens[specimenKind(c)]
    this.selected = target
    document.getElementById('common-name').textContent = common
    document.getElementById('taxon').textContent = taxon
    document.getElementById('description').textContent = description
    this.card.hidden = this.shade.hidden = false
    this.stage.classList.add('inspecting')
    this.side = null
    this.size()
    this.illuminate(c)
  }

  close() {
    if (!this.selected) return
    this.selected = null
    this.stage.classList.remove('inspecting')
    this.card.hidden = this.shade.hidden = true
    this.shade.width = this.shade.height = 1
  }

  clearSlide() {
    this.close()
    this.scene = this.press = null
    this.stage.classList.remove('over-organism')
  }

  present(scene, dark) {
    const lightingChanged = dark !== this.dark
    this.scene = scene
    this.dark = dark
    if (this.pointer) {
      const hover = this.hit(this.pointer.x, this.pointer.y, false)
      this.stage.classList.toggle('over-organism', Boolean(hover))
    }
    if (!this.selected) return
    const c = findSpecimen(scene, this.selected)
    if (!c) return this.close()
    if (this.selected.plant && !c.loose && this.side && !lightingChanged) return
    this.illuminate(c)
  }

  illuminate(c) {
    const { ctx, shade, view, scene } = this
    const pixel = view.width / this.rect.width
    const { hull, thread } = this.selected.plant ? this.selected : specimenPaths(c, scene)
    const fringe = c.plan?.fringe ? 3.8 : 0
    ctx.save()
    ctx.clearRect(0, 0, shade.width, shade.height)
    ctx.fillStyle = this.dark ? 'rgba(0,0,0,.77)' : 'rgba(0,0,0,.65)'
    ctx.fillRect(0, 0, shade.width, shade.height)
    ctx.scale(shade.width / view.width, shade.height / view.height)
    ctx.translate(-view.left, -view.top)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = ctx.strokeStyle = '#000'
    ctx.lineCap = ctx.lineJoin = 'round'
    const draw = (x, y) => {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(c.angle)
      ctx.fill(hull)
      // Soften only the margin around the moving silhouette.
      ctx.shadowBlur = 5 * shade.width / this.rect.width
      ctx.shadowColor = '#000'
      ctx.lineWidth = 2 * (pixel + fringe)
      ctx.stroke(hull)
      if (thread) {
        ctx.lineWidth = 2 * pixel + 1
        ctx.stroke(thread)
      }
      ctx.restore()
    }
    const margin = fringe + 9 * pixel
    if (this.selected.plant) {
      bedImages(c, scene.width, scene.height, view.left - margin, view.top - margin,
        view.left + view.width + margin, view.top + view.height + margin, draw)
    } else {
      aroundEdges(c.x, c.y, specimenReach(c) + margin, scene.width, scene.height, draw, c.entry?.axis, view)
    }
    ctx.restore()
    this.position(c)
  }

  position(c) {
    const { rect, view, cardWidth: w, cardHeight: h } = this
    const scale = rect.width / view.width
    const left = rect.width - w - 12, top = this.cardTop, bottom = this.cardBottom - h
    let upper = Infinity, lower = Infinity
    function avoid(x, y, radius) {
      const px = (x - view.left) * scale, py = (y - view.top) * scale
      const dx = Math.max(left - px, px - left - w)
      upper = Math.min(upper, Math.max(dx, top - py, py - top - h) - radius)
      lower = Math.min(lower, Math.max(dx, bottom - py, py - bottom - h) - radius)
    }
    if (this.selected.plant) {
      // A long filament may cross both corners. Protect the section tapped.
      const point = bedToWorld(c, this.selected.px, this.selected.py)
      avoid(wrap(point.x, this.scene.width), wrap(point.y, this.scene.height), 14)
    } else {
      const { width, height } = this.scene
      const reach = specimenReach(c)
      aroundEdges(c.x, c.y, reach, width, height, (x, y) => {
        if (!c.plan) return avoid(x, y, reach * scale + 8)
        // Check the bent body itself. A long worm can be beside the card
        // even when its enclosing circle covers most of the card.
        const count = opticalNodeCount(c)
        for (let i = 0; i < count; i++) {
          const n = opticalNode(c, i)
          avoid(x + n.x * c.cos - n.y * c.sin, y + n.x * c.sin + n.y * c.cos, n.r * scale + 8)
        }
        if (c.stalk)
          avoid(x + offset(c.stalk.x - c.x, width), y + offset(c.stalk.y - c.y, height), 8)
      }, c.entry?.axis, view)
    }
    const next = cardCorner(this.side, upper, lower)
    if (next === this.side || (this.side && this.card.matches(':active'))) return
    this.side = next
    const y = next === 'top' ? top : bottom
    this.card.style.transform = 'translate(' + (rect.left + left) + 'px,' + (rect.top + y) + 'px)'
  }
}
