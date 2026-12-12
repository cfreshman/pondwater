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
}

function specimenKind(c) {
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

function findSpecimen(scene, target) {
  const group = target.plan ? scene.cells : target.radius ? scene.volvox : scene.microbes?.agents
  return group?.find((c) => (c.source || c) === target && (c.value === undefined || c.value > 0.012))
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
      this.press = { target: this.hit(event.clientX, event.clientY, event.pointerType === 'touch') }
    })
    stage.addEventListener('pointercancel', () => { this.press = null })
    stage.addEventListener('click', (event) => {
      const target = this.press ? this.press.target : this.hit(event.clientX, event.clientY, false)
      this.press = null
      if (!this.scene) return
      if (!target || this.selected === target) return this.close()
      const c = findSpecimen(this.scene, target)
      if (c) this.open(c)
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
    this.cardWidth = this.card.offsetWidth
    this.cardHeight = this.card.offsetHeight
  }

  hit(clientX, clientY, touch) {
    if (!this.scene) return null
    const { rect, view } = this
    const pixel = view.width / rect.width
    const c = pickSpecimen(this.ctx, this.scene, view.left + (clientX - rect.left) * pixel,
      view.top + (clientY - rect.top) * view.height / rect.height, pixel, touch)
    return c?.source || c
  }

  open(c) {
    const [common, taxon, description] = specimens[specimenKind(c)]
    this.selected = c.source || c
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
    this.scene = scene
    this.dark = dark
    if (this.pointer) {
      const hover = this.hit(this.pointer.x, this.pointer.y, false)
      this.stage.classList.toggle('over-organism', Boolean(hover))
    }
    if (!this.selected) return
    const c = findSpecimen(scene, this.selected)
    if (!c) return this.close()
    this.illuminate(c)
  }

  illuminate(c) {
    const { ctx, shade, view, scene } = this
    const pixel = view.width / this.rect.width
    const { hull, thread } = specimenPaths(c, scene)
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
    aroundEdges(c.x, c.y, specimenReach(c) + fringe + 9 * pixel, scene.width, scene.height, (x, y) => {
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
    }, c.entry?.axis, view)
    ctx.restore()
    this.position(c)
  }

  position(c) {
    if (this.side && this.card.matches(':hover')) return
    const { rect, view, cardWidth: w, cardHeight: h } = this
    const scale = rect.width / view.width
    const x = (c.x - view.left) * scale, y = (c.y - view.top) * scale
    const extent = c.plan
      ? (c.stalk?.length || 0) + (c.plan.flag ? 1.75 : 0.55) * c.length
      : c.radius || 4
    const gap = extent * scale + 18
    const right = rect.width - w - 12, bottom = rect.height - h - 48
    const room = { right: right - x, left: x - 12 - w, below: bottom - y, above: y - 12 - h }
    const order = rect.width > rect.height ? ['right', 'left', 'below', 'above'] : ['below', 'above', 'right', 'left']
    if (!this.side || room[this.side] < gap - 8) {
      this.side = order.find((s) => room[s] >= gap) || order.reduce((a, b) => room[a] > room[b] ? a : b)
    }
    const left = this.side === 'left' ? x - w - gap : this.side === 'right' ? x + gap : x - w / 2
    const top = this.side === 'above' ? y - h - gap : this.side === 'below' ? y + gap : y - h / 2
    this.card.style.transform = 'translate(' + Math.round(rect.left + clamp(left, 12, right)) + 'px,' +
      Math.round(rect.top + clamp(top, 12, bottom)) + 'px)'
  }
}
