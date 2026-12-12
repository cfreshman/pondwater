'use strict'

function releaseField(field) {
  if (!field) return
  if (field.close) field.close()
  else field.width = field.height = 0
}

class SlideQueue {
  constructor(onReady) {
    this.onReady = onReady
    this.slides = []
    this.darkfield = false
    this.sequence = 0
    this.workerAvailable = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
  }

  setDarkfield(value) {
    if (value === this.darkfield) return
    this.darkfield = value
    const ready = this.alternate?.field
    this.alternate = null
    // Preserve the settled ponds, but retire their previous exposures. A late
    // worker reply will no longer belong to any slide in the queue.
    this.slides = this.slides.map((slide) => {
      releaseField(slide.field)
      return { ...slide, id: ++this.sequence, field: null }
    })
    this.schedule()
    return ready
  }

  prepareAlternate(pond) {
    releaseField(this.alternate?.field)
    this.alternate = { id: ++this.sequence, pond }
    this.schedule()
  }

  configure(view, width, height, gpu, first, tardigrade) {
    for (const slide of this.slides) releaseField(slide.field)
    this.slides.length = 0
    this.view = view
    this.width = width
    this.height = height
    this.gpu = gpu
    this.first = first
    this.tardigrade = tardigrade
    this.schedule()
  }

  schedule() {
    if (this.timer || !this.view || document.hidden) return
    this.timer = setTimeout(() => {
      this.timer = 0
      if (!document.hidden) this.advance()
    }, 0)
  }

  advance() {
    const deadline = performance.now() + 4
    // Keep two untouched drops ahead, including while the visitor is watching
    // the wipe. The initial slide can use the live renderer immediately.
    const capacity = this.first ? 3 : 2
    if (this.slides.length < capacity) {
      const direct = this.first && !this.slides.length
      const seed = crypto.getRandomValues(new Uint32Array(1))[0]
      const pond = new Pond(this.view.width, this.view.height, seed, { tardigrade: this.tardigrade })
      this.slides.push({ id: ++this.sequence, pond, steps: Math.round(4 / stepTime), direct })
    }
    if (!this.rendering) {
      const unpainted = this.slides.find((slide) => !slide.direct && !slide.field)
      if (unpainted) this.startField(unpainted)
      // Once both spares are ready, the idle worker can take the cost of
      // switching illumination off the input path for this slide, too.
      else if (this.worker && this.alternate && !this.alternate.field) this.startField(this.alternate)
    }
    if (this.passes) {
      try {
        const pass = this.passes.next()
        if (pass.done) this.finishField(pass.value)
      } catch {
        // If a second graphics surface is unavailable, the visible renderer
        // can still present this drop at its normal quality.
        this.rendering.direct = true
        this.rendering = this.passes = null
      }
    }
    // At startup the first spare settles alongside the first visible drop.
    const warming = this.first
      ? this.slides.slice(0, 2).filter((slide) => slide.steps)
      : this.slides.filter((slide) => slide.steps).slice(0, 1)
    if (warming.length) {
      do {
        for (const slide of warming) {
          if (slide.steps) {
            slide.pond.step(stepTime)
            slide.steps--
          }
        }
      } while (warming.some((slide) => slide.steps) && performance.now() < deadline)
    }
    this.onReady()
    if (
      this.slides.length < capacity ||
      warming.length ||
      this.passes ||
      (!this.rendering && this.slides.some((slide) => !slide.direct && !slide.field))
    )
      this.schedule()
  }

  startField(slide) {
    this.rendering = slide
    const { seed, width, height, beds, conditions } = slide.pond
    const work = {
      id: slide.id,
      sample: { seed, width, height, conditions, beds: beds.filter((b) => !b.loose) },
      view: this.view,
      width: this.width,
      height: this.height,
      gpu: this.gpu,
      darkfield: slide === this.alternate ? !this.darkfield : this.darkfield,
    }
    if (this.workerAvailable) {
      try {
        if (!this.worker) {
          this.worker = new Worker('slide-worker.js')
          this.worker.onmessage = ({ data }) => {
            if (data.id !== this.rendering?.id) {
              releaseField(data.field)
              return
            }
            if (data.error) this.useLocalBaker()
            else this.finishField(data.field)
            this.schedule()
          }
          this.worker.onerror = (event) => {
            event.preventDefault()
            this.useLocalBaker()
            this.schedule()
          }
          this.worker.onmessageerror = () => {
            this.useLocalBaker()
            this.schedule()
          }
        }
        this.worker.postMessage(work)
        return
      } catch {
        this.useLocalBaker()
      }
    }
    this.rendering = slide
    this.localBaker ||= new SlideFieldBaker()
    this.passes = this.localBaker.paint(work)
  }

  useLocalBaker() {
    this.worker?.terminate()
    this.worker = this.rendering = null
    this.workerAvailable = false
  }

  finishField(field) {
    if (this.slides.includes(this.rendering) || this.rendering === this.alternate) this.rendering.field = field
    else releaseField(field)
    this.rendering = this.passes = null
  }

  take() {
    const slide = this.slides[0]
    if (!slide || slide.steps || (!slide.field && !slide.direct)) return null
    this.slides.shift()
    this.first = false
    this.schedule()
    return slide
  }
}
