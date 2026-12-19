const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { compileFunction } = require('node:vm')

function queueHarness() {
  const timers = [],
    requests = []
  let seed = 0,
    clock = 0
  class Worker {
    postMessage(work) {
      requests.push({ work, worker: this })
    }
    terminate() {
      this.stopped = true
    }
  }
  class SlideFieldBaker {
    *paint(work) {
      yield
      return { width: work.width, close() {} }
    }
  }
  class Pond {
    constructor(width, height, seed) {
      Object.assign(this, { width, height, seed, beds: [], ticks: 0, conditions: { sediment: seed + 0.3 } })
    }
    step() {
      this.ticks++
    }
  }
  const bindings = {
    Worker,
    SlideFieldBaker,
    Pond,
    OffscreenCanvas: class {},
    document: { hidden: false },
    stepTime: 1 / 30,
    crypto: {
      getRandomValues(a) {
        a[0] = ++seed
        return a
      },
    },
    performance: { now: () => clock++ },
    setTimeout(fn) {
      timers.push(fn)
      return 1
    },
  }
  const source = readFileSync(join(__dirname, '..', 'slides.js'), 'utf8')
  const Queue = compileFunction(
    source + '\nreturn SlideQueue',
    Object.keys(bindings),
  )(...Object.values(bindings))
  const queue = new Queue(() => {})
  function drain() {
    for (let i = 0; timers.length; i++) {
      assert(i < 1000, 'background work should stop once the reserve is full')
      timers.shift()()
    }
  }
  function finish() {
    const { work, worker } = requests.shift()
    const field = {
      closed: false,
      close() {
        this.closed = true
      },
    }
    worker.onmessage({ data: { id: work.id, field } })
    drain()
    return field
  }
  function configure(width) {
    queue.configure({ left: 0, top: 0, width, height: 600 }, width, 600, true, false, false)
    drain()
  }
  return { queue, drain, finish, configure, requests }
}

test('spare slides are fully settled and painted before selection and the reserve is bounded', () => {
  const { queue, configure, finish, drain, requests } = queueHarness()
  configure(400)
  assert.equal(queue.take(), null)
  const first = finish(),
    second = finish()
  assert.equal(queue.slides.length, 2)
  assert.equal(requests.length, 0)
  const a = queue.take(),
    b = queue.take()
  assert.equal(a.field, first)
  assert.equal(b.field, second)
  assert.equal(a.pond.ticks, 120)
  assert.equal(b.pond.ticks, 120)
  assert.notEqual(a.pond.seed, b.pond.seed)
  assert.equal(requests.length, 0, 'taking a prepared slide must not synchronously start more rendering')
  drain()
  assert.equal(requests.length, 1)
})

test('a resize releases cached images and disposes of late worker results from the previous size', () => {
  const { queue, configure, finish, requests } = queueHarness()
  configure(400)
  const cached = finish()
  configure(650)
  assert(cached.closed)
  assert(finish().closed)
  assert.equal(requests[0].work.width, 650)
  const fresh = finish()
  assert.equal(queue.take().field, fresh)
})

test('the sliced local renderer finishes the reserve when the worker cannot load', () => {
  const { queue, configure, drain, requests } = queueHarness()
  configure(400)
  const { worker } = requests.shift()
  worker.onerror({ preventDefault() {} })
  drain()
  assert(worker.stopped)
  assert.equal(queue.take().field.width, 400)
  assert.equal(queue.take().field.width, 400)
  assert.equal(requests.length, 0)
})

test('a prepared slide exposes the same sediment load as its living pond', () => {
  const { queue, configure, requests } = queueHarness()
  configure(400)
  assert.deepEqual(requests[0].work.sample.conditions, queue.slides[0].pond.conditions)
})

test('switching illumination keeps the settled ponds and discards stale exposures', () => {
  const { queue, configure, finish, requests } = queueHarness()
  configure(400)
  const settled = queue.slides[0].pond
  const first = finish()
  assert.equal(requests[0].work.darkfield, false)
  queue.setDarkfield(true)
  assert(first.closed)
  assert.equal(queue.take(), null)
  assert(finish().closed, 'the in-flight brightfield image cannot appear in darkfield')
  assert.equal(requests[0].work.darkfield, true)
  const replacement = finish()
  const slide = queue.take()
  assert.equal(slide.field, replacement)
  assert.equal(slide.pond, settled)
  assert.equal(slide.pond.ticks, 120)
})

test('the first drop gets its full warm-up before any spare takes a simulation step', () => {
  const { queue, drain } = queueHarness()
  const view = { left: 0, top: 0, width: 900, height: 600 }
  let first
  queue.onReady = () => {
    if (first || queue.slides[0]?.steps) return
    first = queue.take()
    assert.equal(first.pond.ticks, 120)
    assert(queue.slides.every((s) => s.pond.ticks === 0))
  }
  queue.configure(view, 900, 600, true, true, false)
  drain()
  assert(first)
  assert(queue.slides.every((s) => s.pond.ticks === 120))
})

test('the idle worker prioritizes the current slide, then exposes only the next one in both lights', () => {
  const { queue, configure, drain, finish, requests } = queueHarness()
  configure(400)
  queue.prepareAlternate(queue.slides[0].pond)
  const bright = finish()
  finish()
  assert.equal(requests[0].work.darkfield, true)
  queue.prepareAlternate(queue.slides[1].pond)
  assert(finish().closed)
  assert.equal(requests[0].work.sample.seed, queue.slides[1].pond.seed)
  const alternate = finish()
  assert.equal(requests[0].work.sample.seed, queue.slides[0].pond.seed)
  assert.equal(requests[0].work.darkfield, true)
  const dark = finish()
  drain()
  assert.equal(requests.length, 0)
  assert.equal(queue.setDarkfield(true), alternate)
  assert(!alternate.closed)
  const next = queue.take()
  assert.equal(next.field, dark)
  queue.prepareAlternate(next.pond, next.opposite)
  assert.equal(queue.setDarkfield(false), bright)
  assert(!bright.closed)
})

test('switching during a pending exposure keeps both images valid and releases both on resize', () => {
  const { queue, configure, finish, requests } = queueHarness()
  configure(400)
  queue.prepareAlternate(queue.slides[0].pond)
  const first = finish()
  finish()
  finish()
  const pending = requests[0].work.id
  queue.setDarkfield(true)
  assert.equal(queue.slides[0].id, pending)
  assert.equal(queue.take(), null)
  const next = finish()
  assert.equal(queue.slides[0].field, next)
  queue.setDarkfield(false)
  assert.equal(queue.slides[0].field, first)
  configure(700)
  assert(first.closed && next.closed)
})
