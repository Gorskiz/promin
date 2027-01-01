import { acid, acidCamera } from './acid.js'
import { prismName } from './prism.js'
import { chromaName } from './chroma.js'

// Each piece is a single pass on the projection mesh. Time wraps at ten
// revolutions, so fractional rates in tenths stay continuous at midnight.
const scores = {
  'Tidal silk': `
    float x=p.x;
    float y=p.y+.35*sin(x*2.4+t)*cos(x-.6*t)+.14*cos(4.*x-t);
    float fold=sin(x*2.-t*.7+y*3.);
    float u=y*(2.2-.6*low)+.42*fold;
    float v=u+.42*sin(u*2.6+x*2.+t*.5);
    float d=abs(v);
    float silk=exp(-d*2.3)*(.42+.35*cos(v*9.+fold*3.));
    float filament=pow(.5+.5*cos(78.*v),8.)*(.16+.25*air);
    vec3 dye=mix(vec3(.24,.035,1.),vec3(.015,1.,.83),.5+.5*sin(3.*v+x+t*.4));
    return dye*(silk+exp(-d*1.8)*(filament+.32+hit))+
      vec3(.67,.92,1.)*beam(d*15.); `,
  'Mercury pool': `
    vec2 q=p;
    q+=.39*sin(q.yx*2.5+vec2(t,-t*.7));
    q+=.19*cos(q.yx*4.+vec2(-t*.8,t*.5)+low);
    float h=sin(3.*q.x+t*.3)+cos(3.5*q.y-.4*t)+.4*sin(5.*(q.x+q.y)+t);
    float n=h*(2.+.42*low)+hit*.45;
    float rim=beam(9.*sin(n));
    float chrome=pow(.5+.5*cos(n-.56),7.);
    vec3 ink=mix(vec3(.12,.06,.34),vec3(.38,.75,.95),.5+.5*sin(h+q.x+t*.3));
    return ink*chrome+rim*vec3(1.,.92,.73)+vec3(.85,.33,.09)*beam(15.*sin(n+.28+air*.24)); `,
  'Iris drive': `
    float r=length(p);
    float a=atan(p.y,p.x+.0001);
    float z=log(.07+r)-low*.26;
    float blade=7.*a+6.*z-t*1.4+1.9*sin(z*3.+t);
    float f=.5+.5*cos(blade);
    float ring=17.*z-t*3.+f*2.;
    vec3 plum=mix(vec3(.25,.025,1.),vec3(1.,.045,.39),.5+.5*sin(3.*a+t+ring*.2));
    return smoothstep(.08,.35,r)*(plum*(.7*f*f+.32*beam(3.*sin(ring)))+
      vec3(1.,.55,.35)*pow(f,24.)*(.5+hit+air*.4)); `,
  'Laser vellum': `
    float u=p.x+.28*sin(2.*p.y+t*.6);
    float v=p.y+.18*sin(3.*u-t*.8);
    float wave=sin(2.7*u+t)+.46*cos(3.*u-t);
    float s=.11+.75*low;
    float y=v+.35*wave;
    float fan=y/(.34+s*(.52+.5*cos(3.*u-t)));
    float lines=beam(4.*sin(33.*fan))*(1.-smoothstep(.6,1.,abs(fan)));
    float lead=beam(28.*(fan-.5*sin(3.*u+t)));
    return vec3(.48,1.,.035)*(lines*(.5+hit)+beam(5.*y)*.18)+vec3(.8,1.,.7)*lead*(1.+air); `,
  'Redshift': `
    vec2 q=p+.24*vec2(sin(t*.7+p.y*1.3),cos(t*.9+p.x*1.3));
    q=abs(q);
    float r=pow(dot(q*q,q*q)+.0001,.25);
    float z=1./(.1+r);
    float a=atan(q.y,q.x+.001);
    float w=z*5.+t*2.4-low*1.1+.5*cos(6.*a+t);
    float lane=beam(6.*sin(12.*a));
    float ring=beam(8.*sin(w));
    float fog=smoothstep(.13,.6,r);
    return fog*(vec3(1.,.035,.006)*(ring*1.6+lane*(.22+low)+.21*beam(2.*sin(w)))+
      vec3(1.,.64,.42)*ring*(hit+lane+air*.25)); `,
  'After tide': `
    vec2 q=p+.25*vec2(sin(.7*t),cos(t));
    float a=atan(q.y,q.x+.0001);
    float r=length(q);
    float d=r-.72-.13*low-.1*cos(4.*a+t)-.16*sin(3.*a-t*.6);
    float lace=d+.16*sin(6.*a+3.*d+t)+.075*cos(9.*a-2.*t+7.*d);
    float wire=beam(3.8*sin(60.*lace));
    vec3 silver=mix(vec3(.32,.43,.62),vec3(1.,.96,.88),.5+.5*cos(a+t*.4));
    return smoothstep(.15,.42,r)*silver*(wire*(.88+air)+.19+hit*.5)*exp(-4.*abs(lace))
      +vec3(1.,.24,.035)*beam(65.*d); `,
  ...acid,
  'Crystal orbit': `
    return kaleidoscope((uv-.5)*framing.xy,low,hit,air); `,
  [prismName]: 'return texture2D(img,vec2(uv.x,1.-uv.y)).rgb;',
  [chromaName]: 'return texture2D(img,vec2(uv.x,1.-uv.y)).rgb;',
}
export const flowNames = Object.keys(scores)

