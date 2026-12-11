'use strict'

// Refract the procedural slide through the moving tissue hull. No specimen
// textures are sampled: inclusions are evaluated in material coordinates.
const tissueTypes = {
  ciliate: 0,
  diatom: 1,
  desmid: 2,
  amoeba: 3,
  worm: 4,
  tardigrade: 5,
  flagellate: 6,
  bell: 7,
}

const tissueVertex = `#version 300 es
in vec2 corner;
uniform vec4 bounds, pose;
uniform vec2 viewSize;
out vec2 local;
out vec2 screenUV;
void main(){
  local=mix(bounds.xy,bounds.zw,corner);
  vec2 world=pose.xy+mat2(pose.z,pose.w,-pose.w,pose.z)*local;
  screenUV=vec2(world.x/viewSize.x,1.-world.y/viewSize.y);
  gl_Position=vec4(screenUV*2.-1.,0.,1.);
}`

const tissueFragment = `#version 300 es
precision highp float;
in vec2 local;
in vec2 screenUV;
out vec4 pixel;
uniform sampler2D slide;
uniform vec2 viewSize;
uniform vec4 startNode[${MAX_NODES - 1}], endNode[${MAX_NODES - 1}];
uniform float visibility;
uniform int pieces;
uniform vec4 anatomy, life;
uniform vec4 feedingSite;
uniform vec4 cytoplasm[${CYTOPLASM_GRAINS}];
uniform vec2 current;
uniform float markings;
const float CILIATE=0., DIATOM=1., DESMID=2., AMOEBA=3., WORM=4., BEAR=5., FLAGELLATE=6., BELL=7.;
${opticalNoise}
float organ(vec2 p,vec2 center,vec2 radius){
  vec2 q=(p-center)/radius;
  return 1.-smoothstep(.56,1.10,dot(q,q));
}
void main(){
  float d=10000., depthSum=0., weights=0.;
  float invWidth2=1./max(1.,anatomy.y*anatomy.y);
  float invHalfWidth2=1./max(1.,anatomy.y*anatomy.y*.25);
  vec2 material=vec2(0.);
  float blend=clamp(anatomy.y*.067,.55,1.95);
  float membraneRadius=.5*sqrt(anatomy.x*anatomy.y), advancing=0.;
  if(anatomy.w==AMOEBA){
    // Smooth polar contour. Sampling directions are a mesh, not anatomical lobes.
    float q=dot(local,local)<.000001?0.:fract(atan(local.y,local.x)/6.2831853+1.)*float(pieces);
    int j=int(floor(q));float t=fract(q),t2=t*t;
    advancing=mix(startNode[j%pieces].w,startNode[(j+1)%pieces].w,t);
    float p0=endNode[(j+pieces-1)%pieces].w,p1=endNode[j%pieces].w;
    float p2=endNode[(j+1)%pieces].w,p3=endNode[(j+2)%pieces].w;
    float a=.5*(-p0+3.*p1-3.*p2+p3),b=.5*(2.*p0-5.*p1+4.*p2-p3),c=.5*(p2-p0);
    membraneRadius=max(.4,((a*t+b)*t+c)*t+p1);
    float slope=(3.*a*t2+2.*b*t+c)*float(pieces)/(6.2831853*membraneRadius);
    float radial=length(local)/membraneRadius;
    d=(radial-1.)*membraneRadius*inversesqrt(1.+slope*slope);
    float z2=max(0.,1.-radial*radial);depthSum=z2*z2*z2;
  }else for(int i=0;i<${MAX_NODES - 1};i++){
    if(i>=pieces) break;
    vec4 a=startNode[i], b=endNode[i];
    vec2 seg=b.xy-a.xy, q=local-a.xy;
    float seg2=max(.0001,dot(seg,seg)), t=clamp(dot(q,seg)/seg2,0.,1.);
    vec2 v=q-seg*t, axis=seg*inversesqrt(seg2);
    float r=mix(a.z,b.z,t), rr=dot(v,v), dist=sqrt(rr)-r;
    float z2=max(0.,r*r-rr)*invHalfWidth2;
    depthSum+=z2*z2*z2;
    if(i<10&&anatomy.w!=AMOEBA&&anatomy.w!=BEAR){
      // Map both directions of the tangent plane, including the round ends.
      // Smoothly interpolate the maps across joints instead of selecting
      // a different set of texture coordinates on each side of an overlap.
      float spread=.04+rr*invWidth2;
      float weight=1./(spread*spread);
      material+=weight*vec2(mix(a.w,b.w,t)*anatomy.x+dot(v,axis),axis.x*v.y-axis.y*v.x);
      weights+=weight;
    }
    float join=max(blend-abs(d-dist),0.)/blend;
    d=min(d,dist)-join*join*blend*.25;
  }
  float focus=smoothstep(.62,1.,life.w);
  float aa=clamp(fwidth(d),.25,2.5)+.30*focus;
  float chamber=pow(depthSum,1./6.);
  float shell=exp(-abs(d+.10)/(.23+aa*.23+focus*.21));
  // Broad, lobed cells carry a continuous planar cytoplasm through all
  // pseudopods. Its coordinates stay defined even away from the axial spine.
  vec2 uv=(anatomy.w==AMOEBA||anatomy.w==BEAR) ? vec2(anatomy.x*.5-local.x,local.y) : material/max(weights,.00001);
  if(anatomy.w==AMOEBA){
    float radial=length(local)/membraneRadius;
    float squeeze=clamp(.5*sqrt(anatomy.x*anatomy.y)/membraneRadius,.42,1.65);
    vec2 flowing=local*mix(1.,squeeze,.78*smoothstep(.04,1.,radial));
    uv=vec2(anatomy.x*.5-flowing.x,flowing.y);
  }
  float axial=clamp(uv.x/anatomy.x,0.,1.),across=uv.y;
  vec2 m=uv+life.x+vec2(.23*sin(life.z+uv.y*.13),.15*cos(life.z*.7+uv.x*.11));
  if(anatomy.w==AMOEBA)m+=current;
  float slow=noise2(m*.13), fine=noise2(m*.96), dust=noise2(m*2.25);
  float grain=.52*fine+.31*noise2(m*.42)+.17*dust;
  float gut=(1.-smoothstep(.14,.74,abs(across/(anatomy.y*.43)-.21*sin(axial*8.+life.x))))
    *smoothstep(.06,.28,axial)*(1.-smoothstep(.66,.96,axial));
  if(anatomy.w==AMOEBA)gut=.14+.8*smoothstep(.35,.78,slow*.72+noise2(m*.22+3.8)*.34);
  float sediment=clamp((slow*.53+grain*.6-.24)*1.6,0.,1.);
  float relief=chamber*(.52+.08*slow+.07*gut*sediment);
  vec2 slope=vec2(dFdx(relief),dFdy(relief))/max(aa,.6);
  vec2 outward=vec2(dFdx(d),dFdy(d))/max(.25,length(vec2(dFdx(d),dFdy(d))));
  float oblique=dot(outward,vec2(-.77,.64));
  if(d>2.8+aa) discard;
  // Derivatives above need neighbouring fragments. Only surviving tissue
  // pixels need the nine-cell inclusion search and pigment detail below.
  vec2 cell=m/(1.8+.81*anatomy.z), id=floor(cell), f=fract(cell)-.5;
  float inclusion=2.,darkCore=0.;
  for(int ix=-1;ix<=1;ix++) for(int iy=-1;iy<=1;iy++){
    vec2 n=vec2(ix,iy), tile=id+n;
    vec2 center=n+(vec2(hash(tile+7.3),hash(tile+15.1))-.5)*.86;
    float size=.045+.39*pow(hash(tile+91.7),2.7);
    vec2 v=(f-center)*vec2(.91,1.15);
    float dist=length(v)-size;
    if(dist<inclusion){inclusion=dist;darkCore=hash(tile+38.2);}
  }
  float inside=1.-smoothstep(-aa,aa,d);
  float lenses=exp(-14.*abs(inclusion))*chamber;
  float core=(1.-smoothstep(-.09,.04,inclusion))*chamber;
  vec3 medium=texture(slide,screenUV+clamp(slope*12.,vec2(-3.),vec2(3.))/viewSize).rgb;
  // Unstained tissue transmits most of the field. Optical depth accumulates
  // locally in pigment, digestive contents, or the mineral valve.
  float depth=clamp(chamber,0.,1.3);
  vec2 p=vec2(axial,across/anatomy.y);
  float side=markings<.5?-1.:1.;
  float load=clamp(life.y,.50,1.37);
  vec3 tau=vec3(.026,.032,.040)*(.60+.70*sediment);
  float textureStrength=.68;
  // The anatomy is fixed in the body's own coordinates. Short-range
  // variations break up plastid margins and pigment without shifting the hull.
  vec2 tissueWarp=vec2(slow-.5,fine*.6+slow*.4-.5);
  vec2 q=p+tissueWarp*vec2(.067,.107);
  float packing=.60+.79*sediment+.47*smoothstep(.55,.80,fine*.62+slow*.38);
  if(anatomy.w==DIATOM){
    float vein=.033*sin(axial*7.+markings*4.);
    float transverse=q.y-vein;
    float leftPlate=organ(vec2(q.x,transverse-.045*sin(q.x*9.)),vec2(.43,.15),vec2(.36,.14));
    float rightPlate=organ(vec2(q.x,transverse+.04*sin(q.x*12.+2.)),vec2(.58,-.15),vec2(.34,.15));
    float gold=smoothstep(.30,.73,grain+.28*(slow-.5));
    vec3 fucoxanthin=mix(vec3(.12,.48,1.95),vec3(.72,1.79,3.54),gold);
    tau+=vec3(.030,.086,.24)+fucoxanthin*(leftPlate+rightPlate)*packing;
    float axialLine=across-vein*anatomy.y;
    float ribs=pow(.5+.5*cos(uv.x*4.3+.57*abs(axialLine)),3.);
    tau+=vec3(.23,.28,.34)*ribs*smoothstep(.22,1.2,abs(axialLine));
    tau*=1.-.51*exp(-2.4*abs(axialLine));
    textureStrength=.20;
  }else if(anatomy.w==DESMID){
    float halfCenter=axial<.5?.265:.735;
    vec2 lobe=(q-vec2(halfCenter,.022*side))/vec2(.24,.41);
    float radial=length(lobe),angle=radial<.001?0.:atan(lobe.y,lobe.x);
    float folds=.5+.5*cos(4.*angle+2.4*slow+markings*4.);
    float margin=.89+.18*(folds-.5)+.15*(fine-.5);
    float waist=smoothstep(.014,.091,abs(q.x-.5));
    float plastid=waist*(1.-smoothstep(margin-.22,margin+.10,radial));
    float furrow=folds*smoothstep(.19,.65,radial);
    float foldsInLight=smoothstep(.43,.71,grain+.16*folds);
    vec3 chlorophyll=mix(vec3(.53,.14,2.43),vec3(1.53,.62,3.82),foldsInLight);
    tau+=plastid*(chlorophyll+vec3(.41,.58,.41)*furrow)*(.58+.65*packing);
    float pyrenoid=organ(p,vec2(halfCenter+.031*side,.032*side),vec2(.037,.063));
    tau+=vec3(.59,.69,.37)*pyrenoid;
    textureStrength=.38;
  }else if(anatomy.w==FLAGELLATE){
    vec2 bent=q+vec2(0.,.082*sin(10.*q.x+4.*markings));
    float plates=organ(bent,vec2(.33,.17),vec2(.26,.13))+organ(bent,vec2(.61,-.14),vec2(.25,.15))
      +.70*organ(q,vec2(.72,.10),vec2(.13,.10));
    float photo=smoothstep(.33,.82,anatomy.z);
    float clearings=smoothstep(.54,.78,fine+.21*(slow-.5));
    vec3 plastid=mix(vec3(.20,.61,1.46),vec3(1.14,.32,2.95),photo);
    tau+=plastid*plates*packing*(1.-.63*clearings);
    float stigma=organ(q,vec2(.81+.045*markings,.14*side),vec2(.038,.064));
    tau+=vec3(.19,2.36,3.16)*photo*stigma;
    textureStrength=.43;
  }else if(anatomy.w==CILIATE){
    float groove=(p.y-side*(.29-.73*(p.x-.17)))*anatomy.y;
    float oral=exp(-groove*groove*.52)*smoothstep(.08,.17,axial)*(1.-smoothstep(.39,.53,axial));
    float vacuoles=organ(p,vec2(.17,-side*.035),vec2(.060,.112))+
      organ(p,vec2(.79,side*.055),vec2(.072,.122));
    float nucleus=organ(q+vec2(0.,.053*sin(axial*12.)),vec2(.53,-side*.073),vec2(.166,.13));
    float endoplasm=smoothstep(.26,.78,.62*slow+.38*fine)*gut;
    // The pellicle carries rows of basal bodies toward the oral groove.
    float rows=pow(.5+.5*cos(uv.y*2.65+.55*sin(axial*8.+markings)),5.);
    float pellicle=rows*(.35+.65*pow(.5+.5*cos(uv.x*3.45),3.))*smoothstep(.12,.39,abs(p.y));
    // Food vacuoles lie within the granular interior, behind the clear cortex.
    vec3 contents=fract(life.x*vec3(.618034,.414214,.732051));
    float frontLoad=organ(q,vec2(.27+.14*contents.x,(.09+.12*contents.y)*side),
      vec2(.040+.045*contents.z,.061+.060*contents.y));
    float rearLoad=organ(q,vec2(.62+.12*contents.y,(contents.x-.5)*.43),
      vec2(.046+.042*contents.y,.074+.052*contents.z));
    vec3 ochre=vec3(.31,.91,1.88),olive=vec3(.88,.48,2.15);
    vec3 ingesta=frontLoad*mix(ochre,olive,contents.y)*smoothstep(.08,.78,contents.z)
      +rearLoad*mix(ochre,olive,contents.z)*smoothstep(.12,.84,contents.x);
    tau+=vec3(.12,.065,.033)*sediment+vec3(.37,.49,.27)*endoplasm*load;
    tau+=ingesta*(.29+.94*packing)*load;
    tau+=vec3(.26,.49,.28)*nucleus*(.65+.68*grain)+vec3(.14,.17,.13)*pellicle;
    tau*=1.-.77*min(1.,oral+vacuoles);
    tau+=vec3(.20,.24,.24)*exp(-4.3*abs(groove-1.05))*smoothstep(.14,.25,axial)*(1.-smoothstep(.40,.51,axial));
  }else if(anatomy.w==BELL){
    float cup=1.-smoothstep(.16,.55,axial);
    float funnel=abs(p.y-side*(.19-axial*.39))*anatomy.y;
    float lip=exp(-abs(axial-(.072+.19*p.y*p.y))*anatomy.x*1.42)*(.37+.63*smoothstep(.06,.32,abs(p.y)));
    float basal=organ(q,vec2(.53,-side*.08),vec2(.28,.26));
    float band=(p.y-side*(.11-.22*sin(6.4*p.x)))*anatomy.y;
    float nucleus=exp(-band*band*.42)*smoothstep(.30,.41,axial)*(1.-smoothstep(.58,.73,axial));
    float packets=smoothstep(.32,.76,slow*.45+grain*.65);
    tau+=mix(vec3(.14,.48,1.06),vec3(.58,1.23,2.30),packets)*basal*(.39+1.24*sediment)*load;
    tau+=vec3(.21,.33,.20)*nucleus+vec3(.35,.43,.32)*(lip+cup*exp(-2.8*abs(funnel-1.15)));
    tau*=1.-.70*cup*exp(-funnel*funnel*.81);
  }else if(anatomy.w==WORM){
    float tract=(across-.065*anatomy.y*sin(axial*8.+life.x))/(.42+.068*anatomy.y);
    float midgut=exp(-tract*tract*.68)*smoothstep(.07,.28,axial)*(1.-smoothstep(.74,.96,axial));
    float lumen=1.-.43*exp(-tract*tract*8.);
    float bolus=smoothstep(.28,.76,grain+.24*(slow-.5));
    vec3 digesta=mix(vec3(.24,.68,1.89),vec3(.78,1.59,2.80),bolus);
    tau+=digesta*midgut*lumen*(.46+1.32*sediment)*load;
    float muscles=exp(-abs(abs(p.y)-.28)*anatomy.y*1.9);
    tau+=vec3(.062,.070,.055)*muscles*smoothstep(.08,.23,axial)*(1.-smoothstep(.76,.97,axial));
    float pharynx=organ(q,vec2(.165,0.),vec2(.095,.102));
    tau+=vec3(.12,.29,.43)*pharynx;
    tau+=vec3(.035)*(.5+.5*cos(uv.x*3.8))*smoothstep(.24,.42,abs(p.y));
    textureStrength=.25;
  }else if(anatomy.w==BEAR){
    float grains=smoothstep(.35,.76,slow*.55+grain*.63);
    float gutWall=.68+.32*cos(axial*29.6+slow*1.9+1.6*markings);
    float foregut=smoothstep(.13,.31,axial)*(1.-smoothstep(.37,.56,axial));
    vec3 meal=mix(vec3(.27,.66,1.66),vec3(.71,1.67,3.32),grains);
    meal=mix(meal,vec3(1.12,.67,2.51),.77*foregut*smoothstep(.40,.75,slow+.18*markings));
    tau+=meal*gut*(.47+1.13*grains)*(.69+.45*gutWall)*load;
    tau+=vec3(.046,.11,.18)*sediment*(.35+.65*gutWall);
    textureStrength=.61;
  }else if(anatomy.w==AMOEBA){
    float dense=smoothstep(.44,.76,slow*.62+fine*.38);
    tau+=mix(vec3(.083,.16,.23),vec3(.49,.39,.75),dense)*gut*(.48+sediment);
    tau+=vec3(.070,.094,.056)*packing*grain;
    textureStrength=.58;
  }
  vec3 col=medium*exp(-depth*tau);
  col-=textureStrength*(1.-.32*focus)*(vec3(.16,.145,.12)*lenses+vec3(.058,.056,.048)*core*darkCore);
  if(anatomy.w==BEAR){
    // Transparent cuticle, four trunk folds and a narrow buccal tube
    // leading into a muscular pharyngeal bulb.
    float trunk=1.-smoothstep(.30,.53,abs(across)/anatomy.y);
    float collar=pow(.5+.5*cos((axial-.045)*25.76+.44*across/anatomy.y),13.);
    float flank=smoothstep(.08,.29,abs(p.y));
    col-=vec3(.070,.065,.054)*collar*chamber*trunk*(.68+.87*flank);
    float tube=across/(.42+.006*anatomy.x);
    float channel=exp(-tube*tube);
    float front=1.-smoothstep(.125,.22,axial);
    col-=vec3(.17,.15,.11)*channel*front*chamber;
    col-=vec3(.08,.063,.041)*channel*front*feedingSite.z*(.5+.5*cos(axial*44.-feedingSite.w));
    float contraction=1.+.14*feedingSite.z*sin(feedingSite.w);
    vec2 bulb=vec2((axial-.207)*11.8,across/(.106*anatomy.y*contraction));
    col-=vec3(.11,.1,.078)*exp(-8.*abs(length(bulb)-.83))*chamber;
    float stylet=abs(across)-(.58+axial*anatomy.y*.61);
    col-=vec3(.113,.107,.091)*exp(-abs(stylet)*2.4)*front*chamber;
    col+=vec3(.03)*collar*oblique*inside;
  }
  if(anatomy.w==AMOEBA){
    float clearCap=(.12+.18*advancing)*membraneRadius;
    col=mix(medium*.985,col,.23+.77*smoothstep(0.,max(.6,clearCap),-d));
    // Individually advected inclusions make internal streams visible
    // independently of the membrane's changing outline.
    for(int i=0;i<${CYTOPLASM_GRAINS};i++){
      vec4 g=cytoplasm[i];
      vec2 q=(local-g.xy)*vec2(.94,1.06);
      float distance=length(q),r=g.z;
      if(distance>r+aa*2.4)continue;
      float a=1.-smoothstep(r-aa*.43,r+aa*.43,distance);
      float rim=exp(-abs(distance-r)*2.8/max(.45,aa))*.31;
      float thickness=sqrt(max(0.,1.-dot(q,q)/max(.01,r*r)));
      vec3 inclusionDepth=mix(vec3(.36,1.14,2.42),vec3(1.18,.57,2.28),smoothstep(-.12,.52,g.w));
      vec3 pigment=g.w<-.28?medium*1.012:medium*exp(-thickness*inclusionDepth*(.65+.64*fine));
      col=mix(col,pigment,a*(g.w<-.28?.68:.85));
      col-=vec3(.24,.23,.205)*rim;
      float glint=length(q+vec2(.30,.35)*r)/max(.3,r);
      col+=vec3(.10)*exp(-glint*glint*12.)*a;
    }
  }
  float meal=feedingSite.z*exp(-dot(local-feedingSite.xy,local-feedingSite.xy)/max(1.5,anatomy.y*.6));
  col=mix(col,vec3(.58,.43,.23),chamber*meal*(.39+.13*sin(life.z*4.)));
  col+=textureStrength*(vec3(.12)*core*(1.-darkCore)+vec3((grain-.51)*.19*chamber));
  col+=vec3(clamp(dot(slope,vec2(-1.7,1.04)),-.19,.19))*.54;
  col-=shell*vec3(.39,.40,.36);
  col+=oblique*shell*vec3(.14,.14,.13)+exp(-abs(d-.79)/(.35+aa*.24))*vec3(.11,.12,.112);
  col+=vec3(.012,-.002,-.012)*oblique*shell;
  float coverage=max(inside,exp(-max(d,0.)/(.8+focus*.33)));
  // Factor the observed colour into a translucent layer over the original field.
  // This lets a loose strand or another cell show through an unpigmented lobe.
  vec3 field=texture(slide,screenUV).rgb;
  vec3 change=clamp(col,0.,1.)-field;
  vec3 need=max(-change/max(field,vec3(.001)),change/max(1.-field,vec3(.001)));
  float opacity=clamp(max(need.r,max(need.g,need.b))+.065,.10,1.);
  pixel=vec4(clamp(field+change/opacity,0.,1.),coverage*visibility*opacity);
}`

