'use strict'

// Draw the matrix, its surface cells and the smaller internal spheroids in
// one instanced exposure. Their optical depth comes from the rotating 3D pose.
const volvoxVertex = `#version 300 es
in vec2 corner;
in vec4 site, surface;
in float kind;
uniform mat3 basis;
uniform vec3 center;
uniform vec4 view;
uniform float pixelWidth;
out vec2 local, screenUV;
flat out vec2 axes, light;
flat out float blur, tone, material, surfaceLight;
void main(){
  vec3 p=center+basis*site.xyz, n=basis*surface.xyz;
  float side=length(n.xy);
  vec2 dir=kind<1.5||side<.001 ? vec2(1.,0.) : n.xy/side;
  if(kind>=1.5){
    float tilt=(fract(13.41*surface.w)-.5)*5.4;
    dir=mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*dir;
  }
  light=vec2(dot(vec2(-.76,-.65),dir),dot(vec2(-.76,-.65),vec2(-dir.y,dir.x)));
  axes=kind<1.5 ? vec2(site.w) : site.w*vec2(.86+.15*abs(n.z),.90+.10*surface.w);
  // The microscope stays on the slide. Even the farthest cell spreads by
  // less than a sixth of a simulation unit and a small fraction of its radius.
  float depthLoss=1.-exp(-.005*p.z*p.z);
  blur=min(.16,.13*site.w)*depthLoss;
  surfaceLight=(1.-.09*depthLoss)*(kind<1.5?1.:(.51+.49*smoothstep(-.50,.75,n.z))*(.69+.31*abs(n.z)));
  local=(2.*corner-1.)*(axes+2.9*blur+1.6*pixelWidth);
  vec2 world=p.xy+mat2(dir.x,dir.y,-dir.y,dir.x)*local;
  screenUV=(world-view.xy)/view.zw;
  screenUV.y=1.-screenUV.y;
  gl_Position=vec4(2.*screenUV-1.,0.,1.);
  material=kind; tone=surface.w;
}`

