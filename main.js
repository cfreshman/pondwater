'use strict'

// Previously shared fragments have no role in a fresh drop.
if (location.hash) history.replaceState(null, '', location.pathname + location.search)

const substrate = document.getElementById('substrate')
const waterCanvas = document.getElementById('water')
const tissueCanvas = document.getElementById('tissue')
const stage = document.querySelector('main')
const inspection = new Inspection(stage)
const slideField = document.getElementById('slide-field')
const slideCover = document.getElementById('slide-cover')
const ground = substrate.getContext('2d', { alpha: false })
const water = waterCanvas.getContext('2d')
const darkSubstrate = document.getElementById('dark-substrate')
const illuminationSwitch = document.querySelector('.illumination')
let darkfield = false, darkPlateReady = false, brightPlateReady = false
try { darkfield = localStorage.getItem('pondwater.illumination') === 'darkfield' } catch {}
const phone = isPhoneScreen(
  screen.width,
  screen.height,
  navigator.maxTouchPoints,
  matchMedia('(pointer: coarse)').matches,
)
const forceWaterBear = new URLSearchParams(location.search).get('tardigrade') === '1'
const stepTime = 1 / 30,
  displayTime = 1000 / 60
const upcoming = new SlideQueue(presentSlide)
let pond,
  view,
  tissue = Tissue.open(tissueCanvas),
  poses = new SlideFrames()
let lastTime = null,
  nextPaint = null,
  remainder = 0,
  frame = 0,
  resizeKey = '',
  resizeTimer

let slideChange = 'idle'

function showIllumination() {
  const field = upcoming.setDarkfield(darkfield)
  if (field) exposeField(field)
  // A direct darkfield exposure reuses the transmitted-light texture.
  else if (!darkfield && brightPlateReady) tissue?.substrate(substrate)
  document.documentElement.classList.toggle('darkfield', darkfield)
  illuminationSwitch.textContent = darkfield ? 'brightfield' : 'darkfield'
  illuminationSwitch.setAttribute('aria-label', 'Switch to ' + illuminationSwitch.textContent)
}
showIllumination()
illuminationSwitch.addEventListener('click', () => {
  darkfield = !darkfield
  showIllumination()
  try {
    localStorage.setItem('pondwater.illumination', darkfield ? 'darkfield' : 'brightfield')
  } catch {}
  if (pond) paint(poses.sample(pond, Math.min(1, remainder / stepTime)))
})

function wipeSlide(leaving, finished) {
  const duration = leaving ? 240 : 310
  let previous = performance.now(),
    elapsed = leaving ? displayTime / 2 : 0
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
    elapsed += clamp(now - previous, 0, 40)
    previous = now
    position(Math.min(1, elapsed / duration))
    if (elapsed < duration) requestAnimationFrame(advance)
    else finished()
  }
  position(elapsed / duration)
  slideCover.hidden = false
  if (leaving && slideCover.animate) {
    // Both layers are already on screen. Let the compositor carry the
    // outgoing glass even if the simulation briefly misses a frame.
    const timing = { duration: duration - elapsed, easing: 'cubic-bezier(.333,0,.667,1)', fill: 'forwards' }
    const cover = slideCover.animate({ transform: [slideCover.style.transform, 'translateX(0%)'] }, timing)
    const drift = slideField.animate({ transform: [slideField.style.transform, 'translateX(-3%)'] }, timing)
    const complete = () => {
      position(1)
      cover.cancel()
      drift.cancel()
      finished()
    }
    cover.finished.then(complete, complete)
    return
  }
  requestAnimationFrame(advance)
}

document.querySelector('.new-slide').addEventListener('click', (event) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  if (!view || slideChange !== 'idle') return
  inspection.clearSlide()
  // Start moving on this tap. Preparing a pond never runs on the input path.
  slideChange = 'leaving'
  wipeSlide(true, () =>
    requestAnimationFrame(() => {
      slideChange = 'covered'
      presentSlide()
    }),
  )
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
function exposeField(field) {
  let ctx = ground
  if (darkfield) {
    if (darkSubstrate.width !== substrate.width) darkSubstrate.width = substrate.width
    if (darkSubstrate.height !== substrate.height) darkSubstrate.height = substrate.height
    ctx = darkSubstrate.getContext('2d', { alpha: false })
    ctx.setTransform(ground.getTransform())
  }
  if (field) {
    ctx.save()
    ctx.resetTransform()
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(field, 0, 0)
    ctx.restore()
    releaseField(field)
    if (darkfield) tissue?.viewport()
    else tissue?.substrate(substrate)
  } else drawSubstrate(ctx, pond, tissue, view, darkfield)
  if (darkfield) darkPlateReady = true
  else brightPlateReady = true
}
function paint(scene = pond) {
  if (!scene) return
  if (!(darkfield ? darkPlateReady : brightPlateReady)) exposeField()
  drawSlide(water, scene, Boolean(tissue), view, substrate, darkfield)
  if (tissue) tissue.draw(scene, view, darkfield)
  if (slideChange !== 'leaving' && slideChange !== 'covered') inspection.present(scene, darkfield)
}

function drawField(field, opposite) {
  brightPlateReady = darkPlateReady = false
  exposeField(field)
  upcoming.prepareAlternate(pond, opposite)
  paint()
}
function fit() {
  const rect = stage.getBoundingClientRect(),
    dpr = window.devicePixelRatio || 1
  const key = [rect.width, rect.height, dpr].join(',')
  if (!rect.width || !rect.height || key === resizeKey) return
  resizeKey = key
  view = slideView(rect.width, rect.height, phone)
  inspection.fit(rect, view)
  const { width: w, height: h } = view
  if (pond && Math.abs(pond.width - w) + Math.abs(pond.height - h) > 1e-6) pond.resize(w, h)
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
  }
  configureSlides()
}
function queueFit() {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(fit, 70)
}
function configureSlides() {
  if (view)
    upcoming.configure(view, substrate.width, substrate.height, Boolean(tissue), !pond, forceWaterBear)
}

function presentSlide() {
  if (document.hidden || slideChange === 'leaving' || (pond && slideChange !== 'covered')) return
  const slide = upcoming.take()
  if (!slide) return
  pond = slide.pond
  poses = new SlideFrames()
  drawField(slide.field, slide.opposite)
  revealSlide()
  resume()
}
function animate(now) {
  if (document.hidden) return
  const elapsed = lastTime === null ? displayTime : now - lastTime
  if (lastTime !== null) remainder += Math.min(0.24, elapsed / 1000) * (inspection.selected ? 0.25 : 1)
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
  configureSlides()
})
tissueCanvas.addEventListener('webglcontextrestored', () => {
  tissue = Tissue.open(tissueCanvas)
  if (pond) drawField()
  configureSlides()
})
new ResizeObserver(queueFit).observe(stage)
window.addEventListener('resize', queueFit)
document.addEventListener('visibilitychange', () => {
  resume()
  upcoming.schedule()
  presentSlide()
})
fit()
