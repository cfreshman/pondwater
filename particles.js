'use strict'

function opticalProgram(gl, vertex, fragment) {
  const program = gl.createProgram()
  try {
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const shader = gl.createShader(kind)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    // Check at link time: permit the driver to compile the two stages together.
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const diagnostics = gl
        .getAttachedShaders(program)
        .map((s) => gl.getShaderInfoLog(s))
        .join('\n')
      throw new Error([gl.getProgramInfoLog(program), diagnostics].join('\n'))
    }
    return program
  } catch (error) {
    gl.deleteProgram(program)
    throw error
  }
}

const grainVertex = `#version 300 es
in vec2 corner;
in vec4 ellipse;
in vec2 angleAndStroke;
in float isBacterium;
in vec4 fillColor, rimColor;
uniform vec4 view;
uniform float worldPixel;
out vec2 local;
flat out vec2 radius;
flat out float stroke, bacterium;
flat out vec4 fill, rim;
void main(){
  radius=ellipse.zw;
  stroke=angleAndStroke.y;
  local=(corner*2.-1.)*(radius+stroke*.5+worldPixel*1.4);
  float c=cos(angleAndStroke.x),s=sin(angleAndStroke.x);
  vec2 world=ellipse.xy+mat2(c,s,-s,c)*local;
  gl_Position=vec4((world-view.xy)/view.zw*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  fill=fillColor;rim=rimColor;bacterium=isBacterium;
}`
const grainFragment = `#version 300 es
precision highp float;
in vec2 local;
flat in vec2 radius;
flat in float stroke, bacterium;
flat in vec4 fill,rim;
uniform bool darkfield;
out vec4 pixel;
void main(){
  vec2 q=local/radius;
  float k=length(q);
  float d=k<.0001?-min(radius.x,radius.y):(k-1.)*k/max(.00001,length(q/radius));
  float aa=max(.0001,fwidth(d));
  float interior=clamp(.5-d/aa,0.,1.)*fill.a;
  float line=(clamp(.5-(d-stroke*.5)/aa,0.,1.)-clamp(.5-(d+stroke*.5)/aa,0.,1.))*rim.a;
  vec3 material=fill.rgb;
  if(bacterium>.5){
    // Sub-resolution cells scatter light. A resolved rod shows a denser centre.
    float resolved=smoothstep(.75,2.8,radius.x/aa);
    float nucleoid=exp(-dot(q*vec2(1.7,3.1),q*vec2(1.7,3.1)));
    material*=1.-.23*resolved*nucleoid;
    interior*=.84+.28*max(0.,1.-dot(q,q));
  }
  float alpha=line+interior*(1.-line);
  if(darkfield){
    vec3 color=bacterium>.5 ? vec3(.63,.73,.59) : normalize(fill.rgb+vec3(.04))*.81;
    vec3 scatter=color*interior*(bacterium>.5?.56:.61)+vec3(.69,.75,.64)*line*.63;
    pixel=vec4(scatter,max(scatter.r,max(scatter.g,scatter.b)));
    return;
  }
  pixel=vec4((rim.rgb*line+material*interior*(1.-line))/max(.00001,alpha),alpha);
}`