const volvoxFragment = `#version 300 es
precision highp float;
in vec2 local,screenUV;
flat in vec2 axes, light;
flat in float blur,tone,material,surfaceLight;
uniform sampler2D slide;
uniform mat3 basis;
uniform float pixelWidth;
uniform bool darkfield;
out vec4 pixel;
${opticalNoise}
${darkfieldOptics}
void main(){
  vec2 q=local/axes;
  float radial=length(q), r=axes.y;
  float distance=(radial-1.)*r;
  float aa=max(.055,.49*pixelWidth);
  float sharp=1.-smoothstep(-aa,aa,distance);
  float sigma=sqrt(.26*r*r+blur*blur+aa*aa);
  float soft=.52*r*r/(sigma*sigma)*exp(-.5*dot(local/vec2(axes.x/r,1.),local/vec2(axes.x/r,1.))/(sigma*sigma));
  float resolved=exp(-1.4*blur*blur/(r*r+.02));
  float face=dot(q,light)/max(.001,radial);
  float returned=0.;
  vec3 tau=vec3(0.);
  vec3 scatter=vec3(0.);
  if(material<1.5){
    float width=sqrt(.12+aa*aa+.36*blur*blur);
    float wall=.36/width*exp(-.5*distance*distance/(width*width));
    float thickness=sqrt(max(0.,1.-radial*radial));
    if(material<.5){
      tau=vec3(.006,.004,.011)*thickness+vec3(.17,.18,.13)*wall;
      returned=.095*face*wall;
      if(darkfield)scatter=vec3(.47,.61,.20)*wall*(.42+.18*face)+vec3(.014,.021,.003)*thickness;
    }else{
      // The developing spheroid has a clear sleeve around folded, pigmented
      // tissue. Register the folds to its near surface even as the colony turns.
      vec3 pos=transpose(basis)*vec3(local,thickness*r);
      vec2 tex=pos.xy+.62*pos.z+tone*79.;
      float fold=noise2(tex*.28), speck=noise2(tex*.88+2.5*fold);
      float detail=1.-.76*blur;
      float packed=.25+.98*fold+.58*speck;
      float sleeve=1.-smoothstep(.69,.88+.12*(fold-.5),radial);
      float developing=sleeve*packed*(.31+.69*thickness)*(1.-.47*tone);
      float diffuse=soft*.38*(1.-.32*tone);
      tau=vec3(.83,.66,1.33)*mix(diffuse,developing,detail)+vec3(.19,.20,.14)*wall;
      returned=.105*face*wall;
      if(darkfield){
        float interior=sleeve*(.28+.53*thickness)*(.56+.36*fold+.17*speck);
        scatter=vec3(.60,.80,.13)*interior+vec3(.86,.92,.40)*wall*(.52+.19*face);
      }
    }
  }else{
    // A slightly eccentric chloroplast leaves a clear rim towards the
    // outside of each cell. Defocused absorption spreads over a wider area.
    vec2 body=q+vec2(.12,.09*(tone-.5));
    float plastid=1.-smoothstep(.65,1.04,length(body*vec2(1.03,1.12)));
    float pockets=noise2(q*3.1+tone*52.6);
    vec2 lumen=body-vec2(.23+.12*tone,.13-.21*tone);
    float clear=1.-smoothstep(.29,.65,length(lumen*vec2(1.,1.13)));
    float sharpMass=sharp*(.044+plastid*(.79+.89*pockets)*(1.-.91*clear));
    float mass=mix(soft,sharpMass,resolved)*surfaceLight;
    vec3 chlorophyll=mix(vec3(.82,.60,1.41),vec3(1.40,.99,1.98),tone);
    tau=chlorophyll*mass*(material>2.5?1.18:1.);
    float width=sqrt(.15*.15+aa*aa);
    float wall=.15/width*exp(-.5*distance*distance/(width*width))*resolved;
    tau+=vec3(.43,.46,.36)*wall*(.90-.38*face);
    returned=wall*.105*max(0.,face);
    if(darkfield){
      vec3 plastidLight=mix(vec3(.49,.72,.14),vec3(.77,.91,.27),tone);
      float lumenLight=sharp*clear*plastid*(.11+.16*max(0.,face));
      scatter=plastidLight*(1.-exp(-1.8*mass))+surfaceLight*vec3(.91,.95,.61)*(wall*(.39+.20*face)+lumenLight);
      if(material>2.5)scatter*=.58+.13*surfaceLight;
    }
  }
  if(darkfield){pixel=scatteringExposure(scatter,1.);return;}
  vec3 trans=exp(-tau)+returned;
  vec3 field=texture(slide,screenUV).rgb;
  vec3 delta=clamp(field*trans,0.,1.)-field;
  vec3 need=max(-delta/max(field,vec3(.001)),delta/max(1.-field,vec3(.001)));
  float alpha=max(need.r,max(need.g,need.b));
  if(alpha<.001)discard;
  pixel=vec4(clamp(field+delta/alpha,0.,1.),alpha);
}`

