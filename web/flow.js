import { acid, acidCamera } from './acid.js'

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