// One instanced draw for all grains, silt, cysts and resolved bacteria.
// Geometry stays procedural at the device resolution, including the glass rim.
class ParticleLayer {
  constructor(gl, corners) {
    this.gl = gl
    this.program = opticalProgram(gl, grainVertex, grainFragment)
    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, corners)
    const slot = (name) => gl.getAttribLocation(this.program, name)
    const corner = slot('corner')
    gl.enableVertexAttribArray(corner)
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
    this.buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    for (const [name, length, type, normalized, byteOffset] of [
      ['ellipse', 4, gl.FLOAT, false, 0],
      ['angleAndStroke', 2, gl.FLOAT, false, 16],
      ['isBacterium', 1, gl.FLOAT, false, 24],
      ['fillColor', 4, gl.UNSIGNED_BYTE, true, 28],
      ['rimColor', 4, gl.UNSIGNED_BYTE, true, 32],
    ]) {
      const loc = slot(name)
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, length, type, normalized, 36, byteOffset)
      gl.vertexAttribDivisor(loc, 1)
    }
    this.view = gl.getUniformLocation(this.program, 'view')
    this.pixel = gl.getUniformLocation(this.program, 'worldPixel')
    this.darkfield = gl.getUniformLocation(this.program, 'darkfield')
    this.capacity = 0
    gl.bindVertexArray(null)
  }

  add(x, y, rx, ry, angle, width, fill, alpha, rim, rimAlpha, bacterium = false) {
    const i = this.count++ * 9,
      f = this.floats,
      b = this.bytes
    f[i] = x
    f[i + 1] = y
    f[i + 2] = rx
    f[i + 3] = ry
    f[i + 4] = angle
    f[i + 5] = width
    f[i + 6] = Number(bacterium)
    const j = i * 4 + 28
    b[j] = fill >> 16
    b[j + 1] = fill >> 8
    b[j + 2] = fill
    b[j + 3] = Math.round(alpha * 255)
    b[j + 4] = rim >> 16
    b[j + 5] = rim >> 8
    b[j + 6] = rim
    b[j + 7] = Math.round(rimAlpha * 255)
  }

  draw(pond, view, darkfield = false) {
    const gl = this.gl,
      needed = (pond.microbes?.agents.length || 0) + pond.silt.length + pond.food.length * 2
    if (!needed) return
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    if (needed > this.capacity) {
      this.capacity = 2 ** Math.ceil(Math.log2(Math.max(64, needed)))
      this.bytes = new Uint8Array(this.capacity * 36)
      this.floats = new Float32Array(this.bytes.buffer)
      gl.bufferData(gl.ARRAY_BUFFER, this.bytes.byteLength, gl.DYNAMIC_DRAW)
    }
    this.count = 0
    if (pond.microbes) {
      for (const b of pond.microbes.agents) {
        if (b.value <= 0.012) continue
        const r = Math.sqrt(b.value) * 0.65,
          plane = Math.min(2, Math.floor(b.depth * 3))
        const fill = plane === 0 ? 0x778467 : plane === 1 ? 0x53644b : 0x40553f
        this.add(
          b.x,
          b.y,
          r * b.aspect,
          r,
          b.angle,
          0.32,
          fill,
          plane === 0 ? 0.24 : plane === 1 ? 0.43 : 0.58,
          0xebeddb,
          0.56,
          true,
        )
      }
    }
    for (const f of pond.silt) {
      this.add(
        f.x,
        f.y,
        f.r * (1.2 + 0.7 * f.depth),
        f.r * 0.72,
        f.angle,
        f.r > 0.9 ? 0.52 : 0,
        0x585b4a,
        0.11 + f.depth * 0.37,
        0xf0edd9,
        0.6,
      )
    }
    for (const f of pond.food) {
      if (f.resting) {
        const s = 1.1 + Math.sqrt(f.value) * 0.65
        this.add(f.x, f.y, s * 1.16, s * 0.87, f.angle, 0.58, 0xa59970, 0.18, 0x656b52, 0.55)
        this.add(f.x, f.y, s * 0.71, s * 0.42, f.angle + 0.22, 0, 0x717d50, 0.44, 0, 0)
      } else {
        const s = 0.5 + Math.sqrt(f.value) * 0.64
        const color = f.detritus ? 0x7d4e20 : (Math.round(105 + 35 * f.chemistry) << 16) | 0x8730
        this.add(f.x, f.y, s * 1.18, s * 0.69, f.angle, 0.43, color, f.detritus ? 0.73 : 0.7, 0xdbe2be, 0.72)
      }
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.bytes, 0, this.count * 36)
    gl.useProgram(this.program)
    gl.uniform1i(this.darkfield, darkfield)
    gl.bindVertexArray(this.vao)
    gl.uniform4f(this.view, view.left, view.top, view.width, view.height)
    gl.uniform1f(
      this.pixel,
      Math.max(view.width / gl.drawingBufferWidth, view.height / gl.drawingBufferHeight),
    )
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count)
  }
}
