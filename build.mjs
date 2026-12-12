import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const output = process.argv[2]
if (!output) throw new Error('Usage: node build.mjs <output folder>')
if (resolve(output) === dirname(fileURLToPath(import.meta.url)))
  throw new Error('Choose a separate output folder')
mkdirSync(output, { recursive: true })
const source = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
function asset(name, content) {
  writeFileSync(join(output, name), content)
  return name + '?v=' + createHash('sha256').update(content).digest('hex').slice(0, 12)
}

const html = source('index.html')
const scripts = [...html.matchAll(/<script defer src="([^"]+\.js)"><\/script>/g)].map((match) => match[1])
const entries = ['slides.js', 'inspection.js', 'main.js']
const bundle = (files) => files.map(source).join('\n;\n')
// Both contexts load the same version of the rendering and simulation code.
const core = asset('pond-core.js', bundle(scripts.filter((name) => !entries.includes(name))))
const worker = asset(
  'slide-worker.js',
  source('slide-worker.js').replace(/importScripts\([^)]*\)/, `importScripts('${core}')`),
)
const app = asset('pond.js', bundle(entries).replace("'slide-worker.js'", `'${worker}'`))
const tags = [core, app].map((url) => `  <script defer src="${url}"></script>\n`).join('')
writeFileSync(
  join(output, 'index.html'),
  html.replace(/(?:  <script defer src="[^"]+\.js"><\/script>\n)+/, tags),
)
for (const name of ['favicon.ico', 'favicon.png', 'apple-touch-icon.png']) {
  copyFileSync(new URL(name, import.meta.url), join(output, name))
}
