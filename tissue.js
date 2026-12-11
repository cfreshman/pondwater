'use strict'

// Shade each moving body in the light transmitted through the slide.
// Inclusions are evaluated in the specimen's own coordinates.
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
uniform vec4 startNode[${MAX_NODES - 1}], endNode[${MAX_NODES - 1}];
uniform vec3 wormTangent[${SPINE}];
uniform float visibility;
uniform int pieces;
uniform vec4 anatomy, life;
uniform vec4 feedingSite;
uniform vec4 cytoplasm[${CYTOPLASM_GRAINS}];
uniform vec2 current;
uniform float markings;
const float CILIATE=0., DIATOM=1., DESMID=2., AMOEBA=3., WORM=4., BEAR=5., FLAGELLATE=6., BELL=7.;
${opticalNoise}
${pigmentGrain}
// Fraction of a pixel covered by a thin line, including unresolved filaments.
float lineCoverage(float distanceToAxis,float width,float pixelWidth){
  float hi=clamp(.5+(.5*width-distanceToAxis)/pixelWidth,0.,1.);
  float lo=clamp(.5-(.5*width+distanceToAxis)/pixelWidth,0.,1.);
  return hi-lo;
}
float organ(vec2 p,vec2 center,vec2 radius){
  vec2 q=(p-center)/radius;
  return 1.-smoothstep(.56,1.10,dot(q,q));
}
// Minimize distance to the skin of a cubic spine with a varying radius.
// The adjacent spans share both the centreline tangent and the taper.
void wormSpan(vec3 a,vec3 b,vec3 m0,vec3 m1,vec2 p,inout float t,out vec2 v,out vec2 axis,out float r){
  vec3 chord=b-a, quadratic=3.*chord-2.*m0-m1, cubic=m0+m1-2.*chord;
  for(int j=0;j<2;j++){
    vec3 center=a+t*(m0+t*(quadratic+t*cubic));
    vec3 velocity=m0+t*(2.*quadratic+3.*t*cubic), acceleration=2.*quadratic+6.*t*cubic;
    vec2 delta=center.xy-p;
    float gap=max(.0001,length(delta)), projected=dot(delta,velocity.xy);
    float speed2=max(.0001,dot(velocity.xy,velocity.xy));
    float curvature=speed2+dot(delta,acceleration.xy)-projected*velocity.z/gap-gap*acceleration.z;
    t=clamp(t-(projected-gap*velocity.z)/max(.25*speed2,curvature),0.,1.);
  }
  vec3 center=a+t*(m0+t*(quadratic+t*cubic));
  vec2 tangent=m0.xy+t*(2.*quadratic.xy+3.*t*cubic.xy);
  axis=tangent*inversesqrt(max(.0001,dot(tangent,tangent)));
  v=p-center.xy;
  r=max(0.,center.z);
}
void main(){
  float d=10000., filamentD=10000., filamentAxis=10000., depthSum=0., weights=0.;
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
    float r=mix(a.z,b.z,t), rr=dot(v,v);
    if(anatomy.w==FLAGELLATE && i>=${SPINE - 1}){
      float axisDistance=sqrt(rr);
      filamentD=min(filamentD,axisDistance-r);
      filamentAxis=min(filamentAxis,axisDistance);
      continue;
    }
    if(anatomy.w==WORM && i<${SPINE - 1}){
      vec3 m0=wormTangent[i], m1=wormTangent[i+1];
      // A Hermite segment departs from its chord by at most a quarter
      // of the greater end-tangent deviation. Only refine nearby spans.
      float reach=max(a.z,b.z)+5.+.25*max(length(m0.xy-seg),length(m1.xy-seg));
      if(rr<reach*reach){
        wormSpan(a.xyz,b.xyz,m0,m1,local,t,v,axis,r);
        rr=dot(v,v);
      }
    }
    float dist=sqrt(rr)-r;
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
    float join=anatomy.w==WORM ? 0. : max(blend-abs(d-dist),0.)/blend;
    d=min(d,dist)-join*join*blend*.25;
  }
  // One continuous membrane covers the root and the unpigmented filament.
  float filament=0.;
  if(anatomy.w==FLAGELLATE){
    const float junction=.32;
    filament=clamp(.5+.5*(d-filamentD)/junction,0.,1.);
    d=mix(d,filamentD,filament)-junction*filament*(1.-filament);
  }
  float focus=smoothstep(.62,1.,life.w);
  float aa=clamp(fwidth(d),.25,2.5)+.30*focus;
  float pixelWidth=max(length(dFdx(local)),length(dFdy(local)));
  float filamentPixel=max(.01,max(.78*pixelWidth,fwidth(filamentAxis)));
  float chamber=pow(depthSum,1./6.);
  // A narrow dark boundary and displaced return of light resolve transparent
  // walls. Integrate their widths over a display pixel at low magnification.
  float wall=(anatomy.w==AMOEBA?.19:anatomy.w==DIATOM?.27:.22)+min(.12,.003*anatomy.y);
  wall=mix(wall,.16,filament);
  float spread=sqrt(wall*wall+.20*aa*aa);
  float edgeDist=(d+.16*spread)/spread;
  float shell=(wall/spread)*exp(-.5*edgeDist*edgeDist);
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
  float inclusion=2.,darkCore=0.,facet=0.;
  for(int ix=-1;ix<=1;ix++) for(int iy=-1;iy<=1;iy++){
    vec2 n=vec2(ix,iy), tile=id+n;
    vec2 center=n+(vec2(hash(tile+7.3),hash(tile+15.1))-.5)*.86;
    float size=.045+.39*pow(hash(tile+91.7),2.7);
    vec2 v=(f-center)*vec2(.91,1.15);
    float dist=length(v)-size;
    if(dist<inclusion){
      inclusion=dist;darkCore=hash(tile+38.2);
      facet=dot(v,vec2(-.72,-.69))/max(length(v),.001);
    }
  }
  float inside=1.-smoothstep(-aa,aa,d);
  float lenses=exp(-14.*abs(inclusion))*chamber;
  float core=(1.-smoothstep(-.09,.04,inclusion))*chamber;
  const vec3 lamp=${brightfieldLamp};
  // Unstained tissue transmits most of the field. Optical depth accumulates
  // locally in pigment, digestive contents, or the mineral valve.
  float depth=clamp(chamber,0.,1.3);
  vec2 p=vec2(axial,across/anatomy.y);
  float side=markings<.5?-1.:1.;
  float load=clamp(life.y,.50,1.37);
  vec3 tau=vec3(.026,.032,.040)*(.60+.70*sediment);
  float textureStrength=.68;
  float foodVacuole=0.;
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
    tau+=vec3(.085,.14,.35)+vec3(.43,.99,2.13)*(leftPlate+rightPlate)*packing;
    float axialLine=across-vein*anatomy.y;
    float ribs=pow(.5+.5*cos(uv.x*4.3+.57*abs(axialLine)),3.);
    tau+=vec3(.20,.24,.26)*ribs*smoothstep(.22,1.2,abs(axialLine));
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
    tau+=plastid*(vec3(.85,.40,2.0)+vec3(.46,.52,.63)*furrow)*(.54+.62*packing);
    float pyrenoid=organ(p,vec2(halfCenter+.031*side,.032*side),vec2(.037,.063));
    tau+=vec3(.27,.33,.25)*pyrenoid;
    textureStrength=.38;
  }else if(anatomy.w==FLAGELLATE){
    vec2 bent=q+vec2(0.,.082*sin(10.*q.x+4.*markings));
    float plates=organ(bent,vec2(.33,.17),vec2(.26,.13))+organ(bent,vec2(.61,-.14),vec2(.25,.15))
      +.70*organ(q,vec2(.72,.10),vec2(.13,.10));
    float photo=smoothstep(.33,.82,anatomy.z);
    float clearings=smoothstep(.54,.78,fine+.21*(slow-.5));
    tau+=mix(vec3(.21,.36,.53),vec3(.76,.39,1.85),photo)*plates*packing*(1.-.51*clearings);
    float stigma=organ(q,vec2(.81+.045*markings,.14*side),vec2(.038,.064));
    tau+=vec3(.30,1.77,2.02)*photo*stigma;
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
    tau+=vec3(.070,.037,.016)*sediment+vec3(.24,.32,.28)*endoplasm*load;
    tau+=vec3(.20,.28,.17)*nucleus*(.69+.52*grain)+vec3(.090,.083,.066)*pellicle;
    tau*=1.-.77*min(1.,oral+vacuoles);
    // Unstained inclusions refract light around the clear vacuoles.
    tau+=vec3(.20)*4.*vacuoles*(1.-vacuoles)+vec3(.11)*pellicle;
    foodVacuole=gut*sediment*load*(1.-min(1.,vacuoles+oral));
    tau+=vec3(.20,.24,.24)*exp(-4.3*abs(groove-1.05))*smoothstep(.14,.25,axial)*(1.-smoothstep(.40,.51,axial));
  }else if(anatomy.w==BELL){
    float cup=1.-smoothstep(.16,.55,axial);
    float funnel=abs(p.y-side*(.19-axial*.39))*anatomy.y;
    float lip=exp(-abs(axial-(.072+.19*p.y*p.y))*anatomy.x*1.42)*(.37+.63*smoothstep(.06,.32,abs(p.y)));
    float basal=organ(q,vec2(.53,-side*.08),vec2(.28,.26));
    float band=(p.y-side*(.11-.22*sin(6.4*p.x)))*anatomy.y;
    float nucleus=exp(-band*band*.42)*smoothstep(.30,.41,axial)*(1.-smoothstep(.58,.73,axial));
    tau+=vec3(.22,.48,.78)*basal*(.28+1.05*sediment)*load+vec3(.16,.18,.13)*nucleus;
    tau+=vec3(.27,.30,.25)*(lip+cup*exp(-2.8*abs(funnel-1.15)));
    tau*=1.-.70*cup*exp(-funnel*funnel*.81);
    tau+=vec3(.14)*(lip+cup*exp(-2.8*abs(funnel-1.15)));
  }else if(anatomy.w==WORM){
    float tract=(across-.065*anatomy.y*sin(axial*8.+life.x))/(.42+.068*anatomy.y);
    float midgut=exp(-tract*tract)*smoothstep(.07,.28,axial)*(1.-smoothstep(.74,.96,axial));
    float lumen=1.-.34*exp(-tract*tract*8.);
    tau+=vec3(.46,.86,1.40)*midgut*lumen*(.26+1.29*sediment)*load;
    float muscles=exp(-abs(abs(p.y)-.28)*anatomy.y*1.9);
    tau+=(vec3(.062,.070,.055)+vec3(.09))*muscles*smoothstep(.08,.23,axial)*(1.-smoothstep(.76,.97,axial));
    float pharynx=organ(q,vec2(.165,0.),vec2(.095,.102));
    tau+=vec3(.14,.18,.19)*pharynx;
    tau+=vec3(.035)*(.5+.5*cos(uv.x*3.8))*smoothstep(.24,.42,abs(p.y));
    textureStrength=.25;
  }else if(anatomy.w==BEAR){
    float grains=smoothstep(.35,.76,slow*.55+grain*.63);
    float gutWall=.68+.32*cos(axial*29.6+slow*1.9+1.6*markings);
    tau+=vec3(.62,1.23,2.12)*gut*(.23+grains*.91)*(.69+.37*gutWall)*load;
    textureStrength=.61;
  }else if(anatomy.w==AMOEBA){
    tau+=vec3(.11,.115,.148)*gut*(.22+sediment)+vec3(.065,.077,.054)*packing*grain;
    textureStrength=.58;
  }
  vec3 col=lamp*exp(-depth*tau);
  if(foodVacuole>0.){
    // The original slide's ochre/olive food pigment varies by lineage.
    vec3 food=mix(vec3(.45,.30,.137),vec3(.31,.40,.13),smoothstep(.21,.78,anatomy.z));
    col=mix(col,lamp*food,clamp(.63*chamber*foodVacuole,0.,.70));
  }
  col-=textureStrength*(1.-.25*focus)*vec3(lenses*(.20-.13*facet)+.095*core*darkCore);
  if(anatomy.w==BEAR){
    // Transparent cuticle, four trunk folds and a narrow buccal tube
    // leading into a muscular pharyngeal bulb.
    float trunk=1.-smoothstep(.30,.53,abs(across)/anatomy.y);
    float collar=pow(.5+.5*cos((axial-.045)*25.76+.44*across/anatomy.y),13.);
    float flank=smoothstep(.08,.29,abs(p.y));
    col-=vec3(.13,.128,.12)*collar*chamber*trunk*(.68+.87*flank);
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
    col+=lamp*.03*collar*oblique*inside;
  }
  if(anatomy.w==AMOEBA){
    float clearCap=(.12+.18*advancing)*membraneRadius;
    col=mix(lamp*.985,col,.23+.77*smoothstep(0.,max(.6,clearCap),-d));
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
      vec3 inclusionDepth=mix(vec3(.56,.86,1.46),vec3(.76,.66,1.12),.5+.5*g.w);
      vec3 pigment=g.w<-.28?lamp*1.012:lamp*exp(-thickness*inclusionDepth*(.65+.64*fine));
      col=mix(col,pigment,a*(g.w<-.28?.68:.85));
      col-=vec3(.24,.23,.205)*rim;
      float glint=length(q+vec2(.30,.35)*r)/max(.3,r);
      col+=lamp*.10*exp(-glint*glint*12.)*a;
    }
  }
  float meal=feedingSite.z*exp(-dot(local-feedingSite.xy,local-feedingSite.xy)/max(1.5,anatomy.y*.6));
  col=mix(col,lamp*vec3(.58,.43,.23),chamber*meal*(.39+.13*sin(life.z*4.)));
  col+=lamp*textureStrength*(.12*core*(1.-darkCore)+(grain-.51)*.19*chamber);
  col+=lamp*clamp(dot(slope,vec2(-1.7,1.04)),-.24,.24)*.75;
  col*=1.-shell*(.34-.14*oblique);
  float inner=(d+2.15*spread)/(spread+.18);
  float outer=(d-1.65*spread)/(spread+.12);
  float glint=exp(-.5*inner*inner)*(.09+.055*oblique)+exp(-.5*outer*outer)*(.07-.04*oblique);
  col+=lamp*(1.-col)*glint;
  float coverage=max(inside,exp(-max(d,0.)/(.8+focus*.33)));
  // Expose the existing anatomy to the same light as the plant material.
  // Only resolved pigment receives the fine, zero-centred variation of a plastid.
  vec3 transmission=max(vec3(0.),col/lamp);
  float stain=smoothstep(.10,.49,max(transmission.r,transmission.g)-transmission.b);
  float resolved=(1.-smoothstep(.50,1.4,pixelWidth))*(1.-.59*focus);
  if(stain*resolved>.004){
    float density=1.+.37*stain*resolved*(pigmentGrain(uv+life.x)-.5);
    transmission=pow(max(transmission,vec3(.001)),vec3(density));
  }
  if(filament>0.){
    // Keep the original fine amber thread on clear water. Both the narrow
    // absorbing core and the weak optical rim transmit the local algal field.
    float rim=lineCoverage(filamentAxis,1.05,filamentPixel);
    float core=lineCoverage(filamentAxis,.45,filamentPixel);
    vec3 thread=mix(vec3(1.)+vec3(.077,.018,-.015)*rim,vec3(.385,.370,.265),.72*core);
    transmission=mix(transmission,thread,filament);
    coverage=mix(coverage,1.,filament);
  }
  vec3 field=texture(slide,screenUV).rgb;
  vec3 change=clamp(field*transmission,0.,1.)-field;
  vec3 need=max(-change/max(field,vec3(.001)),change/max(1.-field,vec3(.001)));
  float opacity=clamp(max(need.r,max(need.g,need.b)),0.,1.);
  pixel=vec4(clamp(field+change/max(.0001,opacity),0.,1.),coverage*visibility*opacity);
}`

class Tissue extends SlideOptics {
  static open(canvas) {
    const gl = slideContext(canvas)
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
    super(gl)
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
      'wormTangent[0]',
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
    gl.uniform1i(this.u.slide, 0)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    this.grains = new Float32Array(CYTOPLASM_GRAINS * 4)
    this.starts = new Float32Array((MAX_NODES - 1) * 4)
    this.ends = new Float32Array((MAX_NODES - 1) * 4)
    this.wormTangents = new Float32Array(SPINE * 3)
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
        const count = opticalNodeCount(c)
        const curvePad = wormCurvePad(c)
        if (c.plan.worm) gl.uniform3fv(u['wormTangent[0]'], wormSpineTangents(c.nodes, this.wormTangents))
        let x0 = Infinity,
          x1 = -Infinity,
          y0 = Infinity,
          y1 = -Infinity
        for (let i = 0; i < count; i++) {
          const b = opticalNode(c, i),
            r = b.r + 4 + curvePad
          x0 = Math.min(x0, b.x - r)
          x1 = Math.max(x1, b.x + r)
          y0 = Math.min(y0, b.y - r)
          y1 = Math.max(y1, b.y + r)
          if (!i) continue
          const filament = i >= c.nodeCount
          const a = (filament ? c.tail : c.nodes)[b.parent],
            idx = (i - 1) * 4
          const from = filament ? 1 : b.parent / (SPINE - 1),
            to = filament ? 1 : i < SPINE ? i / (SPINE - 1) : from + 0.025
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
        gl.uniform4fv(u['startNode[0]'], this.starts, 0, (count - 1) * 4)
        gl.uniform4fv(u['endNode[0]'], this.ends, 0, (count - 1) * 4)
        gl.uniform1i(u.pieces, count - 1)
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
          opticalReach(c) + 5,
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
