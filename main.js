'use strict'

const substrate = document.getElementById('substrate')
const waterCanvas = document.getElementById('water')
const tissueCanvas = document.getElementById('tissue')
const ground = substrate.getContext('2d', { alpha: false })
const water = waterCanvas.getContext('2d')
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
const phone = isPhoneScreen(
  screen.width,
  screen.height,
  navigator.maxTouchPoints,
  matchMedia('(pointer: coarse)').matches,
)
const phoneZoom = 1.25
const forceWaterBear = new URLSearchParams(location.search).get('tardigrade') === '1'
let pond,
  lastTime = null,
  remainder = 0,
  frame = 0,
  resizeKey = ''
let logicalWidth = 0,
  logicalHeight = 0,
  quality = 1,
  qualityWindow = 0,
  lateTime = 0
let tissue = Tissue.open(tissueCanvas, () => {
  tissue = null
  paint()
})

function isPhoneScreen(width, height, touches, coarse) {
  return (touches > 0 || coarse) && Math.min(width, height) <= 720
}
function drawingRatio(width, height, dpr, phone) {
  const pixelBudget = phone ? 390000 : 2400000
  const ratio = Math.min(dpr || 1, phone ? 1.2 : 2, Math.sqrt(pixelBudget / Math.max(1, width * height)))
  // Keep the moving layers at the same raster density per unit of pond water.
  return phone ? ratio / phoneZoom : ratio
}
function resizeMovingLayers() {
  const ratio = drawingRatio(logicalWidth, logicalHeight, devicePixelRatio, phone) * quality
  for (const surface of [waterCanvas, tissueCanvas]) {
    surface.width = Math.max(1, Math.round(logicalWidth * ratio))
    surface.height = Math.max(1, Math.round(logicalHeight * ratio))
  }
  water.setTransform(waterCanvas.width / pond.width, 0, 0, waterCanvas.height / pond.height, 0, 0)
  if (tissue) tissue.viewport()
}
function paint() {
  if (!pond) return
  drawSlide(water, pond, Boolean(tissue))
  if (tissue) tissue.draw(pond)
}
function fit() {
  const rect = waterCanvas.getBoundingClientRect(),
    dpr = devicePixelRatio || 1
  const key = [rect.width, rect.height, dpr].join(',')
  if (!rect.width || !rect.height || key === resizeKey) return
  resizeKey = key
  const scale = Math.sqrt((rect.width * rect.height) / 560000) * (phone ? phoneZoom : 1),
    w = rect.width / scale,
    h = rect.height / scale
  if (!pond)
    pond = new Pond(w, h, crypto.getRandomValues(new Uint32Array(1))[0], {
      phone,
      tardigrade: forceWaterBear,
    })
  else if (rect.width !== logicalWidth || rect.height !== logicalHeight) pond.resize(w, h)
  logicalWidth = rect.width
  logicalHeight = rect.height
  // The stationary plate only needs rasterization on a viewport change.
  const backgroundRatio = Math.min(dpr, phone ? 1.6 : 2, Math.sqrt(2300000 / (logicalWidth * logicalHeight)))
  substrate.width = Math.max(1, Math.round(logicalWidth * backgroundRatio))
  substrate.height = Math.max(1, Math.round(logicalHeight * backgroundRatio))
  ground.setTransform(substrate.width / w, 0, 0, substrate.height / h, 0, 0)
  resizeMovingLayers()
  drawSubstrate(ground, pond)
  if (tissue) tissue.substrate(substrate)
  paint()
}
function trackFrameBudget(elapsed) {
  if (!phone) return
  qualityWindow += elapsed
  if (elapsed > 0.044) lateTime += elapsed
  if (qualityWindow < 2.5) return
  if (lateTime / qualityWindow > 0.27 && quality > 0.66) {
    quality = Math.max(0.66, quality * 0.82)
    resizeMovingLayers()
    qualityWindow = lateTime = 0
  } else if (qualityWindow > 16) {
    if (lateTime / qualityWindow < 0.035 && quality < 1) {
      quality = Math.min(1, quality + 0.08)
      resizeMovingLayers()
    }
    qualityWindow = lateTime = 0
  } else if (quality === 1) {
    qualityWindow = lateTime = 0
  }
}
function animate(now) {
  if (document.hidden) return
  if (lastTime !== null) {
    const elapsed = Math.min(0.16, (now - lastTime) / 1000)
    trackFrameBudget(elapsed)
    remainder += elapsed * (reduceMotion.matches ? 0.33 : 1)
  }
  lastTime = now
  let changed = false
  while (remainder >= 1 / 30) {
    pond.step(1 / 30)
    remainder -= 1 / 30
    changed = true
  }
  if (changed) paint()
  frame = requestAnimationFrame(animate)
}
function resume() {
  cancelAnimationFrame(frame)
  lastTime = null
  remainder = 0
  qualityWindow = lateTime = 0
  if (!document.hidden) frame = requestAnimationFrame(animate)
}
new ResizeObserver(fit).observe(document.querySelector('main'))
window.addEventListener('resize', fit)
document.addEventListener('visibilitychange', resume)
fit()
resume()
