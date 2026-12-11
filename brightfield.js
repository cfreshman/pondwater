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

const opticalPigment = `
vec3 pigment(vec3 sharp,vec2 p,float resolved){
  float green=smoothstep(.055,.43,sharp.g-sharp.b)*smoothstep(-.06,.10,sharp.g-sharp.r);
  float amber=smoothstep(.08,.42,sharp.r-sharp.b)*smoothstep(.02,.21,sharp.r-sharp.g);
  float stain=max(green,amber*.74)*resolved;
  if(stain>.005){
    // Pigment packing varies within stained tissue. Clear sleeves transmit the lamp.
    float cloud=noise2(p*.16), mottling=noise2(p*.52+2.6*cloud);
    float fine=noise2(p*1.41);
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

  vec2 off=(uv-vec2(.46,.51))*1.76;
  float lamp=.027*(.48-dot(off,off))+.029*(noise2(uv*3.1+seed*.17)-.5);
  vec3 light=vec3(.846,.911,.876)+lamp+vec3(.009,.002,-.006)*(uv.x-uv.y);
  float grain=(hash(floor(uv/texel)+seed)-.5)*.012;
  pixel=vec4(clamp(light*sharp*soft+edge*.073+grain,0.,1.),1.);
}`

const plantVertex = `#version 300 es
uniform vec4 bounds, pose;
uniform vec2 viewSize;
out vec2 uv, local;
void main(){
  vec2 corner=vec2(gl_VertexID&1,gl_VertexID>>1);
  local=bounds.xy+corner*bounds.zw;
  uv=vec2(corner.x,1.-corner.y);
  vec2 screen=pose.xy+mat2(pose.z,pose.w,-pose.w,pose.z)*local;
  gl_Position=vec4(screen/viewSize*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`

const plantFragment = `#version 300 es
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
void main(){
  float z=heightPlane.x+dot(local,heightPlane.yz);
  float loss=1.-exp(-.005*z*z);
  float sigma=loss*density;
  vec3 color=textureLod(plant,uv,0.).rgb;
  if(sigma>.28){
    vec3 softened=defocus(plant,uv,vec2(sigma));
    color=mix(color,softened,smoothstep(.28,.65,sigma));
  }
  color=pigment(color,local+pattern,1.-loss);
  pixel=vec4(mix(vec3(1.),color,1.-.80*loss),1.);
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
    this.origin = uniform('fieldOrigin')
    this.seed = uniform('seed')
    gl.useProgram(this.program)
    gl.uniform1i(uniform('focalPlane'), 0)
    gl.uniform1i(uniform('distantPlane'), 1)
    this.plants = opticalProgram(gl, plantVertex, plantFragment)
    gl.useProgram(this.plants)
    gl.uniform1i(gl.getUniformLocation(this.plants, 'plant'), 1)
    this.plantUniforms = {}
    for (const name of ['heightPlane', 'pattern', 'density', 'bounds', 'pose', 'viewSize'])
      this.plantUniforms[name] = gl.getUniformLocation(this.plants, name)
    gl.bindTexture(gl.TEXTURE_2D, this.distant)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  expose(ctx, distant, pond, view) {
    const seed = pond.seed
    const gl = this.gl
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
    // Each specimen has its own continuous local height field and optical
    // transmission. Multiply the exposures so a crossing can retain both edges.
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE)
    gl.useProgram(this.plants)
    const u = this.plantUniforms,
      ratio = ctx.canvas.width / view.width
    gl.uniform2f(u.viewSize, view.width, view.height)
    gl.uniform1f(u.density, ratio)
    const scratch = document.createElement('canvas')
    visibleFixedBeds(pond, view, (b, x, y, co, si, left, top, right, bottom) => {
      const image = plantRaster(b, ratio, left, top, right, bottom, scratch, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image.canvas)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.uniform4f(u.bounds, left, top, image.width, image.height)
      gl.uniform4f(u.pose, x - view.left, y - view.top, co, si)
      gl.uniform3f(u.heightPlane, b.z, b.dzdx, b.dzdy)
      gl.uniform2f(u.pattern, b.seed % 719, (b.seed >>> 12) % 863)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    })
    scratch.width = scratch.height = 0
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    // Keep the exposed substrate on the GPU for the refraction sampler.
    gl.activeTexture(gl.TEXTURE0)
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(gl.canvas, 0, 0)
    ctx.restore()
  }
}
