'use strict'

const substrate = document.getElementById('substrate')
const waterCanvas = document.getElementById('water')
const tissueCanvas = document.getElementById('tissue')
const stage = document.querySelector('main')
const slideField = document.getElementById('slide-field')
const slideCover = document.getElementById('slide-cover')
const ground = substrate.getContext('2d', { alpha: false })
const water = waterCanvas.getContext('2d')
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
const phone = isPhoneScreen(
  screen.width,
  screen.height,
  navigator.maxTouchPoints,
  matchMedia('(pointer: coarse)').matches,
)
const forceWaterBear = new URLSearchParams(location.search).get('tardigrade') === '1'
const stepTime = 1 / 30,
  displayTime = 1000 / 60
let pond,
  incoming,
  preparedField,
  view,
  tissue = Tissue.open(tissueCanvas),
  poses = new SlideFrames()
let lastTime = null,
  nextPaint = null,
  remainder = 0,
  settlingSteps = 0,
  settlingTimer = 0,
  frame = 0,
  resizeKey = '',
  resizeTimer

let slideChange = 'idle'

function wipeSlide(leaving, finished) {
  const duration = leaving ? 240 : 310
  let previous,
    elapsed = 0
  function position(progress) {
    const t = progress * progress * (3 - 2 * progress)
    const cover = leaving ? 1 - t : -t
    const drift = leaving ? -t : 1 - t
    slideCover.style.transform = 'translateX(' + 100 * cover + '%)'
    slideField.style.transform = 'translateX(' + 3 * drift + '%)'
  }
  function advance(now) {
    // Start on the first display frame. A busy first paint on WebKit must not
    // count as a whole transition while the cover is still on the glass.
    if (previous !== undefined) elapsed += Math.min(now - previous, 40)
    previous = now
    position(Math.min(1, elapsed / duration))
    if (elapsed < duration) requestAnimationFrame(advance)
    else finished()
  }
  position(0)
  slideCover.hidden = false
  requestAnimationFrame(advance)
}

document.querySelector('.new-slide').addEventListener('click', (event) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  if (!view || slideChange !== 'idle') return
  slideChange = 'preparing'
  prepareSlide()
})

function revealSlide() {
  if (slideChange !== 'covered') return
  slideChange = 'arriving'
  wipeSlide(false, () => {
    slideCover.hidden = true
    slideCover.style.transform = ''
    slideField.style.transform = ''
    slideChange = 'idle'
  })
}

function isPhoneScreen(width, height, touches, coarse) {
  return (touches > 0 || coarse) && Math.min(width, height) <= 720
}

// Use the same optical sampling budget on every device. A 3× phone may
// spend its budget on the full Retina surface of a smaller viewport.
function drawingRatio(width, height, dpr) {
  return Math.min(dpr || 1, Math.sqrt(2400000 / Math.max(1, width * height)))
}
function paint(scene = pond) {
  if (!scene) return
  drawSlide(water, scene, Boolean(tissue), view)
  if (tissue) tissue.draw(scene, view)
}
function drawField() {
  drawSubstrate(ground, pond, tissue, view)
  paint()
}
function fit() {
  const rect = stage.getBoundingClientRect(),
    dpr = window.devicePixelRatio || 1
  const key = [rect.width, rect.height, dpr].join(',')
  if (!rect.width || !rect.height || key === resizeKey) return
  resizeKey = key
  view = slideView(rect.width, rect.height, phone)
  const { width: w, height: h } = view
  for (const sample of [pond, incoming]) {
    if (sample && Math.abs(sample.width - w) + Math.abs(sample.height - h) > 1e-6) sample.resize(w, h)
  }
  const ratio = drawingRatio(rect.width, rect.height, dpr)
  for (const canvas of [substrate, waterCanvas, tissueCanvas]) {
    canvas.width = Math.max(1, Math.round(rect.width * ratio))
    canvas.height = Math.max(1, Math.round(rect.height * ratio))
  }
  const sx = substrate.width / view.width,
    sy = substrate.height / view.height
  for (const ctx of [ground, water]) ctx.setTransform(sx, 0, 0, sy, -view.left * sx, -view.top * sy)
  if (pond) {
    poses = new SlideFrames()
    drawField()
  } else if (!incoming) prepareSlide()
}
function queueFit() {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(fit, 70)
}
function prepareSlide() {
  clearTimeout(settlingTimer)
  incoming = new Pond(view.width, view.height, crypto.getRandomValues(new Uint32Array(1))[0], {
    tardigrade: forceWaterBear,
  })
  settlingSteps = Math.round(4 / stepTime)
  settle()
}