const camera = {
  ...acidCamera,
  'Aqua prism': `
    float surf=.06*sin(7.*p.x+t*2.)+.04*cos(11.*p.y-t);
    vec2 bend=vec2(surf*(.2+low),0.);
    vec3 body=bodyAt(uv+bend).rgb;
    float pool=sin(9.*p.y+surf*26.+t+body.r*3.);
    vec3 caustic=vec3(.2,.92,1.)*beam(5.*pool);
    return vec3(.02,.13,.37)+caustic*(.38+.62*hit)+vec3(.12,.83,.62)*body.r+
      vec3(.41,.24,.93)*abs(body.g-body.r)*(.67+air); `,
  'Velvet eclipse': `
    vec3 body=bodyAt(uv).rgb;
    float d=length(p)-.6-.14*low-.12*hit-.047*sin(6.*p.x+t);
    float aura=beam(5.*d)+.52*beam(28.*d);
    vec3 sunset=mix(vec3(.31,.05,.57),vec3(1.,.37,.1),smoothstep(-.9,.8,p.y));
    vec3 sky=sunset*(.24+aura+(.4+.42*hit)*step(d,0.));
    return mix(sky,vec3(.06,.01,.14),body.r)+vec3(.99,.54,.27)*abs(body.g-body.r)*(.68+air); `,
  'Acid stencil': `
    float body=bodyAt(uv).r;
    vec2 cell=fract(uv*framing.xy*22.5)-.5;
    float ink=1.-smoothstep(.29,.46,length(cell)+.12-.23*hit);
    float sweep=.5+.5*sin(7.*p.x+5.*p.y-t*4.+sin(7.*p.y+t)*low);
    vec3 acid=mix(vec3(.15,1.,.38),vec3(.95,1.,.02),sweep);
    return acid*(ink*(.14+.43*sweep+body*.6)+body*(.46+.34*air)); `,
  'Chrome ghost': `
    vec3 body=bodyAt(uv).rgb;
    float y=5.*p.y+2.*sin(p.x*3.+t)+low*cos(6.*p.x-t*2.)+body.r*3.;
    float strip=beam(5.*sin(y));
    vec3 foil=mix(vec3(.03,.04,.19),vec3(.72,.88,1.),.5+.5*cos(y));
    return (foil+strip*(.8+air))*(.24+body.r*.72+.35*hit)+vec3(.66,.05,.85)*body.b; `,
  'Dream relay': `
    float shift=.08+.07*low+.06*hit;
    vec3 ghost=vec3(bodyAt(uv+vec2(shift,0.)).b,bodyAt(uv).r,
      bodyAt(uv-vec2(shift,0.)).g);
    float gate=length(vec2(p.x,min(0.,p.y+.19)));
    float arch=beam(5.*sin(8.*gate-t*2.+low));
    vec3 blush=mix(vec3(.15,.04,.44),vec3(.97,.48,.59),.5+.5*p.y);
    return blush*(.32+arch*(.46+.51*hit))+vec3(.89,.42,.17)*ghost.r+
      vec3(.21,.84,1.)*ghost.b+vec3(.84,.75,.93)*ghost.g*(.74+.31*air); `,
  'Signal weave': `
    float body=bodyAt(uv).r;
    float y=uv.y*45.+body*(2.2+low*3.)+.12*sin(9.*p.x-t*3.);
    float light=beam((y-mod(t*3.8197186,60.)+6.)*.66);
    float line=beam((fract(y)-.5)*8.);
    vec3 tint=mix(vec3(.07,.32,.52),vec3(.18,1.,.8),body);
    return tint*(line*(.66+hit+body*.55)+.08)+vec3(.7,.92,1.)*light*(line+air*.23); `,
  'Phase echo': `
    float shift=(.012+.055*low+.02*hit)*(1.+.2*sin(14.*uv.y-t*4.));
    vec3 layers=vec3(bodyAt(uv+vec2(shift,0.)).b,bodyAt(uv).r,
      bodyAt(uv-vec2(shift,0.)).g);
    vec3 color=vec3(1.,.06,.18)*layers.r+vec3(.23,1.,.73)*layers.g+vec3(.02,.32,1.)*layers.b;
    float bar=abs(p.y)-.89+.06*low*cos(28.*uv.x-t*5.);
    float rail=step(.0,bar)*step(abs(p.y),.95)*step(fract(80.*uv.x),.23);
    return color*(.76+.24*smoothstep(.18,.32+air*.25,fract(45.*uv.y)))+rail*vec3(.74,1.,.91); `,
}

