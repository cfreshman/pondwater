'use strict'

const substrate = document.getElementById('substrate')
const waterCanvas = document.getElementById('water')
const tissueCanvas = document.getElementById('tissue')
const stage = document.querySelector('main')
const slideField = document.getElementById('slide-field')
const slideGlass = document.getElementById('slide-glass')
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
let requestedSlide = readSlideAddress(location.hash)
let addressPending = false
let historyMethod = 'replaceState'
let nativeField, screenBox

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

function leaveSlide() {
  slideChange = 'leaving'
  wipeSlide(true, () =>
    requestAnimationFrame(() => {
      slideChange = 'covered'
      presentSlide()
    }),
  )
}

const newSlideLink = document.querySelector('.new-slide')
newSlideLink.href = location.pathname + location.search
newSlideLink.addEventListener('click', (event) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  if (!pond || slideChange !== 'idle') return
  historyMethod = 'pushState'
  leaveSlide()
})

// Back, Forward and opening a different fragment all use the normal slide
// transition. Its URL is committed only when the corresponding pond is on screen.
window.addEventListener('hashchange', () => {
  requestedSlide = readSlideAddress(location.hash)
  addressPending = true
  historyMethod = 'replaceState'
  configureSlides()
  if (pond && slideChange === 'idle') leaveSlide()
})

function revealSlide() {
  if (slideChange !== 'covered') return
  slideChange = 'arriving'
  wipeSlide(false, () => {
    slideCover.hidden = true
    slideCover.style.transform = ''
    slideField.style.transform = ''
    slideChange = 'idle'
    if (addressPending) leaveSlide()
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
  drawSlide(water, scene, Boolean(tissue), view, substrate)
  if (tissue) tissue.draw(scene, view)
}
function drawField() {
  drawSubstrate(ground, pond, tissue, view)
  paint()
}
function glassDimensions(field) {
  const glass = fitSlideField(field, screenBox.width, screenBox.height)
  const ratio = drawingRatio(glass.width, glass.height, screenBox.dpr)
  glass.pixelsWide = Math.max(1, Math.round(glass.width * ratio))
  glass.pixelsHigh = Math.max(1, Math.round(glass.height * ratio))
  return glass
}
function sizeGlass(field) {
  view = { left: 0, top: 0, width: field.width, height: field.height }
  const glass = glassDimensions(view)
  slideGlass.style.width = glass.width + 'px'
  slideGlass.style.height = glass.height + 'px'
  slideGlass.style.transform = glass.rotate ? 'rotate(90deg)' : ''
  for (const canvas of [substrate, waterCanvas, tissueCanvas]) {
    if (canvas.width !== glass.pixelsWide) canvas.width = glass.pixelsWide
    if (canvas.height !== glass.pixelsHigh) canvas.height = glass.pixelsHigh
  }
  const sx = substrate.width / view.width,
    sy = substrate.height / view.height
  for (const ctx of [ground, water]) ctx.setTransform(sx, 0, 0, sy, -view.left * sx, -view.top * sy)
}
function fit() {
  const rect = stage.getBoundingClientRect(),
    dpr = window.devicePixelRatio || 1
  const key = [rect.width, rect.height, dpr].join(',')
  if (!rect.width || !rect.height || key === resizeKey) return
  resizeKey = key
  screenBox = { width: rect.width, height: rect.height, dpr }
  nativeField = newSlideField(rect.width, rect.height, phone)
  sizeGlass(pond || requestedSlide || nativeField)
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
  if (!nativeField) return
  const glass = glassDimensions(nativeField)
  upcoming.configure(
    nativeField,
    glass.pixelsWide,
    glass.pixelsHigh,
    Boolean(tissue),
    !pond || addressPending,
    forceWaterBear,
    requestedSlide,
  )
}

function presentSlide() {
  if (document.hidden || slideChange === 'leaving' || (pond && slideChange !== 'covered')) return
  const slide = upcoming.take()
  if (!slide) return
  pond = slide.pond
  sizeGlass(pond)
  const hash = slideAddress(pond)
  if (location.hash !== hash) history[historyMethod](null, '', hash)
  requestedSlide = null
  addressPending = false
  historyMethod = 'replaceState'
  poses = new SlideFrames()
  if (slide.field) {
    ground.save()
    ground.resetTransform()
    ground.globalCompositeOperation = 'copy'
    ground.drawImage(slide.field, 0, 0)
    ground.restore()
    releaseField(slide.field)
    // Upload from the display canvas so WebGL applies its normal Y flip.
    if (tissue) tissue.substrate(substrate)
    paint()
  } else drawField()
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
