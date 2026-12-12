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

// Clear intervals in an algal cell transmit light past the objective.
// Most of the extra return comes from the folds and margins of the pigment.
const leafGain = [0.71, 0.92, 0.42]
const amberGain = [0.69, 0.57, 0.35]
const plateScattering = `
${darkfieldOptics}
vec3 plateLight(vec3 transmission,float contrast){
  vec3 light=scatteredMaterial(transmission,contrast);
  float peak=max(light.r,light.g);
  float pigment=smoothstep(.01,.16,.89*peak-light.b)*smoothstep(.08,.35,peak);
  float leaf=smoothstep(-.032,.041,light.g-light.r);
  float folds=smoothstep(.012,.35,contrast);
  vec3 gain=mix(vec3(${amberGain}),vec3(${leafGain}),leaf);
  light+=pigment*light*((.17+.83*folds)*gain*(1.-light)-.28*(1.-folds));
  return light;
}`

// Measure the wall contrast within this strand alone, in screen directions.
// A pigment behind it must not cancel its edge or change its hue.
const darkPlantFragment = `${plantOptics}
${plateScattering}
float wallContrast(float center,vec2 du,vec2 dp){
  vec3 y=vec3(.24,.62,.14);
  float a=dot(plantTransmission(uv+du,local+dp),y);
  float b=dot(plantTransmission(uv-du,local-dp),y);
  return max(abs(center-a),abs(center-b));
}
void main(){
  float stepPixels=max(1.,.62*density);
  vec3 t=plantTransmission(uv,local);
  float center=dot(t,vec3(.24,.62,.14));
  float dx=wallContrast(center,dFdx(uv)*stepPixels,dFdx(local)*stepPixels);
  float dy=wallContrast(center,dFdy(uv)*stepPixels,dFdy(local)*stepPixels);
  pixel=scatteringExposure(plateLight(t,length(vec2(dx,dy))),1.);
}`

const darkPlateFragment = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D slide;
uniform vec2 fieldSize,seed;
${opticalNoise}
${plateIllumination}
${plateScattering}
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
  pixel=scatteringExposure(plateLight(transmission,length(vec2(dx,dy))),1.);
}`

const overlapGain = 0.35
const plantGlow = [
  // Radii are in slide units, independent of the screen's pixel density.
  { radius: 1.35, strength: 0.14 },
  { radius: 4.6, strength: 0.08 },
]
const glowFragment = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D exposure;
uniform vec2 fieldSize;

vec3 diffuseLight(float radius){
  vec2 extent=radius/fieldSize;
  float level=max(0.,log2(extent.x*float(textureSize(exposure,0).x)));
  // Combine four filtered samples at the scale of each diffusion radius.
  vec2 d=.72*extent;
  vec3 flux=textureLod(exposure,uv+vec2(d.x,d.y),level).rgb
           +textureLod(exposure,uv+vec2(-d.x,d.y),level).rgb
           +textureLod(exposure,uv+vec2(d.x,-d.y),level).rgb
           +textureLod(exposure,uv-d,level).rgb;
  return flux*.25;
}
void main(){
  vec4 layers=textureLod(exposure,uv,0.);
  float peak=max(layers.r,max(layers.g,layers.b));
  // For a lone strand alpha equals peak. Only overlaps get extra light,
  // tinted by the pigment instead of screen-blending towards white.
  float extra=${overlapGain}*max(0.,layers.a-peak);
  vec3 sharp=layers.rgb*(1.+extra/max(peak,.001));
  vec3 halo=${plantGlow.map(({ radius, strength }) => `${strength}*diffuseLight(${radius})`).join('+')};
  float color=smoothstep(.001,.019,.89*max(halo.r,halo.g)-halo.b);
  pixel=vec4(sharp+(1.-sharp)*color*halo,1.);
}`