function settle() {
  if (!incoming || document.hidden) return
  // Warm up the incoming drop while the current one is still moving.
  const deadline = performance.now() + 8
  while (settlingSteps > 0) {
    incoming.step(stepTime)
    settlingSteps--
    if (performance.now() >= deadline) break
  }
  if (settlingSteps > 0) {
    settlingTimer = setTimeout(settle, 0)
    return
  }
  if (slideChange === 'preparing' && pond) startWipe()
  else if (slideChange !== 'leaving') presentSlide()
}

function startWipe() {
  // Bake the new substrate before moving the cover. The current slide stays
  // on screen while a plant-heavy field is being drawn.
  const canvas = document.createElement('canvas')
  canvas.width = substrate.width
  canvas.height = substrate.height
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.setTransform(ground.getTransform())
  drawSubstrate(ctx, incoming, tissue, view)
  if (tissue) {
    tissue.substrate(substrate)
    tissue.draw(poses.sample(pond, Math.min(1, remainder / stepTime)), view)
  }
  preparedField = { canvas, view, renderer: tissue }
  slideChange = 'leaving'
  wipeSlide(true, () =>
    requestAnimationFrame(() => {
      slideChange = 'covered'
      presentSlide()
    }),
  )
}

function presentSlide() {
  if (!incoming || document.hidden) return
  pond = incoming
  incoming = null
  poses = new SlideFrames()
  if (preparedField?.view === view && preparedField.renderer === tissue) {
    ground.save()
    ground.resetTransform()
    ground.globalCompositeOperation = 'copy'
    ground.drawImage(preparedField.canvas, 0, 0)
    ground.restore()
    if (tissue) tissue.substrate(preparedField.canvas)
    paint()
  } else drawField()
  if (preparedField) {
    preparedField.canvas.width = preparedField.canvas.height = 0
    preparedField = null
  }
  if (slideChange === 'preparing') slideChange = 'covered'
  revealSlide()
  resume()
}
function animate(now) {
  if (document.hidden) return
  const elapsed = lastTime === null ? displayTime : now - lastTime
  if (lastTime !== null)
    remainder += Math.min(0.24, (now - lastTime) / 1000) * (reduceMotion.matches ? 0.33 : 1)
  lastTime = now
  const steps = Math.floor((remainder + 1e-9) / stepTime)
  for (let i = 0; i < steps; i++) {
    if (i === steps - 1) poses.capture(pond)
    pond.step(stepTime)
  }
  remainder = Math.max(0, remainder - steps * stepTime)
  if (nextPaint === null) nextPaint = now
  // A 60 Hz display can round alternate callbacks to 16 and 17 ms. Every
  // one is a display frame there; only faster refresh rates need throttling.
  if (elapsed >= displayTime - 2 || now + 1 >= nextPaint) {
    paint(poses.sample(pond, Math.min(1, remainder / stepTime)))
    if (elapsed >= displayTime - 2) nextPaint = now + displayTime
    else nextPaint += Math.max(1, Math.floor((now + 1 - nextPaint) / displayTime) + 1) * displayTime
  }
  frame = requestAnimationFrame(animate)
}
function resume() {
  cancelAnimationFrame(frame)
  lastTime = nextPaint = null
  remainder = 0
  poses.previousTime = null
  if (pond && !document.hidden) frame = requestAnimationFrame(animate)
}
tissueCanvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault()
  tissue = null
  paint()
})
tissueCanvas.addEventListener('webglcontextrestored', () => {
  tissue = Tissue.open(tissueCanvas)
  if (pond) drawField()
})
new ResizeObserver(queueFit).observe(stage)
window.addEventListener('resize', queueFit)
document.addEventListener('visibilitychange', () => {
  clearTimeout(settlingTimer)
  resume()
  settle()
})
fit()