export const liveFlowNames = Object.keys(camera)
export function flowKey(b, p) {
  if (flowNames.includes(b.source)) return b.source
  const mode = b.cameraMode || p.interaction?.mode
  if (b.source === 'Interactive' && Object.hasOwn(camera, mode)) return mode
}

// Opposite face pairs [normal, distance] in a unit sphere. Reuse the same
// four ray intervals for every cut, including the long double-ended shard.
const cuts = [
  [[1,0,0,.575],[0,1,0,.575],[0,0,1,.575]],
  [[1,1,1,1],[1,-1,1,1],[-1,1,1,1],[-1,-1,1,1]],
  [[1,0,0,.72],[.5,.866,0,.72],[-.5,.866,0,.72],[0,0,1,.49]],
  [[1,2,2,1],[1,-2,2,1],[-1,2,2,1],[-1,-2,2,1]],
]
export function crystalFrame(gl, location, seconds) {
  const { sin, cos, PI } = Math
  const data = new Float32Array(52)
  const turn = seconds*.19 + .55*sin(seconds*.37)
  data.set([cos(turn),sin(turn),sin(.43*seconds),cos(.263*seconds)])
  data.set([.5+.5*sin(.337*seconds), .64+.015*sin(.78*seconds),
    (seconds*.071)%1, (seconds*.139)%1],4)
  function solid(offset, age, angle) {
    // Swap topology only while the solid is fully dissolved.
    const normals = cuts[Math.floor(age)%cuts.length]
    const life = sin(PI*(age%1))
    const size = Math.min(1,life*2.9)
    const a = sin(angle), b = cos(angle), c = sin(.71*angle), d = cos(.71*angle)
    for (let i=0;i<normals.length;i++) {
      const [x,y,z,distance] = normals[i]
      const u = x*b-z*a, v = x*a+z*b
      const ny = y*d-v*c, nz = y*c+v*d
      const inv = (nz < 0 ? -1 : 1)/Math.max(.003,Math.abs(nz))
      data[offset+i] = -u*inv
      data[offset+4+i] = -ny*inv
      data[offset+8+i] = Math.abs(inv)*distance*size
      data[offset+12+i] = (nz-.42*u-.63*ny)*Math.sign(inv)/Math.hypot(x,y,z)
    }
    if (normals.length === 3) data[offset+11] = 512
    return size
  }
  // Offset the cuts and their dissolves so the two rings never match or
  // disappear together. The stars change point count between dissolves.
  const age = seconds/4.7+.42+.13*sin(seconds*.31)
  data[40] = solid(8, age, seconds*.74+.8)
  data[41] = solid(24, age+1.5, -seconds*.96+2.3)
  data[42] = sin(.177*seconds)
  data[43] = cos(.581*seconds)
  const cycle = age+.25
  const points = [5,8,4,6,7][Math.floor(cycle)%5]
  const half = PI/points
  const roll = seconds*1.13+.57*sin(seconds*.83)
  data.set([cos(roll),sin(roll),1.055+.036*sin(.93*seconds),Math.min(1,3*sin(PI*(cycle%1)))],44)
  data.set([half,(2.3-cos(half))/sin(half),.72+.27*cos(seconds*1.4),points],48)
  gl.uniform4fv(location,data)
  return data
}