class DarkfieldPlate {
  constructor(gl) {
    this.gl = gl
    this.plants = plantProgram(gl, darkPlantFragment)
    this.program = opticalProgram(gl, plateVertex, darkPlateFragment)
    this.size = gl.getUniformLocation(this.program, 'fieldSize')
    this.seed = gl.getUniformLocation(this.program, 'seed')
    this.glow = opticalProgram(gl, plateVertex, glowFragment)
    this.glowSize = gl.getUniformLocation(this.glow, 'fieldSize')
    this.exposure = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.exposure)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    this.frame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.exposure, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  begin(texture, seed, view) {
    const gl = this.gl
    gl.useProgram(this.program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    if (this.width !== gl.drawingBufferWidth || this.height !== gl.drawingBufferHeight) {
      this.width = gl.drawingBufferWidth
      this.height = gl.drawingBufferHeight
      gl.bindTexture(gl.TEXTURE_2D, this.exposure)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.width, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform2f(this.size, view.width, view.height)
    gl.uniform2f(this.seed, seed % 719, (seed >>> 12) % 863)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    // RGB retains the brightest return per channel. Alpha accumulates the
    // combined intensity, 1 - product(1 - peak), regardless of drawing order.
    gl.enable(gl.BLEND)
    gl.blendEquationSeparate(gl.MAX, gl.FUNC_ADD)
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }

  // Apply the existing halo once, after all the returns have been combined.
  finish(texture, view) {
    const gl = this.gl
    gl.disable(gl.BLEND)
    gl.blendEquation(gl.FUNC_ADD)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, this.exposure)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.useProgram(this.glow)
    gl.uniform2f(this.glowSize, view.width, view.height)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.enable(gl.BLEND)
  }
}

// Canvas lacks independent RGB and alpha blend equations. Keep the maximum
// and the screened return on two surfaces and mix them per colour channel.
function* scatterPlants(ctx, pieces, ratio) {
  const surface = slideCanvas()
  surface.width = ctx.canvas.width
  surface.height = ctx.canvas.height
  const sum = surface.getContext('2d', { alpha: false })
  sum.drawImage(ctx.canvas, 0, 0)
  sum.setTransform(ctx.getTransform())
  sum.globalCompositeOperation = 'screen'
  ctx.save()
  ctx.globalCompositeOperation = 'lighten'
  for (const piece of pieces) {
    const { b, x, y } = piece
    for (const image of darkPlantArtwork(piece, ratio)) {
      placePlant(ctx, b, x, y, image)
      placePlant(sum, b, x, y, image)
      image.canvas.width = image.canvas.height = 0
      yield
    }
  }
  ctx.resetTransform()
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = overlapGain
  ctx.drawImage(surface, 0, 0)
  ctx.restore()
  surface.width = surface.height = 0
}

function scatterBand(a, b, value) {
  const t = clamp((value - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

// Expose a raster once, for a material painted in Canvas or for a slide on
// devices without WebGL. Transparent artwork is measured against white.
function scatterRaster(source, target, ratio, kind) {
  const w = source.width,
    h = source.height
  const ctx = target.getContext('2d', { alpha: false, willReadFrequently: true })
  if (source !== target) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(source, 0, 0)
  }
  const image = ctx.getImageData(0, 0, w, h)
  const halo = kind === 'cell' ? null : ctx.createImageData(w, h)
  scatterPixels(image.data, w, h, ratio, kind !== 'plate', halo?.data)
  ctx.putImageData(image, 0, 0)
  if (!halo) return
  // Cache the scattered light once per plate or detached plant.
  const light = slideCanvas()
  light.width = w
  light.height = h
  light.getContext('2d', { willReadFrequently: true }).putImageData(halo, 0, 0)
  ctx.save()
  ctx.resetTransform()
  ctx.globalCompositeOperation = 'screen'
  for (const band of plantGlow) {
    const diffuse = softenArtwork(light, band.radius * ratio, true)
    ctx.globalAlpha = band.strength
    ctx.drawImage(diffuse, 0, 0, w, h)
    diffuse.width = diffuse.height = 0
  }
  ctx.restore()
  light.width = light.height = 0
}

function exposePlantPixel(sharp, halo, i, contrast) {
  const peak = Math.max(sharp[i], sharp[i + 1]) / 255
  const pigment = scatterBand(0.01, 0.16, 0.89 * peak - sharp[i + 2] / 255) * scatterBand(0.08, 0.35, peak)
  if (!pigment) return
  const leaf = scatterBand(-0.032, 0.041, (sharp[i + 1] - sharp[i]) / 255)
  const folds = scatterBand(0.012, 0.35, contrast)
  for (let k = 0; k < 3; k++) {
    const light = sharp[i + k]
    const gain = amberGain[k] + leaf * (leafGain[k] - amberGain[k])
    const lift = (0.17 + 0.83 * folds) * gain * (1 - light / 255) - 0.28 * (1 - folds)
    sharp[i + k] = light + pigment * light * lift
    halo[i + k] = sharp[i + k]
  }
  halo[i + 3] = 255 * pigment
}

function scatterPixels(out, w, h, ratio, artwork, halo) {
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
      const contrast = Math.sqrt(dx * dx + dy * dy) / 255
      const edge = scatterBand(0.034, 0.68, contrast) * (0.36 + 0.25 * high)
      const intensity = 255 * (body + 0.75 * edge),
        white = 255 * 0.25 * edge
      for (let channel = 0; channel < 3; channel++) {
        const pigment = tint.ochre[channel] + leaf * (tint.leaf[channel] - tint.ochre[channel])
        const hue = tint.clear[channel] + chroma * (pigment - tint.clear[channel])
        out[i + channel] = intensity * hue + white * tint.interface[channel]
      }
      if (halo) exposePlantPixel(out, halo, i, contrast)
    }
  }
}

const scatteredArtwork = new WeakMap()
function darkArtwork(source, ratio, kind) {
  let image = scatteredArtwork.get(source)
  if (!image) {
    image = slideCanvas()
    image.width = source.width
    image.height = source.height
    scatterRaster(source, image, ratio, kind)
    scatteredArtwork.set(source, image)
  }
  return image
}
