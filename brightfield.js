'use strict'

const opticalNoise = `
float hash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise2(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}`

const plateVertex = `#version 300 es
out vec2 uv;
void main(){
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(uv*2.-1.,0.,1.);
}`

const gaussianFocus = `
// Integrate the optical blur in both directions. Pair adjacent texels for
// bilinear reads. Their Gaussian weights follow the subpixel sample position.
vec3 defocus(sampler2D source, vec2 coord, vec2 sigma){
  vec2 full=vec2(textureSize(source,0));
  int level=int(max(0.,floor(log2(max(1.,min(sigma.x,sigma.y)/1.75))+.5)));
  vec2 size=vec2(textureSize(source,level));
  vec2 center=coord*size-.5, first=floor(center)-5.;
  vec2 radius=sigma*size/full;
  vec2 falloff=-.5/max(vec2(.25),radius*radius-1./12.);
  vec2 tap[6], weight[6], total=vec2(0.);
  for(int i=0;i<6;i++){
    vec2 pos=first+float(i*2), d=pos-center;
    vec2 a=exp(d*d*falloff), b=exp((d+1.)*(d+1.)*falloff);
    weight[i]=a+b;
    tap[i]=(pos+.5+b/max(weight[i],vec2(1e-12)))/size;
    total+=weight[i];
  }
  vec3 light=vec3(0.);
  for(int y=0;y<6;y++) for(int x=0;x<6;x++)
    light+=weight[x].x*weight[y].y*textureLod(source,vec2(tap[x].x,tap[y].y),float(level)).rgb;
  return light/(total.x*total.y);
}
`

const brightfieldLamp = 'vec3(.846,.911,.876)'
const plateIllumination = `
vec3 slideLamp(vec2 uv,vec2 seed){
  vec2 off=(uv-vec2(.46,.51))*1.76;
  float lamp=.027*(.48-dot(off,off))+.029*(noise2(uv*3.1+seed*.17)-.5);
  return ${brightfieldLamp}+lamp+vec3(.009,.002,-.006)*(uv.x-uv.y);
}`
const pigmentGrain = `
float pigmentGrain(vec2 p){return noise2(p*1.41);}
`
const opticalPigment = `
${pigmentGrain}
vec3 pigment(vec3 sharp,vec2 p,float resolved){
  float green=smoothstep(.055,.43,sharp.g-sharp.b)*smoothstep(-.06,.10,sharp.g-sharp.r);
  float amber=smoothstep(.08,.42,sharp.r-sharp.b)*smoothstep(.02,.21,sharp.r-sharp.g);
  float stain=max(green,amber*.74)*resolved;
  if(stain>.005){
    // Pigment packing varies within stained tissue. Clear sleeves transmit the lamp.
    float cloud=noise2(p*.16), mottling=noise2(p*.52+2.6*cloud);
    float fine=pigmentGrain(p);
    float aggregate=smoothstep(.46,.78,mottling*.64+cloud*.36);
    float density=.67+.50*fine+.22*cloud+.93*aggregate;
    vec3 opticalDepth=-log(max(sharp,vec3(.009)));
    sharp=exp(-opticalDepth*mix(1.,density,stain)-vec3(.46,.52,.34)*aggregate*stain);
  }
  return sharp;
}`

const plateFragment = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D focalPlane, distantPlane;
uniform vec2 fieldSize, fieldOrigin, seed;
${opticalNoise}
${plateIllumination}

${opticalPigment}

