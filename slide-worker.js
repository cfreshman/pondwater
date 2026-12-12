'use strict'

importScripts('water.js', 'plants.js', 'optics.js', 'particles.js', 'brightfield.js', 'darkfield.js')

const baker = new SlideFieldBaker()
self.onmessage = ({ data }) => {
  try {
    const passes = baker.paint(data, true)
    let pass
    do {
      pass = passes.next()
    } while (!pass.done)
    const field = pass.value
    self.postMessage({ id: data.id, field }, [field])
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error) })
  }
}