class VolvoxLayer {
  constructor(gl, corners) {
    this.gl = gl
    this.program = opticalProgram(gl, volvoxVertex, volvoxFragment)
    this.basis = new Float32Array(9)
    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, corners)
    const corner = gl.getAttribLocation(this.program, 'corner')
    gl.enableVertexAttribArray(corner)
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
    this.data = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.data)
    this.slots = []
    for (const [name, size, offset] of [
      ['site', 4, 0],
      ['surface', 4, 4],
      ['kind', 1, 8],
    ]) {
      const at = gl.getAttribLocation(this.program, name)
      gl.enableVertexAttribArray(at)
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, VOLVOX_STRIDE * 4, offset * 4)
      gl.vertexAttribDivisor(at, 1)
      this.slots.push({ at, size, offset })
    }
    this.u = {}
    for (const name of ['basis', 'center', 'view', 'pixelWidth', 'darkfield'])
      this.u[name] = gl.getUniformLocation(this.program, name)
  }

  draw(colonies, pond, view, darkfield = false) {
    const gl = this.gl,
      u = this.u
    gl.useProgram(this.program)
    gl.bindVertexArray(this.vao)
    if (!colonies?.length) return
    if (this.vertices !== colonies[0].vertices) {
      this.vertices = colonies[0].vertices
      gl.bindBuffer(gl.ARRAY_BUFFER, this.data)
      const mesh = new Float32Array(colonies.reduce((total, c) => total + c.vertices.length, 0))
      let start = 0
      for (const c of colonies) {
        mesh.set(c.vertices, start)
        start += c.vertices.length
      }
      gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
    }
    gl.uniform4f(u.view, view.left, view.top, view.width, view.height)
    gl.uniform1i(u.darkfield, darkfield)
    gl.uniform1f(
      u.pixelWidth,
      Math.max(view.width / gl.drawingBufferWidth, view.height / gl.drawingBufferHeight),
    )
    gl.bindBuffer(gl.ARRAY_BUFFER, this.data)
    let first = 0
    for (const c of colonies) {
      for (const { at, size, offset } of this.slots)
        gl.vertexAttribPointer(at, size, gl.FLOAT, false, VOLVOX_STRIDE * 4, (first + offset) * 4)
      gl.uniformMatrix3fv(u.basis, false, volvoxBasis(c, this.basis))
      aroundEdges(
        c.x,
        c.y,
        c.radius + 15,
        pond.width,
        pond.height,
        (x, y) => {
          gl.uniform3f(u.center, x, y, c.z)
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, c.vertices.length / VOLVOX_STRIDE)
        },
        null,
        view,
      )
      first += c.vertices.length
    }
  }
}