const crystalShader = `
  uniform vec4 framing;
  vec2 foldCrystal(vec2 p,vec2 spin) {
    vec2 q=abs(mat2(spin.x,spin.y,-spin.y,spin.x)*p);
    q=vec2(max(q.x,q.y),min(q.x,q.y));
    vec2 mirror=vec2(-.382683,.92388);
    return q-2.*max(0.,dot(q,mirror))*mirror;
  }
  #ifdef CRYSTAL_TILE
  uniform vec4 crystalMap;
  uniform vec4 crystalSpin;
  vec3 kaleidoscope(vec2 p,float low,float hit,float air) {
    vec2 texel=dot(p,p)<.1936 ? p*crystalMap.z+crystalMap.w :
      foldCrystal(p,crystalSpin.xy)*crystalMap.z+crystalSpin.zw;
    return texture2D(img,texel*crystalMap.xy).rgb;
  }
  #else
  uniform vec4 orbit[13];
  vec3 jewel(float h) {
    vec3 v=abs(fract(h+vec3(0.,.66667,.33333))*6.-3.);
    vec3 c=clamp(v-1.,0.,1.);
    return c*c*(3.-2.*c)+vec3(.014,.008,.038);
  }
  vec3 kaleidoscope(vec2 p,float low,float hit,float air) {
    vec4 spin=orbit[0], phase=orbit[1], life=orbit[10];
    float r=length(p);
    // Eight rotating mirrors, each split down the middle. The folds stay
    // continuous as the glass ripples through a reflection boundary.
    vec2 q=foldCrystal(p,spin.xy);
    float depth=1./(.38+r);
    float sweep=sin(6.283185*phase.w+depth*5.+q.y*6.);
    vec2 uv=q*vec2(1.,2.4);
    uv+=.105*sin(uv.yx*vec2(5.,7.)+vec2(4.*spin.z,3.*spin.w)+sweep);
    vec2 cell=abs(fract(uv*(2.4+.7*life.z)+vec2(phase.w,phase.z))-.5);
    float facet=max(cell.x,cell.y)+.37*min(cell.x,cell.y);
    float f=facet*8.+depth*(5.+low)+sweep+1.4*life.w-.48*hit;
    float band=sin(f);
    float filament=beam(9.*band);
    float seam=beam(48.*(facet-.41-.045*spin.w));
    float dye=phase.z+.14*f+.26*q.y+.15*spin.z;
    vec3 glass=jewel(dye)*(.055+.36*band*band+filament*(.76+.25*hit));
    glass+=jewel(phase.w-.22*f)*seam*(.48+.6*air);
    glass+=jewel(dye+.42)*beam(14.*sin(19.*r+3.*sweep+q.y*14.))*.46;
    // A star in the middle of each mirror wedge. Fold onto a single
    // triangular facet, from the raised hub to a tip and its adjacent notch.
    if(r>.85) {
      vec4 star=orbit[11], cut=orbit[12];
      vec2 v=q-star.z*vec2(.980785,.19509);
      float radius=.16*star.w*(1.+.14*hit+.04*low);
      if(dot(v,v)>=radius*radius || radius<.001) return glass;
      v=mat2(star.x,star.y,-star.y,star.x)*v/radius;
      v.y/=cut.z;
      float a=atan(v.y,v.x+.00001);
      float sector=floor((a+cut.x)/(2.*cut.x));
      float angle=a-sector*2.*cut.x;
      vec2 facetUV=length(v)*vec2(cos(angle),abs(sin(angle)));
      float h=1.-facetUV.x-cut.y*facetUV.y;
      if(h<0.) return glass;
      float side=sign(angle);
      float light=cos((sector+.22*side)*6.283185/cut.w+spin.z*3.);
      vec3 starColor=jewel(phase.w+.19*light+.12*side+.15*h);
      starColor*=.54+.28*light+.46*h+.32*hit;
      starColor+=vec3(.78,.94,1.)*(beam(14.*h)+beam(56.*facetUV.y))*(.7+.3*air);
      return mix(glass,starColor,smoothstep(0.,.04,h));
    }
    // Intersect an orthographic ray with the central gem or its satellites.
    bool core=r<.44;
    vec2 point=core ? p/.36 : (q-vec2(phase.y,0.))/.16;
    point*=1.-.09*hit-.055*low;
    if(dot(point,point)>1.22) return glass;
    vec4 mid=point.x*(core?orbit[2]:orbit[6])+point.y*(core?orbit[3]:orbit[7]);
    vec4 extent=core?orbit[4]:orbit[8];
    vec4 front=mid+extent, back=mid-extent;
    float z=min(min(front.x,front.y),min(front.z,front.w));
    float farZ=max(max(back.x,back.y),max(back.z,back.w));
    float thickness=z-farZ;
    float size=core?life.x:life.y;
    float fade=smoothstep(.035,.55,size);
    vec3 glint=jewel(phase.z+.38+point.y*.16);
    glass+=glint*fade*beam(10.*thickness)*(.7+hit*.45);
    if(thickness<=0.) return glass;
    vec4 face=step(front,vec4(z));
    float light=dot(face,core?orbit[5]:orbit[9]);
    vec4 others=front+face*4.;
    float edge=min(min(others.x,others.y),min(others.z,others.w))-z;
    float shine=beam(8.*(z+.26*point.x-.51-.32*spin.z));
    float tint=phase.z+.38*light+.16*z+.09*point.x+(core?0.:.43);
    vec3 gem=jewel(tint)*(.26+.39*light+.28*z+.15*hit);
    gem+=jewel(tint+.24)*(.09+shine*.49)+glass*.14;
    gem+=vec3(.65,.86,1.)*(beam(39.*edge)+beam(29.*thickness))*(.53+.32*air+.18*hit);
    return mix(glass,gem,fade*smoothstep(.0,.026,thickness));
  }
  #endif
`