void main(){
  vec2 p=fieldOrigin+vec2(uv.x,1.-uv.y)*fieldSize;
  vec2 texel=1./vec2(textureSize(focalPlane,0));
  vec3 sharp=texture(focalPlane,uv).rgb;
  // A small difference in refraction at either side of a resolved wall.
  vec2 edgeTap=vec2(.44,-.31)/fieldSize;
  vec3 left=texture(focalPlane,uv-edgeTap).rgb;
  vec3 right=texture(focalPlane,uv+edgeTap).rgb;
  float edge=dot(right-left,vec3(.23,.66,.11));
  sharp.r=mix(sharp.r,left.r,.17);
  sharp.b=mix(sharp.b,right.b,.21);

  sharp=pigment(sharp,p+seed,1.);

  float separation=noise2(p*.004+seed*.13);
  float blur=.42+.64*separation;
  vec2 sourceSize=vec2(textureSize(distantPlane,0));
  vec2 softUV=.5+(uv-.5)/(texel*sourceSize);
  // Only suspended dust is on this texture. The plants are exposed separately.
  float lod=max(0.,log2(max(1.,blur/(texel.x*fieldSize.x)))-.6);
  vec2 offsetUV=blur/fieldSize;
  vec3 soft=.36*textureLod(distantPlane,softUV,lod).rgb;
  soft+=.16*(textureLod(distantPlane,softUV+vec2(offsetUV.x,0),lod).rgb
            +textureLod(distantPlane,softUV-vec2(offsetUV.x,0),lod).rgb
            +textureLod(distantPlane,softUV+vec2(0,offsetUV.y),lod).rgb
            +textureLod(distantPlane,softUV-vec2(0,offsetUV.y),lod).rgb);
  // Unresolved material loses contrast against the transmitted light of the water.
  soft=mix(vec3(1.),soft,mix(.50,.28,separation));

  vec3 light=slideLamp(uv,seed);
  float grain=(hash(floor(uv/texel)+seed)-.5)*.012;
  pixel=vec4(clamp(light*sharp*soft+edge*.073+grain,0.,1.),1.);
}`

const plantVertex = `#version 300 es
uniform vec4 bounds, pose, atlasUV;
uniform vec2 viewSize;
out vec2 uv, local;
void main(){
  vec2 corner=vec2(gl_VertexID&1,gl_VertexID>>1);
  local=bounds.xy+corner*bounds.zw;
  uv=atlasUV.xy+vec2(corner.x,1.-corner.y)*atlasUV.zw;
  vec2 screen=pose.xy+mat2(pose.z,pose.w,-pose.w,pose.z)*local;
  gl_Position=vec4(screen/viewSize*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`

const plantOptics = `#version 300 es
precision highp float;
uniform sampler2D plant;
uniform vec3 heightPlane;
uniform vec2 pattern;
uniform float density;
in vec2 uv,local;
out vec4 pixel;
${opticalNoise}
${opticalPigment}
${gaussianFocus}
vec3 plantTransmission(vec2 coord, vec2 point){
  float z=heightPlane.x+dot(point,heightPlane.yz);
  float loss=1.-exp(-.005*z*z);
  float sigma=loss*density;
  vec3 color=textureLod(plant,coord,0.).rgb;
  if(sigma>.28){
    vec3 softened=defocus(plant,coord,vec2(sigma));
    color=mix(color,softened,smoothstep(.28,.65,sigma));
  }
  color=pigment(color,point+pattern,1.-loss);
  return mix(vec3(1.),color,1.-.80*loss);
}`

const plantFragment = `${plantOptics}
void main(){
  pixel=vec4(plantTransmission(uv,local),1.);
}`

function plantProgram(gl, fragment) {
  const program = opticalProgram(gl, plantVertex, fragment)
  gl.useProgram(program)
  gl.uniform1i(gl.getUniformLocation(program, 'plant'), 1)
  const u = {}
  for (const name of ['heightPlane', 'pattern', 'density', 'bounds', 'pose', 'viewSize', 'atlasUV'])
    u[name] = gl.getUniformLocation(program, name)
  return { program, u }
}

// A periodic stem has the same artwork on every side of the glass. Pack the
// visible pieces into padded pages to avoid a canvas-to-GPU transfer per stem.
function plantPages(pond, view, ratio, darkfield = false) {
  const plants = new Map()
  for (const piece of visibleFixedBeds(pond, view)) {
    if (!plants.has(piece.b)) plants.set(piece.b, [])
    plants.get(piece.b).push(piece)
  }
  const side = 2048,
    gap = 4
  const pages = []
  let page,
    x = 0,
    y = 0,
    rowHeight = 0
  function pack(pieces, left, top, right, bottom, draw) {
    const width = Math.ceil((right - left) * ratio),
      height = Math.ceil((bottom - top) * ratio)
    const w = Math.ceil((width + 2 * gap) / 4) * 4,
      h = Math.ceil((height + 2 * gap) / 4) * 4
    if (x + w > side) {
      x = 0
      y += rowHeight
      rowHeight = 0
    }
    if (!page || page.width > side || page.height > side || y + h > side || (w > side && page.tiles.length)) {
      page = { width: 0, height: 0, tiles: [] }
      pages.push(page)
      x = y = rowHeight = 0
    }
    page.tiles.push({ pieces, left, top, width, height, x: x + gap, y: y + gap, draw })
    page.width = Math.max(page.width, x + w)
    page.height = Math.max(page.height, y + h)
    x += w
    rowHeight = Math.max(rowHeight, h)
  }
  function packImages(pieces, draw) {
    // Even a fully clipped shoot consumes its share of the pigment stream.
    if (!pieces.length) return pack([], 0, 0, 1, 1, draw)
    const left = Math.min(...pieces.map((p) => p.left)),
      top = Math.min(...pieces.map((p) => p.top))
    const right = Math.max(...pieces.map((p) => p.right)),
      bottom = Math.max(...pieces.map((p) => p.bottom))
    // A split layer shares pigment state with its siblings. Rasterize it
    // exactly once, even when both ends wrap into the viewport.
    if (draw) return pack(pieces, left, top, right, bottom, draw)
    const area = pieces.reduce((sum, p) => sum + (p.right - p.left) * (p.bottom - p.top), 0)
    if (
      pieces.length > 1 &&
      ((right - left) * (bottom - top) > area * 1.2 || Math.max(right - left, bottom - top) * ratio > side)
    ) {
      for (const p of pieces) pack([p], p.left, p.top, p.right, p.bottom)
    } else pack(pieces, left, top, right, bottom)
  }
  for (const pieces of plants.values()) {
    if (!darkfield) packImages(pieces)
    else {
      for (const layer of plantLayers(pieces[0].b, true)) {
        const crops = pieces.map((p) => plantCrop(layer, p)).filter((p) => p.left < p.right && p.top < p.bottom)
        packImages(crops, layer.draw)
      }
    }
  }
  return pages
}

// Expose the stationary material once. Moving tissue samples the finished field.
class BrightfieldPlate {
  constructor(gl, focalTexture) {
    this.gl = gl
    this.focal = focalTexture
    this.distant = gl.createTexture()
    this.vao = gl.createVertexArray()
    this.program = opticalProgram(gl, plateVertex, plateFragment)
    const uniform = (name) => gl.getUniformLocation(this.program, name)
    this.size = uniform('fieldSize')
    this.origin = uniform('fieldOrigin')
    this.seed = uniform('seed')
    gl.useProgram(this.program)
    gl.uniform1i(uniform('focalPlane'), 0)
    gl.uniform1i(uniform('distantPlane'), 1)
    this.plants = plantProgram(gl, plantFragment)
    gl.bindTexture(gl.TEXTURE_2D, this.distant)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  *exposurePasses(ctx, distant, pond, view, keepOnGPU, darkfield) {
    const seed = pond.seed
    const gl = this.gl
    if (darkfield) this.darkPlate ||= new DarkfieldPlate(gl)
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    gl.disable(gl.BLEND)
    gl.useProgram(this.program)
    gl.bindVertexArray(this.vao)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.focal)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.distant)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, distant)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.uniform2f(this.size, view.width, view.height)
    gl.uniform2f(this.origin, view.left, view.top)
    gl.uniform2f(this.seed, seed % 719, (seed >>> 12) % 863)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (darkfield) this.darkPlate.begin(this.focal, seed, view)
    else {
      gl.enable(gl.BLEND)
      gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE)
    }
    const { program, u } = darkfield ? this.darkPlate.plants : this.plants
    gl.useProgram(program)
    const ratio = ctx.canvas.width / view.width
    gl.uniform2f(u.viewSize, view.width, view.height)
    gl.uniform1f(u.density, ratio)
    const scratch = slideCanvas()
    const ink = scratch.getContext('2d', { alpha: false })
    gl.activeTexture(gl.TEXTURE1)
    for (const page of plantPages(pond, view, ratio, darkfield)) {
      scratch.width = page.width
      scratch.height = page.height
      ink.fillStyle = '#fff'
      ink.fillRect(0, 0, page.width, page.height)
      ink.globalCompositeOperation = 'multiply'
      for (const tile of page.tiles) {
        ink.save()
        ink.beginPath()
        ink.rect(tile.x, tile.y, tile.width, tile.height)
        ink.clip()
        ink.setTransform(ratio, 0, 0, ratio, tile.x - tile.left * ratio, tile.y - tile.top * ratio)
        if (tile.draw) tile.draw(ink)
        else drawBed(ink, tile.pieces[0].b)
        ink.restore()
        yield
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scratch)
      gl.generateMipmap(gl.TEXTURE_2D)
      for (const tile of page.tiles) {
        if (!tile.pieces.length) continue
        const b = tile.pieces[0].b
        gl.uniform3f(u.heightPlane, b.z, b.dzdx, b.dzdy)
        gl.uniform2f(u.pattern, b.seed % 719, (b.seed >>> 12) % 863)
        for (const p of tile.pieces) {
          const w = p.right - p.left,
            h = p.bottom - p.top
          gl.uniform4f(u.bounds, p.left, p.top, w, h)
          gl.uniform4f(u.pose, p.x - view.left, p.y - view.top, p.co, p.si)
          gl.uniform4f(
            u.atlasUV,
            (tile.x + (p.left - tile.left) * ratio) / page.width,
            1 - (tile.y + (p.bottom - tile.top) * ratio) / page.height,
            (w * ratio) / page.width,
            (h * ratio) / page.height,
          )
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        }
      }
      yield
    }
    scratch.width = scratch.height = 0
    if (darkfield) this.darkPlate.finish(this.focal, view)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    if (keepOnGPU) return
    // Keep the exposed substrate on the GPU as the transmitted light under each cell.
    gl.activeTexture(gl.TEXTURE0)
    if (!darkfield)
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    // The live WebGL surface is cleared for the animals immediately after
    // this pass. Finish the snapshot now: a deferred cross-canvas copy can
    // pick up the cleared frame on WebKit. Worker slides transfer a bitmap
    // above and the animation loop never reads back from the GPU.
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
    const image = ctx.createImageData(w, h)
    const bytes = new Uint8Array(image.data.buffer)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
    const stride = w * 4, row = new Uint8Array(stride)
    for (let a = 0, b = (h - 1) * stride; a < b; a += stride, b -= stride) {
      row.set(bytes.subarray(a, a + stride))
      bytes.copyWithin(a, b, b + stride)
      bytes.set(row, b)
    }
    ctx.putImageData(image, 0, 0)
  }
}

function slideContext(canvas, preserveDrawingBuffer = false) {
  return canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
    depth: false,
    stencil: false,
    preserveDrawingBuffer,
  })
}

class SlideOptics {
  constructor(gl) {
    this.gl = gl
    this.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    for (const param of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, param, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    this.plate = new BrightfieldPlate(gl, this.tex)
  }
  substrate(canvas) {
    const gl = this.gl
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, canvas)
  }
}

// A spare slide uses the same plate renderer as the visible slide. Its work
// can run to completion in a worker or in small passes on older browsers.
class SlideFieldBaker {
  *paint({ sample, view, width, height, gpu, darkfield }, transfer = false) {
    if (gpu && (!this.optics || this.optics.gl.isContextLost())) {
      // The local fallback yields between passes on this private surface.
      const gl = slideContext(slideCanvas(), !transfer)
      if (!gl) throw new Error('Background WebGL is unavailable')
      this.optics = new SlideOptics(gl)
    }
    const optics = gpu ? this.optics : null
    if (optics) {
      const surface = optics.gl.canvas
      if (surface.width !== width) surface.width = width
      if (surface.height !== height) surface.height = height
    }
    const field = slideCanvas()
    field.width = width
    field.height = height
    const ctx = field.getContext('2d', { alpha: false })
    const sx = width / view.width,
      sy = height / view.height
    ctx.setTransform(sx, 0, 0, sy, -view.left * sx, -view.top * sy)
    yield* substratePasses(ctx, sample, optics, view, transfer && gpu, darkfield)
    if (optics?.gl.isContextLost()) throw new Error('Background WebGL context lost')
    if (transfer) {
      const image = (optics ? optics.gl.canvas : field).transferToImageBitmap()
      field.width = field.height = 0
      return image
    }
    return field
  }
}
