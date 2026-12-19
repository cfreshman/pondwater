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
uniform vec2 current, vacuoleScale;
uniform float markings, golden, division;
uniform bool darkfield;
const float CILIATE=0., DIATOM=1., DESMID=2., AMOEBA=3., WORM=4., BEAR=5., FLAGELLATE=6., BELL=7.;
${opticalNoise}
${pigmentGrain}
${darkfieldOptics}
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
// A section through packed grains. The channels record absorbing material,
// clear inclusions and directional relief. Deeper particles resolve more softly.
vec3 granularSection(vec2 uv,float pitch,float pixelWidth,vec2 light){
  vec2 grid=uv/pitch;
  grid+=.78*vec2(noise2(grid*.27),noise2(grid*.31+38.5));
  vec2 first=floor(grid-.5), relative=grid-first-.5;
  vec3 sampleMass=vec3(0.);
  for(int i=0;i<2;i++)for(int j=0;j<2;j++){
    vec2 n=vec2(i,j), tile=first+n;
    vec2 jitter=vec2(hash(tile+7.3),hash(tile+19.8))-.5;
    vec2 delta=relative-n-.66*jitter;
    float angle=(hash(tile+3.7)-.5)*3.6;
    vec2 axis=vec2(cos(angle),sin(angle));
    vec2 q=vec2(dot(delta,axis),dot(delta,vec2(-axis.y,axis.x)));
    float shape=hash(tile+56.4), radius=.42+.21*shape;
    q.y*=1.06+.64*shape;
    float d=length(q)-radius;
    float focus=hash(tile+72.1);
    float edge=.040+.13*focus+.34*pixelWidth/pitch;
    float thickness=1.-smoothstep(-radius*.56-edge,edge,d);
    float kind=hash(tile+35.9);
    if(kind<.81)sampleMass.x+=thickness*(.56+.71*shape);
    else sampleMass.y+=thickness;
    float facing=dot(delta,light)/max(.008,length(delta));
    sampleMass.z+=exp(-abs(d)/edge)*facing*(1.-.68*focus)*(.55+.45*shape);
  }
  return sampleMass;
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
  float d=10000., filamentD=10000., filamentAxis=10000., filamentHeight=0., depthSum=0., weights=0.;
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
    d+=.18*(noise2(local*.73+life.x)-.5);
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
      if(axisDistance<filamentAxis){
        filamentAxis=axisDistance;
        filamentHeight=mix(a.w,b.w,t);
      }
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
  if(division>0. && (anatomy.w==FLAGELLATE || anatomy.w==DIATOM)){
    // The seam grows from the flagellated end, or closes symmetrically
    // along the length of the two silica valves.
    vec2 plane=material/max(.00001,weights);
    float along=plane.x/anatomy.x;
    float front=anatomy.w==FLAGELLATE ? 1.-along : abs(along-.5)*2.;
    float gap=min(division*.58,(division*1.08-front)*anatomy.x);
    d=max(d,gap-abs(plane.y));
  }
  // One continuous membrane covers the root and the unpigmented filament.
  float filament=0.;
  if(anatomy.w==FLAGELLATE){
    const float junction=.32;
    filament=clamp(.5+.5*(d-filamentD)/junction,0.,1.);
    d=mix(d,filamentD,filament)-junction*filament*(1.-filament);
  }
  float focus=smoothstep(.62,1.,life.w);
  bool thinSkin=anatomy.w==FLAGELLATE||anatomy.w==AMOEBA;
  float aa=thinSkin ? clamp(fwidth(d),.12,2.5)+.15*focus : clamp(fwidth(d),.25,2.5)+.30*focus;
  float pixelWidth=max(length(dFdx(local)),length(dFdy(local)));
  float filamentPixel=max(.01,max(.78*pixelWidth,fwidth(filamentAxis)));
  float chamber=pow(depthSum,1./6.);
  // A narrow dark boundary and displaced return of light resolve transparent
  // walls. Integrate their widths over a display pixel at low magnification.
  float wall=anatomy.w==AMOEBA ? .13+min(.055,.0015*anatomy.y) : (anatomy.w==DIATOM?.27:.22)+min(.12,.003*anatomy.y);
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
    vec2 flowing=local*mix(1.,squeeze,.34*smoothstep(.04,1.,radial));
    uv=vec2(anatomy.x*.5-flowing.x,flowing.y);
  }
  float axial=clamp(uv.x/anatomy.x,0.,1.),across=uv.y;
  vec2 materialLight=-.76*dFdx(uv)+.65*dFdy(uv);
  materialLight/=max(.001,length(materialLight));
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
  float particlePitch=anatomy.w==AMOEBA ? .29+.005*anatomy.y : 1.8+.81*anatomy.z;
  vec2 cell=m/particlePitch, id=floor(cell), f=fract(cell)-.5;
  float inclusion=2.,darkCore=0.,facet=0.;
  for(int ix=-1;ix<=1;ix++) for(int iy=-1;iy<=1;iy++){
    vec2 n=vec2(ix,iy), tile=id+n;
    vec2 center=n+(vec2(hash(tile+7.3),hash(tile+15.1))-.5)*.86;
    float size=anatomy.w==AMOEBA ? .11+.30*hash(tile+91.7) : .045+.39*pow(hash(tile+91.7),2.7);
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
  float granularRelief=0.;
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
    float layer=smoothstep(-.02,.16+.042*anatomy.y,-d)*(1.-filament);
    depth=max(depth,layer*.78);
    float photo=smoothstep(.33,.82,anatomy.z);
    if(golden<1.){
      // The green euglenoid carries many plastids around its reservoir and nucleus.
      float pitch=.48+.099*anatomy.y;
      vec3 plastids=granularSection(uv+life.x,pitch,pixelWidth,materialLight);
      float reservoir=organ(q,vec2(.83,.092*side),vec2(.108,.184));
      float canal=exp(-32.*abs(q.y-side*(.05+.36*(.85-axial))))*smoothstep(.84,.96,axial);
      float nucleus=organ(q,vec2(.40+.10*markings,-.087*side),vec2(.089,.137));
      float clearing=clamp(.79*reservoir+.59*canal+.52*nucleus,0.,.92);
      float bed=noise2((uv+life.x)*.62/pitch+2.1*slow);
      float packing=(.18+.61*bed+.32*grain+.97*plastids.x)*(1.-.73*min(1.,plastids.y));
      float mass=(1.-golden)*layer*(1.-clearing)*packing;
      tau+=mix(vec3(.27,.37,.60),vec3(.42,.315,1.01),photo)*mass;
      tau+=vec3(.40,.37,.28)*mass*smoothstep(.46,.92,plastids.x)*(.29+.74*fine);
      vec2 lit=(uv+life.x)*.85/pitch;
      float relief=noise2(lit+.27*materialLight)-noise2(lit-.27*materialLight);
      granularRelief=(1.-golden)*layer*(1.-clearing)*(.195*plastids.z+.30*relief+.13*(dust-.5));
    }
    if(golden>0.){
      // Project both faces of one folded, parietal ochre plastid through the cell.
      float u=.5-local.x/anatomy.x+.023*(slow-.5), v=side*p.y+.027*(fine-.5);
      vec2 cup=vec2((u-.47)/.475,v/.47+.11*sin(5.*u+3.*markings));
      float r2=dot(cup,cup), z=sqrt(max(0.,1.-r2)), tilt=.36+.36*markings;
      float opening=cup.y+.24-.12*sin(4.*u+2.*markings);
      float nearFace=smoothstep(-.13,.12,opening+tilt*z), farFace=smoothstep(-.18,.16,opening-tilt*z);
      float groove=u-(.39+.17*markings+.32*v+.036*sin(v*8.+markings));
      float cleft=exp(-groove*groove/.0015)*smoothstep(-.13,.17,v);
      float plate=(1.-smoothstep(.85,1.04,r2))*(.80*nearFace+.58*farFace)*(1.-(.20+.49*markings)*cleft);
      // One longitudinal fold shows a thin lit lip beside a denser overlap.
      float bend=v-(.062+.11*sin(4.5*u+.68*markings))+.021*(slow-.5);
      float fold=smoothstep(.08,.28,u)*(1.-smoothstep(.69,.91,u));
      float lip=exp(-bend*bend/.0019), ridge=exp(-(bend-.052)*(bend-.052)/.0027);
      plate*=1.+fold*(.47*ridge-.55*lip);
      float pocket=organ(vec2(u,v),vec2(.81,-.045),vec2(.081,.14));
      plate*=1.-.54*pocket;
      float mass=golden*layer*plate;
      tau+=vec3(.35,.58,1.35)*mass*(.53+.53*slow+.40*fine+.12*dust);
      granularRelief+=mass*(.052*(fine-.5)+.045*lip*fold);
    }
    vec2 spot=q-vec2(.828,.225*side);
    float stigma=organ(vec2(spot.x+.25*spot.y,spot.y),vec2(0.),vec2(.027,.071));
    tau+=vec3(.14,.74,.97)*mix(photo,.42,golden)*stigma*(.26+.65*markings)*smoothstep(.23,.70,fine);
    textureStrength=mix(.19,.075,golden);
  }else if(anatomy.w==CILIATE){
    float groove=(p.y-side*(.29-.73*(p.x-.17)))*anatomy.y;
    float oral=exp(-groove*groove*.52)*smoothstep(.08,.17,axial)*(1.-smoothstep(.39,.53,axial));
    float vacuoles=organ(p,vec2(.17,-side*.035),vec2(.060,.112)*vacuoleScale.x)+
      organ(p,vec2(.79,side*.055),vec2(.072,.122)*vacuoleScale.y);
    float nucleus=organ(q+vec2(0.,.053*sin(axial*12.)),vec2(.53,-side*.073),vec2(.166,.13));
    if(division>0.){
      float split=smoothstep(.08,.94,division);
      vec2 halfCell=vec2(fract(axial*2.),p.y*1.414);
      vec2 centre=vec2(.53,-side*.073);
      float copies=organ(halfCell+tissueWarp*vec2(.08,.14),centre,vec2(.166,.13));
      nucleus=mix(nucleus,copies,split);
      float chambers=organ(halfCell,vec2(.17,-side*.035),vec2(.060,.112)*vacuoleScale.x)+
        organ(halfCell,vec2(.79,side*.055),vec2(.072,.122)*vacuoleScale.y);
      vacuoles=mix(vacuoles,chambers,split);
    }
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
    // Resolved endoplasm streams into the arms, behind a narrow hyaline cap.
    float cap=(.018+.051*advancing)*.5*sqrt(anatomy.x*anatomy.y);
    float endoplasm=smoothstep(.03,max(.43,cap),-d);
    vec2 grit=m/particlePitch+.71*vec2(slow,grain);
    float front=noise2(grit+.31*materialLight), back=noise2(grit-.31*materialLight);
    float density=noise2(grit*.43+fine);
    float resolved=1.-smoothstep(.41,1.4,pixelWidth/particlePitch);
    float edge=max(.07,.38*pixelWidth/particlePitch);
    float face=1.-smoothstep(-edge,edge,inclusion);
    float lip=exp(-abs(inclusion)/edge)*(.35+.65*darkCore);
    vec3 larger=granularSection(m+12.3,.91+.017*anatomy.y,pixelWidth,materialLight);
    float pockets=smoothstep(.30,.72,.64*slow+.36*density);
    tau+=vec3(.10,.102,.088)*endoplasm*(.63+.74*density+.32*sediment);
    tau+=vec3(.27,.26,.24)*endoplasm*face*(.28+.86*darkCore)*(.35+.65*resolved);
    tau+=vec3(.14,.14,.12)*endoplasm*larger.x*pockets;
    granularRelief=endoplasm*(.18*(front-back)+.31*lip*facet+.054*(dust-.5))*(.33+.67*resolved);
    granularRelief+=endoplasm*.23*larger.z*pockets;
    float brightFace=max(0.,facet), brightFacet=max(0.,larger.z);
    granularRelief+=endoplasm*(.34*lip*brightFace*brightFace*(.40+.60*resolved)
      +.28*brightFacet*brightFacet*pockets);
    textureStrength=.14;
  }
  vec3 col=lamp*exp(-depth*tau);
  col+=lamp*granularRelief;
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
    // Individually advected inclusions make internal streams visible
    // independently of the membrane's changing outline.
    for(int i=0;i<${CYTOPLASM_GRAINS};i++){
      vec4 g=cytoplasm[i];
      float r=g.z;
      vec2 delta=local-g.xy;
      if(dot(delta,delta)>(r*1.25+aa)*(r*1.25+aa))continue;
      int kind=int(g.w);
      float tint=fract(g.w);
      vec2 q=delta/max(.06,r);
      q=vec2(q.x+.18*(tint-.5)*q.y,q.y*(.93+.18*tint));
      float distance=length(q), edge=clamp(.47*aa/max(.06,r),.055,1.);
      float insideGrain=1.-smoothstep(1.-edge,1.+edge,distance);
      float facet=dot(q,vec2(-.73,.68))/max(.01,distance);
      float rim=exp(-abs(distance-.97)/(.07+edge))*(.12*facet-.045);
      vec3 content=lamp;
      if(kind==${inclusionType.algae}){
        // The olive meal sits off-centre inside its clear food vacuole.
        vec2 seed=vec2(float(i)*7.2,life.x*.06);
        float speck=noise2(q*4.1+seed), small=noise2(q*8.3+seed);
        vec2 alga=q-vec2(.12*(tint-.5),.095);
        float core=1.-smoothstep(.72-edge,.87+edge,length(alga)+.22*(speck-.5));
        float loading=(.33+.93*speck+.65*smoothstep(.38,.71,small))*(.79+.40*tint);
        vec3 pigment=mix(vec3(.57,.52,2.15),vec3(.82,.58,2.64),tint);
        vec3 capsule=mix(col,lamp*(.97+.045*facet),.72);
        content=mix(capsule,lamp*exp(-pigment*loading),core);
      }else if(kind==${inclusionType.detritus}){
        content=lamp*exp(-vec3(.67,1.53,1.86)*(.72+.80*fine)*(.77+.23*(1.-distance)));
      }else if(kind==${inclusionType.nucleus}){
        float packing=noise2(q*6.2+life.x);
        float inner=exp(-3.2*dot(q-vec2(.19,-.14),q-vec2(.19,-.14)));
        content=lamp*(.82-.13*inner+.23*(packing-.5)+.048*facet);
      }else if(kind==${inclusionType.vacuole}){
        content=lamp*(.90+.065*dot(q,vec2(.61,-.53)));
      }else{
        content=lamp*(.89+.13*facet+.055*(fine-.5));
      }
      float underSkin=smoothstep(-.05,.44+aa,-d);
      col=mix(col,content,underSkin*insideGrain*(kind==${inclusionType.crystal}?.68:.96));
      col+=underSkin*lamp*rim;
    }
  }
  float meal=feedingSite.z*exp(-dot(local-feedingSite.xy,local-feedingSite.xy)/max(1.5,anatomy.y*.6));
  col=mix(col,lamp*vec3(.58,.43,.23),chamber*meal*(.39+.13*sin(life.z*4.)));
  col+=lamp*textureStrength*(.12*core*(1.-darkCore)+(grain-.51)*.19*chamber);
  col+=lamp*clamp(dot(slope,vec2(-1.7,1.04)),-.24,.24)*(anatomy.w==AMOEBA?.30:.75);
  float membraneContrast=anatomy.w==FLAGELLATE ? .52 : anatomy.w==AMOEBA ? .60+.33*max(0.,-oblique) : 1.;
  col*=1.-membraneContrast*shell*(.34-.14*oblique);
  float inner=(d+2.15*spread)/(spread+.18);
  float outer=(d-1.65*spread)/(spread+.12);
  float glint=exp(-.5*inner*inner)*(.09+.055*oblique)+exp(-.5*outer*outer)*(.07-.04*oblique);
  col+=lamp*(1.-col)*glint;
  if(anatomy.w==AMOEBA){
    float surface=exp(-abs(d+.29)/(.21+.41*aa));
    col+=lamp*.095*surface*max(0.,oblique)*(.39+.61*fine);
  }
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
    float defocus=1.-exp(-.054*filamentHeight*filamentHeight);
    float rim=lineCoverage(filamentAxis,1.05,filamentPixel+.50*defocus);
    float core=lineCoverage(filamentAxis,.45,filamentPixel+.50*defocus);
    vec3 thread=mix(vec3(1.)+vec3(.077,.018,-.015)*rim,vec3(.385,.370,.265),.72*core);
    thread=mix(vec3(1.),thread,.73-.53*defocus);
    transmission=mix(transmission,thread,filament);
    coverage=mix(coverage,1.,filament);
  }
  if(darkfield){
    // Interfaces and resolved internal structures redirect side light into
    // the objective. Clear cytoplasm stays transparent over other specimens.
    float micro=textureStrength*(.24*lenses+.12*core)+abs(granularRelief)*.80;
    float surfaceRim=shell*(.37+.33*abs(oblique))*(1.-.22*focus);
    float interiorLight=dot(transmission,vec3(.25,.59,.16));
    float reliefEdge=min(.68,length(vec2(dFdx(interiorLight),dFdy(interiorLight)))/max(.26,pixelWidth));
    float slopeLight=clamp(length(slope)*.85,0.,.27)*inside;
    float flank=exp(min(d,0.)/(.55+.075*anatomy.y))*inside*(.11+.10*oblique);
    float grainLight=chamber*smoothstep(.40,.76,grain)*(.055+.10*slow)*inside;
    vec3 scattered=scatteredMaterial(transmission,reliefEdge+micro);
    scattered+=vec3(.78,.84,.78)*(surfaceRim+flank+slopeLight+grainLight+.63*micro+.16*reliefEdge);
    if(anatomy.w==BEAR){
      float folds=pow(.5+.5*cos((axial-.045)*25.76+.44*p.y),12.);
      scattered+=vec3(.61,.65,.55)*folds*chamber*(.17+.20*smoothstep(.10,.37,abs(p.y)))*(.40+.60*grain);
    }
    if(filament>0.){
      float loss=1.-exp(-.054*filamentHeight*filamentHeight);
      float shaft=lineCoverage(filamentAxis,.52,filamentPixel+.50*loss);
      scattered=mix(scattered,vec3(.78,.83,.63)*shaft*(.79-.46*loss),filament);
    }
    pixel=scatteringExposure(scattered,coverage*visibility);
    return;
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
      'vacuoleScale',
      'division',
      'visibility',
      'markings',
      'golden',
      'darkfield',
    ])
      this.u[name] = gl.getUniformLocation(program, name)
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    const attr = gl.getAttribLocation(program, 'corner')
    gl.enableVertexAttribArray(attr)
    gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0)
    this.particles = new ParticleLayer(gl, buffer)
    this.volvox = new VolvoxLayer(gl, buffer)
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
  draw(pond, view, darkfield = false) {
    const gl = this.gl,
      u = this.u
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.blendFuncSeparate(darkfield ? gl.ONE : gl.SRC_ALPHA, darkfield ? gl.ONE_MINUS_SRC_COLOR : gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    this.particles.draw(pond, view, darkfield)
    if (pond.volvox?.length) this.volvox.draw(pond.volvox, pond, view, darkfield)
    gl.useProgram(this.program)
    gl.bindVertexArray(this.vao)
    gl.uniform2f(u.viewSize, view.width, view.height)
    gl.uniform1i(u.darkfield, darkfield)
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
          const from = filament ? a.z : b.parent / (SPINE - 1),
            to = filament ? b.z : i < SPINE ? i / (SPINE - 1) : from + 0.025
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
        gl.uniform1f(u.division, smoothFraction(c.splitIn / divisionTime))
        if (c.plan.slipper) gl.uniform2f(u.vacuoleScale, vacuoleRadius(c, 0), vacuoleRadius(c, 1))
        if (c.plan.flag) gl.uniform1f(u.golden, c.plan.golden)
        if (c.membrane) {
          for (let i = 0; i < c.membrane.grains.length; i++) {
            const g = c.membrane.grains[i],
              k = i * 4
            this.grains[k] = g.x
            this.grains[k + 1] = g.y
            this.grains[k + 2] = g.radius
            this.grains[k + 3] = g.kind + 0.03 + (0.94 * (g.tint + 1)) / 2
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