// A full-resolution central square and one 22.5 degree sector, with two
// texels of padding for bilinear filtering at each mirror boundary.
export function crystalAtlas(gl, program, texture) {
  const pg=program(gl, `
    attribute vec2 pos;
    void main(){ gl_Position=vec4(pos,0.,1.); }`, `
    precision mediump float;
    uniform vec4 origin;
    uniform vec3 bands;
    float beam(float x){return 1./(1.+x*x);}
    ${crystalShader}
    void main(){
      vec2 p=(gl_FragCoord.xy-origin.xy)*origin.z;
      vec2 spin=orbit[0].xy;
      if(origin.w>0.) p=mat2(spin.x,-spin.y,spin.y,spin.x)*p;
      gl_FragColor=vec4(kaleidoscope(p,bands.x,bands.y,bands.z),1.);
    }`, ['pos'])
  const origin=gl.getUniformLocation(pg,'origin')
  const bands=gl.getUniformLocation(pg,'bands')
  const orbit=gl.getUniformLocation(pg,'orbit[0]')
  const fb=gl.createFramebuffer(), tex=texture(), triangle=gl.createBuffer()
  let width, height
  return (t, audio, w, h) => {
    const scale=Math.min(w,h)/2, radius=Math.hypot(w,h)/2
    const center=Math.ceil(.44*scale)+2, side=2*center
    const left=Math.floor(.40*scale)-2
    const wedge=Math.ceil(radius*.383)+4
    const tw=side+Math.ceil(radius)-left+2, th=Math.max(side,wedge)
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
    gl.bindTexture(gl.TEXTURE_2D,tex)
    gl.bindBuffer(gl.ARRAY_BUFFER,triangle)
    if (width!==tw || height!==th) {
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,tw,th,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0)
      // Clip the empty space above the diagonal edge of the wedge.
      const top=x=>2*(x*.414214+5)/wedge-1
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([
        -1,-1, 3,-1, -1,3,
        -1,-1, 1,-1, -1,top(left), 1,top(left+tw-side),
      ]),gl.STATIC_DRAW)
      width=tw
      height=th
    }
    gl.useProgram(pg)
    gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0)
    const data=crystalFrame(gl,orbit,t)
    gl.uniform3fv(bands,audio)
    gl.viewport(0,0,side,side)
    gl.uniform4f(origin,center,center,1/scale,0)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.viewport(side,0,tw-side,wedge)
    gl.uniform4f(origin,side-left,2,1/scale,1)
    gl.drawArrays(gl.TRIANGLE_STRIP,3,4)
    return {tex, map:[1/tw,1/th,scale,center],spin:[data[0],data[1],side-left,2]}
  }
}

