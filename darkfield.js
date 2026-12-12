'use strict'

const darkfieldTint = {
  clear: [0.76, 0.79, 0.73],
  ochre: [0.92, 0.65, 0.29],
  leaf: [0.66, 0.82, 0.21],
  interface: [0.94, 0.95, 0.82],
}

// Oblique illumination: empty water returns no direct beam. Material contrast
// contributes scattered light at interfaces, with pigment colouring the return.
const darkfieldOptics = `
vec3 scatteredMaterial(vec3 transmission,float contrast){
  vec3 t=clamp(transmission,0.,1.);
  float high=max(t.r,max(t.g,t.b)),low=min(t.r,min(t.g,t.b));
  float chroma=clamp((max(t.r,t.g)-t.b-.022)*3.3/(high+.22),0.,1.);
  float green=smoothstep(-.035,.10,(t.g-t.r)/(high+.18));
  vec3 hue=mix(vec3(${darkfieldTint.clear}),mix(vec3(${darkfieldTint.ochre}),vec3(${darkfieldTint.leaf}),green),chroma);
  float body=smoothstep(.055,.96,1.-low)*(.035+chroma*(.31+.38*high));
  float edge=smoothstep(.034,.68,contrast)*(.36+.25*high);
  return hue*body+mix(hue,vec3(${darkfieldTint.interface}),.25)*edge;
}
vec4 scatteringExposure(vec3 radiance,float coverage){
  vec3 light=clamp(radiance*coverage,0.,1.);
  return vec4(light,max(light.r,max(light.g,light.b)));
}`

const darkPlateFragment = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D slide;
uniform vec2 fieldSize,seed;
${opticalNoise}
${plateIllumination}
${darkfieldOptics}
void main(){
  vec3 incident=slideLamp(uv,seed);
  vec3 color=texture(slide,uv).rgb;
  vec3 transmission=color/incident;
  vec2 stepUV=max(.62/fieldSize,1./vec2(textureSize(slide,0)));
  vec3 y=vec3(.24,.62,.14)/incident;
  float center=dot(color,y);
  float dx=max(abs(center-dot(texture(slide,uv+vec2(stepUV.x,0.)).rgb,y)),
               abs(center-dot(texture(slide,uv-vec2(stepUV.x,0.)).rgb,y)));
  float dy=max(abs(center-dot(texture(slide,uv+vec2(0.,stepUV.y)).rgb,y)),
               abs(center-dot(texture(slide,uv-vec2(0.,stepUV.y)).rgb,y)));
  pixel=vec4(scatteredMaterial(transmission,length(vec2(dx,dy))),1.);
}`

class DarkfieldPlate {
  constructor(gl) {
    this.gl = gl
    this.program = opticalProgram(gl, plateVertex, darkPlateFragment)
    this.vao = gl.createVertexArray()
    this.size = gl.getUniformLocation(this.program, 'fieldSize')
    this.seed = gl.getUniformLocation(this.program, 'seed')
  }

  expose(surface, texture, seed, view) {
    const gl = this.gl
    gl.viewport(0, 0, surface.width, surface.height)
    gl.disable(gl.BLEND)
    gl.useProgram(this.program)
    gl.bindVertexArray(this.vao)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform2f(this.size, view.width, view.height)
    gl.uniform2f(this.seed, seed % 719, (seed >>> 12) % 863)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    surface.getContext('2d', { alpha: false }).drawImage(gl.canvas, 0, 0)
    gl.enable(gl.BLEND)
  }
}

function scatterBand(a, b, value) {
  const t = clamp((value - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

// Expose a raster once, for a material painted in Canvas or for a slide on
// devices without WebGL. Transparent artwork is measured against white.
function scatterRaster(source, target, ratio, artwork) {
  const w = source.width,
    h = source.height
  const ctx = target.getContext('2d', { alpha: false, willReadFrequently: true })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(source, 0, 0)
  const image = ctx.getImageData(0, 0, w, h)
  scatterPixels(image.data, w, h, ratio, artwork)
  ctx.putImageData(image, 0, 0)
}

function scatterPixels(out, w, h, ratio, artwork) {
  const tint = darkfieldTint
  const red = 1 / (artwork ? 255 : 216),
    green = 1 / (artwork ? 255 : 232),
    blue = 1 / (artwork ? 255 : 223)
  const luma = new Uint8Array(w * h)
  for (let i = 0, j = 0; j < luma.length; i += 4, j++) {
    const y = out[i] * red * 0.24 + out[i + 1] * green * 0.62 + out[i + 2] * blue * 0.14
    luma[j] = 255 * Math.min(1, y)
  }
  const step = Math.max(1, Math.round(0.62 * ratio))
  for (let y = 0; y < h; y++) {
    const above = Math.max(0, y - step) * w,
      below = Math.min(h - 1, y + step) * w,
      row = y * w
    for (let x = 0; x < w; x++) {
      const at = row + x,
        i = at * 4
      const r = Math.min(1, out[i] * red),
        g = Math.min(1, out[i + 1] * green)
      const b = Math.min(1, out[i + 2] * blue),
        high = Math.max(r, g, b),
        low = Math.min(r, g, b)
      const lum = luma[at]
      const dx = Math.max(
        Math.abs(lum - luma[row + Math.max(0, x - step)]),
        Math.abs(lum - luma[row + Math.min(w - 1, x + step)]),
      )
      const dy = Math.max(Math.abs(lum - luma[above + x]), Math.abs(lum - luma[below + x]))
      if (low >= 0.945 && dx * dx + dy * dy <= (0.034 * 255) ** 2) {
        out[i] = out[i + 1] = out[i + 2] = 0
        continue
      }
      const chroma = clamp(((Math.max(r, g) - b - 0.022) * 3.3) / (high + 0.22), 0, 1)
      const leaf = scatterBand(-0.035, 0.1, (g - r) / (high + 0.18))
      const body = scatterBand(0.055, 0.96, 1 - low) * (0.035 + chroma * (0.31 + 0.38 * high))
      const edge = scatterBand(0.034, 0.68, Math.sqrt(dx * dx + dy * dy) / 255) * (0.36 + 0.25 * high)
      const intensity = 255 * (body + 0.75 * edge),
        white = 255 * 0.25 * edge
      for (let channel = 0; channel < 3; channel++) {
        const pigment = tint.ochre[channel] + leaf * (tint.leaf[channel] - tint.ochre[channel])
        const hue = tint.clear[channel] + chroma * (pigment - tint.clear[channel])
        out[i + channel] = intensity * hue + white * tint.interface[channel]
      }
    }
  }
}

const scatteredArtwork = new WeakMap()
function darkArtwork(source, ratio) {
  let image = scatteredArtwork.get(source)
  if (!image) {
    image = slideCanvas()
    image.width = source.width
    image.height = source.height
    scatterRaster(source, image, ratio, true)
    scatteredArtwork.set(source, image)
  }
  return image
}
