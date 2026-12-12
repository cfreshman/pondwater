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
  function configure(width, requested = null) {
    queue.configure(
      { left: 0, top: 0, width, height: 600 },
      width,
      600,
      true,
      Boolean(requested),
      false,
      requested,
    )
    drain()
  }
  return { queue, drain, finish, configure, requests }
}

test('a linked drop settles in its original field while the next ones use the local field', () => {
  const { queue, configure, finish } = queueHarness()
  configure(400, { seed: 0, width: 1000, height: 560 })
  const first = queue.take()
  assert.deepEqual(
    [first.pond.seed, first.pond.width, first.pond.height, first.pond.ticks],
    [0, 1000, 560, 120],
  )
  finish()
  const next = queue.take()
  assert.deepEqual([next.pond.width, next.pond.height, next.pond.ticks], [400, 600, 120])
  assert.notEqual(next.pond.seed, first.pond.seed)
})

test('slide links round trip across sizes and rotate the complete field to fit', () => {
  const src = ['water.js', 'frames.js', 'slides.js']
    .map((n) => readFileSync(join(__dirname, '..', n), 'utf8'))
    .join('\n')
  const { slideAddress, readSlideAddress, newSlideField, fitSlideField } = compileFunction(
    src + ';return {slideAddress,readSlideAddress,newSlideField,fitSlideField}',
  )()
  for (const seed of [0, 25, 0xffffffff])
    for (const [w, h, phone] of [
      [1024, 700, false],
      [402, 676, true],
      [9000, 32, false],
    ]) {
      const origin = newSlideField(w, h, phone)
      const address = { seed, width: origin.width, height: origin.height }
      assert.deepEqual(readSlideAddress(slideAddress(address)), address)
      const fitted = fitSlideField(origin, h, w)
      assert.equal(fitted.rotate, true)
      assert(fitted.height <= h + 0.001 && fitted.width <= w + 0.001)
      assert(Math.abs(fitted.width / fitted.height - origin.width / origin.height) < 1e-9)
    }
  for (const hash of [
    '',
    '#bad',
    '#1-0-0-0',
    '#1-zzzzzzz-rs-fk',
    '#1-5-zzz-zzz',
    '#1-4-rs-fk-extra',
    '#2-3-rs-fk',
  ])
    assert.equal(readSlideAddress(hash), null)
})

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

test('a prepared slide exposes the same sediment load as its living pond', () => {
  const { queue, configure, requests } = queueHarness()
  configure(400)
  assert.deepEqual(requests[0].work.sample.conditions, queue.slides[0].pond.conditions)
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