export function flowShader(name) {
  const live = Object.hasOwn(camera, name)
  return `
    uniform vec4 score;
    #ifdef GRID_TABLE
    uniform vec2 drift;
    #endif
    #ifdef FOLDED_ANGLE
    uniform vec3 spin;
    #endif
    ${live ? `
    uniform vec4 framing;
    vec4 bodyAt(vec2 point) {
      vec2 pos=(point-.5)*framing.zw;
      vec4 mask=texture2D(img,pos+.5);
      return mask*(1.-step(.501,max(abs(pos.x),abs(pos.y))));
    }` : ''}
    float beam(float x) { return 1./(1.+x*x); }
    ${name === 'Crystal orbit' ? crystalShader : ''}
    vec3 flow(vec2 uv) {
      float t=score.x, low=score.y, hit=score.z, air=score.w;
      vec2 p=(uv-.5)*${live ? 'framing.xy' : 'vec2(3.55556,2.)'};
      p*=1.-.14*hit;
      ${scores[name] || camera[name]}
    }`
}

// Track the local bass floor separately from the fast kick envelope.
// Sustained pressure widens shapes while changes above it articulate beats.
export function flowAudio() {
  let last, lastBeat, floor = 0, kickFloor = 0, low = 0, hit = 0, air = 0
  return (time, clock, level) => {
    const b = clock.bands || {}
    const input = Math.max(b.sub || 0, b.bass || 0, level || 0)
    const kick = b.kick || 0
    const dt = time - last
    if (!(dt >= 0 && dt < 600)) {
      floor = low = input
      kickFloor = 0
      hit = air = 0
    }
    const ms = dt >= 0 && dt < 600 ? dt : 33
    last = time
    floor += (input - floor) * (1 - Math.exp(-ms / 1700))
    low += (input - low) * (1 - Math.exp(-ms / (input > low ? 30 : 135)))
    const treble = Math.max(b.hat || 0, b.high || 0)
    air += (treble - air) * (1 - Math.exp(-ms / (treble > air ? 9 : 52)))
    // In a loud room the kick detector rarely reaches zero. Respond to
    // excursions above its own floor, then recover before the next kick.
    hit = Math.min(1, Math.max(hit * Math.exp(-ms / 68), (kick-kickFloor)*4.8,
      (input-floor)*3, .7*(b.snare || 0), b.drop || 0))
    kickFloor += (kick - kickFloor) * (1 - Math.exp(-ms / 620))
    // Leave room for a fresh onset even when the analyzer's kick envelope
    // is still high from the last beat. At 200 BPM the gap is only 300 ms.
    const age = time - clock.beatAt
    // A beat may land between display frames. Give its first visible frame
    // full strength, then follow the microphone timestamp on the release.
    const fresh = clock.beatAt && age >= 0 && age < 100 && clock.beatAt !== lastBeat
    if (fresh) lastBeat = clock.beatAt
    const accent = fresh ? 1 : clock.beatAt && age >= 0 && age < 600
      ? Math.max(.5*hit, Math.exp(-age / 72))
      : hit
    return [low, accent, air]
  }
}

