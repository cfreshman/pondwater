'use strict'

const substrate = document.getElementById('substrate')
const waterCanvas = document.getElementById('water')
const tissueCanvas = document.getElementById('tissue')
const ground = substrate.getContext('2d', { alpha: false })
const water = waterCanvas.getContext('2d')
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
let pond,
  lastTime = null,
  remainder = 0,
  frame = 0,
  resizeKey = ''
let tissue = Tissue.open(tissueCanvas, () => {
  tissue = null
  paint()
})

function paint() {
  if (!pond) return
  drawSlide(water, pond, Boolean(tissue))
  if (tissue) tissue.draw(pond)
}
function fit() {
  const rect = waterCanvas.getBoundingClientRect(),
    ratio = Math.min(2, window.devicePixelRatio || 1)
  if (!rect.width || !rect.height) return
  const key = [rect.width, rect.height, ratio].join(',')
  if (key === resizeKey) return
  resizeKey = key
  const scale = Math.sqrt((rect.width * rect.height) / 560000)
  const w = rect.width / scale,
    h = rect.height / scale
  for (const canvas of [substrate, waterCanvas, tissueCanvas]) {
    canvas.width = Math.max(1, Math.round(rect.width * ratio))
    canvas.height = Math.max(1, Math.round(rect.height * ratio))
  }
  for (const ctx of [ground, water]) ctx.setTransform(substrate.width / w, 0, 0, substrate.height / h, 0, 0)
  if (pond) pond.resize(w, h)
  else pond = new Pond(w, h, crypto.getRandomValues(new Uint32Array(1))[0])
  drawSubstrate(ground, pond)
  if (tissue) tissue.substrate(substrate)
  paint()
}
function animate(now) {
  if (document.hidden) return
  if (lastTime !== null)
    remainder += Math.min(0.12, (now - lastTime) / 1000) * (reduceMotion.matches ? 0.33 : 1)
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
  if (!document.hidden) frame = requestAnimationFrame(animate)
}
new ResizeObserver(fit).observe(document.querySelector('main'))
window.addEventListener('resize', fit)
document.addEventListener('visibilitychange', resume)
fit()
resume()
