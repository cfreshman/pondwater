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
    // The next drop may already have both exposures. Swap their roles, even
    // if the worker is still finishing the new lighting.
    this.slides = this.slides.map((slide) => {
      if (slide.opposite) {
        const other = slide.opposite
        slide.opposite = null
        other.opposite = slide
        return other
      }
      releaseField(slide.field)
      return { ...slide, id: ++this.sequence, field: null }
    })
    this.schedule()
    return ready
  }

  prepareAlternate(pond, prepared) {
    releaseField(this.alternate?.field)
    this.alternate = prepared || { id: ++this.sequence, pond }
    this.schedule()
  }

  configure(view, width, height, gpu, first, tardigrade) {
    for (const slide of this.slides) {
      releaseField(slide.field)
      releaseField(slide.opposite?.field)
    }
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
    // At launch the worker can expose a spare while the main thread settles
    // the first drop. Start settling the two spares once that drop is visible.
    const capacity = 2
    if (this.slides.length < capacity) {
      const direct = this.first && !this.slides.length
      const seed = crypto.getRandomValues(new Uint32Array(1))[0]
      const pond = new Pond(this.view.width, this.view.height, seed, { tardigrade: this.tardigrade })
      this.slides.push({ id: ++this.sequence, pond, steps: Math.round(4 / stepTime), direct })
    }
    const canBake = !this.first || this.workerAvailable
    if (!this.rendering && canBake) {
      const next = this.slides[0]
      const unpainted = this.slides.find((slide) => !slide.direct && !slide.field)
      if (unpainted) this.startField(unpainted)
      // Prepare the other illumination for this drop, then only for the
      // very next one. Switching light followed by a wipe can reuse both.
      else if (this.worker && this.alternate && !this.alternate.field)
        this.startField(this.alternate, !this.darkfield)
      else if (this.worker && this.alternate?.field && next?.field && !next.steps && !next.opposite) {
        next.opposite = { id: ++this.sequence, pond: next.pond, steps: 0 }
        this.startField(next.opposite, !this.darkfield)
      }
    }
    const warming = this.slides.find((slide) => slide.steps)
    if (warming) {
      do {
        warming.pond.step(stepTime)
        warming.steps--
      } while (warming.steps && performance.now() < deadline)
    }
    if (this.passes && performance.now() < deadline) {
      try {
        // A pass may be just one tiny piece of algae. Spend the remainder
        // of this slice on more pieces instead of one timer per fragment.
        do {
          const pass = this.passes.next()
          if (pass.done) this.finishField(pass.value)
        } while (this.passes && performance.now() < deadline)
      } catch {
        // If a second graphics surface is unavailable, the visible renderer
        // can still present this drop at its normal quality.
        this.rendering.direct = true
        this.rendering = this.passes = null
      }
    }
    this.onReady()
    if (
      this.slides.length < capacity ||
      warming ||
      this.passes ||
      (!this.rendering && canBake && this.slides.some((slide) => !slide.direct && !slide.field))
    )
      this.schedule()
  }

  startField(slide, darkfield = this.darkfield) {
    this.rendering = slide
    const { seed, width, height, beds, conditions } = slide.pond
    const work = {
      id: slide.id,
      sample: { seed, width, height, conditions, beds: beds.filter((b) => !b.loose) },
      view: this.view,
      width: this.width,
      height: this.height,
      gpu: this.gpu,
      darkfield,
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
        if (!this.slides.includes(slide)) return
      }
    }
    this.rendering = slide
    this.localBaker ||= new SlideFieldBaker()
    this.passes = this.localBaker.paint(work)
  }

  useLocalBaker() {
    this.worker?.terminate()
    const first = this.slides[0]
    if (first && first.opposite === this.rendering) first.opposite = null
    this.worker = this.rendering = null
    this.workerAvailable = false
  }

  finishField(field) {
    const slide = this.rendering
    if (this.slides.includes(slide) || slide === this.alternate || slide === this.slides[0]?.opposite)
      slide.field = field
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