export function flowScore(t, audio, name) {
  if (Object.hasOwn(acid, name) || Object.hasOwn(acidCamera, name))
    return [(t % 8) * Math.PI / 4, ...audio]
  return [t % (20*Math.PI), ...audio]
}

// Each grid line depends only on depth or lane. Sample both functions at
// texel centers once for the whole wall, leaving the geometry at full size.
export function gridTable(gl, texture) {
  const width = 2048, row = new Uint8Array(width*4)
  for (let i=0; i<width; i++) {
    const u = (i+.5)/width
    const fade = Math.max(0,Math.min(1,(1/(6*u)-.26)/.37))
    row[4*i+2] = Math.round(255*fade*fade*(3-2*fade))
    row[4*i+3] = Math.round(255/(1+25*Math.sin(u*21.99)**2))
  }
  return (uniform, [t,low,hit]) => {
    gl.uniform2f(uniform,.28*Math.sin(t),.14*Math.cos(2*t))
    for (let i=0; i<width; i++) {
      const z = (i+.5)*6/width
      row[4*i] = Math.round(255/(1+36*Math.sin(z*(5+low)+4*t+.6*hit)**2))
      row[4*i+1] = Math.round(255*(.48+.34*Math.cos(2*t+z)))
    }
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,1,0,gl.RGBA,gl.UNSIGNED_BYTE,row)
  }
}

// One tiny RGB texture carries the current silhouette and two time delays.
// Ease the masks between camera samples, especially during long exposures.
export function silhouettes(gl, texture) {
  const pixels = new Uint8Array(80*45*4)
  let last, history = []
  return (time, data) => {
    gl.bindTexture(gl.TEXTURE_2D, texture)
    if (last === time) return
    const dt = time - last
    last = time
    if (!(dt >= 0 && dt < 600) || data?.length !== 458 || data[0] !== 1) {
      history = []
      pixels.fill(0)
    }
    if (data?.length === 458 && data[0] === 1 && history[0]?.data[1] !== data[1]) {
      history.unshift({time, data})
      history.length = Math.min(history.length, 32)
    }
    const alpha = dt > 0 && dt < 600 ? 1 - Math.exp(-dt / 53) : 1
    for (const [channel, delay] of [0,155,360].entries()) {
      const f = history.find(x => time - x.time >= delay) || history.at(-1)
      const mask = f && time - f.time < 600 ? f.data : null
      for (let i = 0; i < 3600; i++) {
        const target = mask && (mask[8+(i>>3)] >> (2*(i%8)) & 1) ? 255 : 0
        const j = 4*i+channel
        pixels[j] = Math.round(pixels[j]+(target-pixels[j])*alpha)
      }
    }
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,80,45,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
  }
}
