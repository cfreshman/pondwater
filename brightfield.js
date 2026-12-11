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

const plateFragment = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 pixel;
uniform sampler2D focalPlane, distantPlane;
uniform vec2 fieldSize, seed;
${opticalNoise}

void main(){
  vec2 p=vec2(uv.x,1.-uv.y)*fieldSize;
  vec2 texel=1./vec2(textureSize(focalPlane,0));
  vec3 sharp=texture(focalPlane,uv).rgb;
  // A small difference in refraction at either side of a resolved wall.
  vec2 edgeTap=vec2(.44,-.31)/fieldSize;
  vec3 left=texture(focalPlane,fract(uv-edgeTap)).rgb;
  vec3 right=texture(focalPlane,fract(uv+edgeTap)).rgb;
  float edge=dot(right-left,vec3(.23,.66,.11));
  sharp.r=mix(sharp.r,left.r,.17);
  sharp.b=mix(sharp.b,right.b,.21);

  float green=smoothstep(.055,.43,sharp.g-sharp.b)*smoothstep(-.06,.10,sharp.g-sharp.r);
  float amber=smoothstep(.08,.42,sharp.r-sharp.b)*smoothstep(.02,.21,sharp.r-sharp.g);
  float stain=max(green,amber*.74);
  if(stain>.005){
    // Pigment packing varies within stained tissue. Clear sleeves transmit the lamp.
    vec2 s=p+seed;
    float cloud=noise2(s*.16), mottling=noise2(s*.52+2.6*cloud);
    float fine=noise2(s*1.41);
    float aggregate=smoothstep(.46,.78,mottling*.64+cloud*.36);
    float density=.67+.50*fine+.22*cloud+.93*aggregate;
    vec3 opticalDepth=-log(max(sharp,vec3(.009)));
    sharp=exp(-opticalDepth*mix(1.,density,stain)-vec3(.46,.52,.34)*aggregate*stain);
  }

  // Integrate transmitted light across the blur circle for material outside
  // the focal plane. Different wavelengths have slightly different spreads.
  float blur=1.8+3.8*noise2(p*.004+seed*.13);
  vec2 size=vec2(textureSize(distantPlane,0));
  float lod=max(0.,log2(max(1.,blur*size.x/fieldSize.x)));
  vec2 delta=vec2(.35,.20)*blur/fieldSize;
  vec3 soft=textureLod(distantPlane,uv,lod).rgb*.44;
  soft+=.28*(textureLod(distantPlane,uv+delta,lod).rgb+textureLod(distantPlane,uv-delta,lod).rgb);
  soft.b=mix(soft.b,textureLod(distantPlane,uv-delta*.40,lod+.30).b,.35);

  vec2 off=(uv-vec2(.46,.51))*1.76;
  float lamp=.027*(.48-dot(off,off))+.029*(noise2(uv*3.1+seed*.17)-.5);
  vec3 light=vec3(.846,.911,.876)+lamp+vec3(.009,.002,-.006)*(uv.x-uv.y);
  float grain=(hash(floor(uv/texel)+seed)-.5)*.012;
  pixel=vec4(clamp(light*sharp*soft+edge*.073+grain,0.,1.),1.);
}`

// Expose the stationary material once, before uploading the finished field for
// refraction through moving animals. No full-screen filter runs during swimming.
class BrightfieldPlate {
  constructor(gl, focalTexture) {
    this.gl = gl
    this.focal = focalTexture
    this.distant = gl.createTexture()
    this.vao = gl.createVertexArray()
    this.program = opticalProgram(gl, plateVertex, plateFragment)
    const uniform = (name) => gl.getUniformLocation(this.program, name)
    this.size = uniform('fieldSize')
    this.seed = uniform('seed')
    gl.useProgram(this.program)
    gl.uniform1i(uniform('focalPlane'), 0)
    gl.uniform1i(uniform('distantPlane'), 1)
    gl.bindTexture(gl.TEXTURE_2D, this.distant)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)
  }

  expose(ctx, distant, pond) {
    const gl = this.gl
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    gl.disable(gl.BLEND)
    gl.useProgram(this.program)
    gl.bindVertexArray(this.vao)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.focal)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.distant)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, distant)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.uniform2f(this.size, pond.width, pond.height)
    gl.uniform2f(this.seed, pond.seed % 719, (pond.seed >>> 12) % 863)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    // Keep the exposed substrate on the GPU for the refraction sampler.
    gl.activeTexture(gl.TEXTURE0)
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    gl.enable(gl.BLEND)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(gl.canvas, 0, 0)
    ctx.restore()
  }
}
