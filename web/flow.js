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
}
export const flowNames = Object.keys(scores)

const camera = {
  'Signal weave': `
    float body=texture2D(img,uv).r;
    float y=uv.y*45.+body*(2.2+low*3.)+.12*sin(9.*p.x-t*3.);
    float light=beam((y-mod(t*3.8197186,60.)+6.)*.66);
    float line=beam((fract(y)-.5)*8.);
    vec3 tint=mix(vec3(.07,.32,.52),vec3(.18,1.,.8),body);
    return tint*(line*(.66+hit+body*.55)+.08)+vec3(.7,.92,1.)*light*(line+air*.23); `,
  'Phase echo': `
    float shift=(.012+.055*low+.02*hit)*(1.+.2*sin(14.*uv.y-t*4.));
    vec3 layers=vec3(texture2D(img,uv+vec2(shift,0.)).b,texture2D(img,uv).r,
      texture2D(img,uv-vec2(shift,0.)).g);
    vec3 color=vec3(1.,.06,.18)*layers.r+vec3(.23,1.,.73)*layers.g+vec3(.02,.32,1.)*layers.b;
    float bar=abs(p.y)-.89+.06*low*cos(28.*uv.x-t*5.);
    float rail=step(.0,bar)*step(abs(p.y),.95)*step(fract(80.*uv.x),.23);
    return color*(.76+.24*smoothstep(.18,.32+air*.25,fract(45.*uv.y)))+rail*vec3(.74,1.,.91); `,
}

export function flowKey(b, p) {
  if (flowNames.includes(b.source)) return b.source
  const mode = b.cameraMode || p.interaction?.mode
  if (b.source === 'Interactive' && Object.hasOwn(camera, mode)) return mode
}

export function flowShader(name) {
  return `
    uniform vec4 score;
    float beam(float x) { return 1./(1.+x*x); }
    vec3 flow(vec2 uv) {
      float t=score.x, low=score.y, hit=score.z, air=score.w;
      vec2 p=(uv-.5)*vec2(3.55556,2.);
      ${scores[name] || camera[name]}
    }`
}

// Track the local bass floor separately from the fast kick envelope.
// Sustained pressure widens shapes while changes above it articulate beats.
export function flowAudio() {
  let last, floor = 0, low = 0, hit = 0, air = 0
  return (time, clock, level) => {
    const b = clock.bands || {}
    const input = Math.max(b.sub || 0, b.bass || 0, level || 0)
    const dt = time - last
    if (!(dt >= 0 && dt < 600)) {
      floor = low = input
      hit = air = 0
    }
    const ms = dt >= 0 && dt < 600 ? dt : 33
    last = time
    floor += (input - floor) * (1 - Math.exp(-ms / 1700))
    low += (input - low) * (1 - Math.exp(-ms / (input > low ? 48 : 210)))
    air += (Math.max(b.hat || 0, b.high || 0) - air) * (1 - Math.exp(-ms / 90))
    hit = Math.min(1, Math.max(hit * Math.exp(-ms / 145), (b.kick || 0)*2, (input-floor)*3))
    return [low, hit, air]
  }
}

export function flowScore(t, audio) {
  return [t % (20*Math.PI), ...audio]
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
    const alpha = 1 - Math.exp(-(dt || 40) / 53)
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