class Tissue {
  static open(canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      depth: false,
      stencil: false,
    })
    if (!gl) return null
    let renderer
    try {
      renderer = new Tissue(gl)
    } catch (error) {
      console.warn('Tissue renderer unavailable', error)
      return null
    }
    return renderer
  }
  constructor(gl) {
    this.gl = gl
    const program = opticalProgram(gl, tissueVertex, tissueFragment)
    this.program = program
    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    gl.useProgram(program)
    this.u = {}
    for (const name of [
      'bounds',
      'pose',
      'viewSize',
      'pieces',
      'anatomy',
      'life',
      'startNode[0]',
      'endNode[0]',
      'slide',
      'feedingSite',
      'cytoplasm[0]',
      'current',
      'visibility',
      'markings',
    ])
      this.u[name] = gl.getUniformLocation(program, name)
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    const attr = gl.getAttribLocation(program, 'corner')
    gl.enableVertexAttribArray(attr)
    gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0)
    this.particles = new ParticleLayer(gl, buffer)
    this.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    for (const param of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, param, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.uniform1i(this.u.slide, 0)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    this.plate = new BrightfieldPlate(gl, this.tex)
    this.grains = new Float32Array(CYTOPLASM_GRAINS * 4)
    this.starts = new Float32Array((MAX_NODES - 1) * 4)
    this.ends = new Float32Array((MAX_NODES - 1) * 4)
  }
  substrate(canvas) {
    const gl = this.gl
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, canvas)
  }
  viewport() {
    this.gl.viewport(0, 0, this.gl.drawingBufferWidth, this.gl.drawingBufferHeight)
  }
  draw(pond, view) {
    const gl = this.gl,
      u = this.u
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    this.particles.draw(pond, view)
    gl.useProgram(this.program)
    gl.bindVertexArray(this.vao)
    gl.uniform2f(u.viewSize, view.width, view.height)
    for (const group of [pond.remnants, pond.cells])
      for (const c of group) {
        let x0 = Infinity,
          x1 = -Infinity,
          y0 = Infinity,
          y1 = -Infinity
        for (let i = 0; i < c.nodeCount; i++) {
          const b = c.nodes[i],
            r = b.r + 4
          x0 = Math.min(x0, b.x - r)
          x1 = Math.max(x1, b.x + r)
          y0 = Math.min(y0, b.y - r)
          y1 = Math.max(y1, b.y + r)
          if (!i) continue
          const a = c.nodes[b.parent],
            idx = (i - 1) * 4
          const from = b.parent / (SPINE - 1),
            to = i < SPINE ? i / (SPINE - 1) : from + 0.025
          this.starts[idx] = a.x
          this.starts[idx + 1] = a.y
          this.starts[idx + 2] = a.r
          this.starts[idx + 3] = c.membrane
            ? clamp(c.membrane.sectors[i - 1].flux / (c.length * 0.35), 0, 1.5)
            : from
          this.ends[idx] = b.x
          this.ends[idx + 1] = b.y
          this.ends[idx + 2] = b.r
          this.ends[idx + 3] = c.plan.lobe ? Math.hypot(b.x, b.y) + b.r : to
        }
        gl.uniform4fv(u['startNode[0]'], this.starts, 0, (c.nodeCount - 1) * 4)
        gl.uniform4fv(u['endNode[0]'], this.ends, 0, (c.nodeCount - 1) * 4)
        gl.uniform1i(u.pieces, c.nodeCount - 1)
        gl.uniform4f(u.bounds, x0, y0, x1, y1)
        gl.uniform1f(u.visibility, c.fade ?? 1)
        gl.uniform4f(u.anatomy, c.length, c.width, c.genes.light, tissueTypes[c.genes.form])
        gl.uniform1f(u.markings, c.genes.markings)
        if (c.membrane) {
          for (let i = 0; i < c.membrane.grains.length; i++) {
            const g = c.membrane.grains[i],
              k = i * 4
            this.grains[k] = g.x
            this.grains[k + 1] = g.y
            this.grains[k + 2] = g.radius
            this.grains[k + 3] = g.tint
          }
          gl.uniform2f(u.current, c.membrane.streamX, -c.membrane.streamY)
          gl.uniform4fv(u['cytoplasm[0]'], this.grains)
        }
        const link = c.grip
        if (link || c.gulp) {
          const site = link ? (link.hunter === (c.source || c) ? link.from : link.to) : c.gulp.site
          const point = anchor(c, site)
          const travel = link ? 0 : clamp((pond.time - c.gulp.time) / 0.32, 0, 1)
          const gut = c.nodes[c.membrane ? 0 : 4]
          gl.uniform4f(
            u.feedingSite,
            (point.x * c.cos + point.y * c.sin) * (1 - travel) + gut.x * travel,
            (point.y * c.cos - point.x * c.sin) * (1 - travel) + gut.y * travel,
            link ? Number(link.feedingContact === true) : 1 - travel,
            link ? link.pumpPhase || 0 : travel * TAU,
          )
        } else gl.uniform4f(u.feedingSite, 0, 0, 0, 0)
        gl.uniform4f(
          u.life,
          c.pattern % 1349,
          0.46 + (0.77 * c.energy) / c.reserve,
          c.gait * 0.14,
          c.stalk?.bed ? c.stalk.bed.phase / TAU : (c.pattern % 79) / 79,
        )
        aroundEdges(
          c.x,
          c.y,
          c.bound + 5,
          pond.width,
          pond.height,
          (x, y) => {
            gl.uniform4f(u.pose, x - view.left, y - view.top, c.cos, c.sin)
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
          },
          c.entry?.axis,
          view,
        )
      }
  }
}