// The Canvas path projects the same cells. Reuse small transmission profiles
// across specimens and frames; the live orientation and focal distance vary.
const volvoxStamps = new Map()
function volvoxStamp(kind, tone, softness, darkfield) {
  const key = (darkfield ? 128 : 0) + kind * 32 + tone * 8 + softness
  if (volvoxStamps.has(key)) return volvoxStamps.get(key)
  const image = slideCanvas()
  image.width = image.height = 64
  const ctx = image.getContext('2d'),
    grad = ctx.createRadialGradient(30, 31, 0, 32, 32, 31)
  if (darkfield && kind === VOLVOX_MATRIX) {
    grad.addColorStop(0, 'rgba(117,151,43,.023)')
    grad.addColorStop(.92, 'rgba(106,141,40,.037)')
    grad.addColorStop(.976, 'rgba(173,198,78,.29)')
  } else if (darkfield && kind === VOLVOX_DAUGHTER) {
    grad.addColorStop(0, 'rgba(166,198,53,.67)')
    grad.addColorStop(.77, 'rgba(143,175,41,.63)')
    grad.addColorStop(.90, 'rgba(95,122,32,.31)')
    grad.addColorStop(.96, 'rgba(204,220,104,.66)')
  } else if (darkfield) {
    grad.addColorStop(0, 'rgba(164,196,52,.76)')
    grad.addColorStop(.39, 'rgba(197,219,77,.87)')
    grad.addColorStop(.69, 'rgba(119,157,42,.65)')
    grad.addColorStop(.89, 'rgba(231,238,154,.78)')
  } else if (kind === VOLVOX_MATRIX || kind === VOLVOX_DAUGHTER) {
    const daughter = kind === VOLVOX_DAUGHTER
    grad.addColorStop(0, daughter ? 'rgba(125,146,53,.46)' : 'rgba(122,145,85,.014)')
    grad.addColorStop(0.88, daughter ? 'rgba(163,177,83,.28)' : 'rgba(122,145,85,.008)')
    grad.addColorStop(0.95, 'rgba(107,123,78,' + (daughter ? 0.25 : 0.11) + ')')
  } else {
    const soft = softness / 7,
      ink = 82 + tone * 9
    grad.addColorStop(0, 'rgba(' + ink + ',' + (ink + 29) + ',29,.88)')
    grad.addColorStop(0.32, 'rgba(' + (ink + 29) + ',' + (ink + 51) + ',52,.77)')
    grad.addColorStop(0.63, 'rgba(' + ink + ',' + (ink + 22) + ',27,' + (0.84 - 0.55 * soft) + ')')
    grad.addColorStop(0.84, 'rgba(122,140,66,' + (0.43 - 0.28 * soft) + ')')
  }
  grad.addColorStop(1, 'rgba(151,158,83,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 64, 64)
  if (kind >= VOLVOX_CELL && softness < 5) {
    const resolved = 1 - softness / 5
    ctx.globalCompositeOperation = 'destination-out'
    const cup = ctx.createRadialGradient(38, 29, 3, 38, 29, 15)
    cup.addColorStop(0, 'rgba(0,0,0,' + 0.87 * resolved + ')')
    cup.addColorStop(1, 'transparent')
    ctx.fillStyle = cup
    ctx.fillRect(0, 0, 64, 64)
    ctx.globalCompositeOperation = 'source-over'
    ctx.strokeStyle = darkfield ? 'rgba(235,239,174,' + .54*resolved + ')' : 'rgba(79,82,52,' + 0.46 * resolved + ')'
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.ellipse(32, 32, 28, 27, 0, 0.15, 4.25)
    ctx.stroke()
  }
  volvoxStamps.set(key, image)
  return image
}

const canvasVolvoxBasis = new Float32Array(9)
function drawVolvox2D(ctx, c, pond, view, darkfield = false) {
  const b = volvoxBasis(c, canvasVolvoxBasis),
    v = c.vertices
  ctx.save()
  ctx.globalCompositeOperation = darkfield ? 'screen' : 'multiply'
  const opacity = ctx.globalAlpha
  aroundEdges(
    c.x,
    c.y,
    c.radius + 15,
    pond.width,
    pond.height,
    (x, y) => {
      for (let i = 0; i < v.length; i += VOLVOX_STRIDE) {
        const px = x + b[0] * v[i] + b[3] * v[i + 1] + b[6] * v[i + 2]
        const py = y + b[1] * v[i] + b[4] * v[i + 1] + b[7] * v[i + 2]
        const z = c.z + b[2] * v[i] + b[5] * v[i + 1] + b[8] * v[i + 2]
        const r = v[i + 3],
          kind = v[i + 8],
          depthLoss = focusLoss(z),
          blur = Math.min(0.16, 0.13 * r) * depthLoss
        const soft = kind >= VOLVOX_CELL ? blur / r : 0
        const size = r * Math.sqrt(1 + 3.5 * soft * soft)
        const nz = b[2] * v[i + 4] + b[5] * v[i + 5] + b[8] * v[i + 6]
        const facing = clamp((nz + 0.5) / 1.25, 0, 1)
        const light =
          (1 - 0.09 * depthLoss) *
          (0.51 + 0.49 * facing * facing * (3 - 2 * facing)) *
          (0.69 + 0.31 * Math.abs(nz))
        ctx.globalAlpha = opacity * (kind >= VOLVOX_CELL ? light / (1 + 3.5 * soft * soft) : 1)
        const stamp = volvoxStamp(
          kind,
          Math.min(3, Math.floor(v[i + 7] * 4)),
          Math.min(7, Math.round(soft * 4)),
          darkfield,
        )
        if (kind >= VOLVOX_CELL && soft < 1.1) {
          const nx = b[0] * v[i + 4] + b[3] * v[i + 5] + b[6] * v[i + 6],
            ny = b[1] * v[i + 4] + b[4] * v[i + 5] + b[7] * v[i + 6]
          ctx.save()
          ctx.translate(px, py)
          const tilt = (((13.41 * v[i + 7]) % 1) - 0.5) * 5.4
          ctx.rotate(Math.atan2(ny, nx) + tilt)
          const rx = size * (0.86 + 0.15 * Math.abs(nz)),
            ry = size * (0.9 + 0.1 * v[i + 7])
          ctx.drawImage(stamp, -rx, -ry, 2 * rx, 2 * ry)
          ctx.restore()
        } else ctx.drawImage(stamp, px - size, py - size, 2 * size, 2 * size)
      }
    },
    null,
    view,
  )
  ctx.restore()
}
