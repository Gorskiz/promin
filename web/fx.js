// Each pass is compiled on first use. Keep unrelated shader instructions out of
// the receiver's mapping program and avoid allocating any targets in bypass.
const shaders = {
  'RGB split': `
    vec2 d=vec2(.038*a,0.);
    rgb=vec3(src(v-d).r,c.g,src(v+d).b);`,
  'Chromatic aberration': `
    vec2 d=q*dot(q,q)*.42*a;
    rgb=vec3(src(v+d).r,c.g,src(v-d).b);`,
  Kaleidoscope: `
    rgb=mix(c.rgb,src(fold(q,t*.13)).rgb,a);`,
  Feedback: `
    vec2 uv=.5+rot(.022)*q*.964;
    rgb=max(c.rgb,prev(uv)*(.52+.46*a)*a);`,
  Displacement: `
    rgb=src(v+a*flow(v,t)).rgb;`,
  'Pixel sorting': `
    // Eight-pixel sorting network, one texture read per element.
    float x=floor(gl_FragCoord.x);
    float slot=mod(x,8.);
    vec2 start=v-vec2(slot*pixel.x,0.);
    vec3 run[8];
    for(int i=0;i<8;i++) run[i]=src(start+vec2(float(i)*pixel.x,0.)).rgb;
    order(run[0],run[2]); order(run[1],run[3]); order(run[4],run[6]); order(run[5],run[7]);
    order(run[0],run[4]); order(run[1],run[5]); order(run[2],run[6]); order(run[3],run[7]);
    order(run[0],run[1]); order(run[2],run[3]); order(run[4],run[5]); order(run[6],run[7]);
    order(run[2],run[4]); order(run[3],run[5]);
    order(run[1],run[4]); order(run[3],run[6]);
    order(run[1],run[2]); order(run[3],run[4]); order(run[5],run[6]);
    for(int i=0;i<8;i++) if(slot==float(i)) rgb=mix(c.rgb,run[i],a);`,
  Bloom: `
    vec3 light=vec3(0.);
    for(int i=0;i<12;i++){
      float k=float(i);
      vec2 dir=vec2(cos(k*2.4),sin(k*2.4));
      light+=max(src(v+dir*pixel*(2.+k*1.3)).rgb-.35,vec3(0.));
    }
    rgb=c.rgb+light*(a*.19);`,
  Datamosh: `
    vec2 cell=floor(v*vec2(32.,18.));
    float n=noise(cell+floor(t*7.));
    vec2 d=vec2(n-.42,noise(cell)-.5)*.12;
    rgb=mix(c.rgb,prev(v+d),a*smoothstep(.22,.55,n));`,
  Mirror: `
    rgb=mix(c.rgb,src(vec2(.5-abs(q.x),v.y)).rgb,a);`,
  'Fractal recursion': `
    vec2 p=q;
    for(int i=0;i<5;i++){
      p=rot(.34)*p*1.8;
      if(max(abs(p.x),abs(p.y))<.5) rgb=mix(rgb,src(p+.5).rgb,a);
    }`,
  'Motion echo': `
    rgb=mix(c.rgb,(prev(v-vec2(.033,0.))+prev(v-vec2(.065,0.)))*.5,a*.78);`,
  Halftone: `
    vec2 cell=gl_FragCoord.xy/8.;
    vec3 ink=src((floor(cell)+.5)*8.*pixel).rgb;
    float r=.53*sqrt(luma(ink));
    float d=length(fract(cell)-.5);
    rgb=mix(c.rgb,ink*(1.-smoothstep(r-.05,r+.05,d))*1.6,a);`,
  Dither: `
    float threshold=fract(dot(floor(gl_FragCoord.xy),vec2(.5,.75)));
    rgb=mix(c.rgb,floor(c.rgb*4.+threshold)/4.,a);`,
  VHS: `
    float jitter=noise(vec2(floor(v.y*98.),floor(t*19.)))-.5;
    vec2 uv=v+vec2(jitter*.018+.035*exp(-abs(v.y-fract(t*.26))*85.),0.);
    vec3 tape=vec3(src(uv+vec2(.004,0.)).r,src(uv).gb);
    tape*=.88+.12*sin(gl_FragCoord.y*3.14);
    rgb=mix(c.rgb,tape+.11*(noise(floor(gl_FragCoord.xy)+floor(t*24.))-.5),a);`,
  Trails: `
    rgb=max(c.rgb,prev(v)*(.45+.53*a)*a);`,
  'Color replacement': `
    float match=1.-smoothstep(.03,tolerance+.04,distance(c.rgb,keyColor));
    rgb=mix(c.rgb,newColor,match*a);`,
}

export const effectNames = Object.keys(shaders)
const temporal = new Set(['Feedback', 'Datamosh', 'Motion echo', 'Trails'])
const transitions = {
  crossfade: '',
  liquid: `
    vec2 d=flow(v,a*4.)*bell;
    left=src(v+d);
    right=texture2D(aux,v-d);
    f=clamp(a+d.y*3.,0.,1.);`,
  particle: `
    vec2 cell=floor(v*vec2(96.,54.));
    float seed=noise(cell);
    vec2 delta=vec2(seed-.5,noise(cell.yx+9.)-.5)*bell*.24;
    left=src(v+delta);
    right=texture2D(aux,v-delta);
    f=smoothstep(seed*.76,seed*.76+.24,a);`,
  tunnel: `
    float d=length(q*vec2(1.6,1.));
    vec2 p=rot(bell*(1.-d))*q;
    left=src(.5+p*(1.-.81*a));
    right=texture2D(aux,.5+p*(2.-a));
    f=1.-smoothstep(a*1.24-.26,a*1.24,d);`,
  kaleidoscope: `
    vec2 p=mix(v,fold(q,a*1.57),bell);
    left=src(p);
    right=texture2D(aux,p);`,
  zoom: `
    left=src(.5+q*exp2(-3.*a));
    right=texture2D(aux,.5+q*exp2(3.*(1.-a)));
    f=smoothstep(.18,.82,a);`,
}

const clamp = x => Math.min(1, Math.max(0, Number(x) || 0))
export function rackSteps(p, clock) {
  const list = Array.isArray(p.fx) ? p.fx : []
  const steps = []
  for (const fx of list) {
    if (fx?.off || !effectNames.includes(fx?.type)) continue
    const amount = clamp(fx.amount ?? .5) * (fx.band ? clamp(clock.bands?.[fx.band]) : 1)
    if (amount) steps.push({ ...fx, amount })
  }
  if (effectNames.includes(p.pad)) steps.push({ type: p.pad, amount: 1 })
  return steps
}

// Cache scene references separately from the project because the editor updates
// active/start in place and a Cast event may contain only selected scenes.
export function sceneMixer() {
  let current, outgoing, transition
  return (p, time, clock) => {
    if (!p) {
      current = outgoing = null
      return
    }
    const { active, start, scenes, mix } = p
    if (current && (current.active !== active || current.start !== start)) {
      const { type, ms = 1200, beats } = p.transition || {}
      const duration = beats > 0 ? beats * 60000 / (clock.tempo || p.bpm || 120) : ms
      const manual = current.cue === active ? current.amount : 0
      outgoing = Object.prototype.hasOwnProperty.call(transitions, type) && duration > 0 ? current : null
      transition = { type: manual ? 'crossfade' : type, duration, start: start - manual * duration }
    }
    current = { active, start, scene: scenes[active], cue: mix?.index, amount: clamp(mix?.amount) }
    if (mix && mix.index !== active && scenes[mix.index] && mix.amount > 0) {
      outgoing = null
      return { from: current, to: { scene: scenes[mix.index], start }, type: 'crossfade',
        amount: clamp(mix.amount), manual: true }
    }
    if (!outgoing) return
    const amount = clamp((time - transition.start) / transition.duration)
    if (amount === 1) {
      outgoing = null
      return
    }
    return { from: outgoing, to: current, type: transition.type, amount,
      hold() { transition.start = time } }
  }
}

const vertex = `
  attribute vec2 pos;
  varying vec2 v;
  void main(){v=.5+pos*.5;gl_Position=vec4(pos,0.,1.);}`
const header = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
  #else
    precision mediump float;
  #endif
  varying vec2 v;
  uniform sampler2D img,aux;
  uniform float a,t,tolerance;
  uniform vec2 pixel;
  uniform vec3 keyColor,newColor;
  vec4 src(vec2 p){return texture2D(img,p);}
  vec3 prev(vec2 p){return texture2D(aux,p).rgb;}
  float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
  void order(inout vec3 x,inout vec3 y){
    if(luma(x)>luma(y)){vec3 tmp=x;x=y;y=tmp;}
  }
  float noise(vec2 p){
    vec3 h=fract(p.xyx*.1031);
    h+=dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
  }
  mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
  vec2 fold(vec2 p,float angle){
    vec2 z=p*vec2(1.77778,1.);
    float r=length(z);
    float theta=abs(mod(atan(z.y,z.x+.00001)+angle,1.047198)-.523599);
    return .5+r*vec2(.5625*cos(theta),sin(theta));
  }
  vec2 flow(vec2 p,float t){
    return .057*vec2(sin(p.y*17.+t+sin(p.x*11.+t)),cos(p.x*14.-t+cos(p.y*9.+t)));
  }
  void main(){
    vec2 q=v-.5;
    vec4 c=src(v);
    vec3 rgb=c.rgb;`

function fragment(type, transition) {
  if (!type) return header + 'gl_FragColor=c;}'
  if (transition) return header + `
    vec4 left=c,right=texture2D(aux,v);
    float f=a,bell=4.*a*(1.-a);
    ${transitions[type]}
    // Keep projection boundaries fixed even when the picture moves.
    float coverage=max(c.a,texture2D(aux,v).a);
    gl_FragColor=vec4(mix(left.rgb,right.rgb,f)*step(.001,coverage),coverage);
  }`
  return header + shaders[type] + `
    gl_FragColor=vec4(rgb*step(.001,c.a),c.a);
  }`
}

export function createRack(gl, texture, program) {
  const programs = new Map(), buffers = [], history = new Map()
  const triangle = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW)
  let width, height
  function target() {
    const tex = texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const fb = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { tex, fb }
  }
  function drop({ tex, fb }) {
    gl.deleteTexture(tex)
    gl.deleteFramebuffer(fb)
  }
  function reset() {
    buffers.forEach(drop)
    buffers.length = 0
    history.forEach(drop)
    history.clear()
  }
  function buffer(i) {
    return buffers[i] ??= target()
  }
  function shader(type, transition) {
    const key = (transition ? 'mix:' : 'fx:') + type
    if (!programs.has(key)) {
      const pg = program(gl, vertex, fragment(type, transition), ['pos'])
      const u = { pg }
      for (const name of ['aux','a','t','pixel','keyColor','newColor','tolerance'])
        u[name] = gl.getUniformLocation(pg, name)
      programs.set(key, u)
    }
    return programs.get(key)
  }
  function color(loc, hex) {
    const n = parseInt(hex.slice(1), 16)
    gl.uniform3f(loc, (n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
  }
  function render(steps, mix, time, drawScene) {
    if (width !== gl.canvas.width || height !== gl.canvas.height) {
      reset()
      width = gl.canvas.width
      height = gl.canvas.height
    }
    const first = buffer(0), second = mix && buffer(1)
    drawScene(first.fb, mix?.from)
    if (mix && !drawScene(second.fb, mix.to)) {
      mix.hold?.()
      mix.amount = 0
    }
    gl.disable(gl.BLEND)
    gl.disableVertexAttribArray(1)
    gl.bindBuffer(gl.ARRAY_BUFFER, triangle)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    let input = first
    const active = new Set()
    function pass(fx, index, transition) {
      const retain = temporal.has(fx.type)
      const last = index === steps.length - 1 && !retain
      const slot = transition ? 2 : input === buffers[0] ? 1 : 0
      const output = last ? null : buffer(slot)
      const key = index + ':' + fx.type
      let previous = transition ? second : input
      if (retain) {
        active.add(key)
        previous = history.get(key) || input
        if (!history.has(key)) history.set(key, target())
      }
      const u = shader(fx.type, transition)
      gl.useProgram(u.pg)
      gl.bindFramebuffer(gl.FRAMEBUFFER, output?.fb || null)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, previous.tex)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, input.tex)
      gl.uniform1i(u.aux, 1)
      gl.uniform1f(u.a, fx.amount)
      gl.uniform1f(u.t, (time % 1000000) / 1000)
      gl.uniform2f(u.pixel, 1 / width, 1 / height)
      if (u.keyColor) {
        color(u.keyColor, fx.from || '#ff0000')
        color(u.newColor, fx.to || '#00ffff')
        gl.uniform1f(u.tolerance, fx.tolerance ?? .35)
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (retain) {
        // Swap instead of copying from the opaque default framebuffer. Its
        // RGB format cannot be copied into an RGBA history on WebGL 1.
        buffers[slot] = history.get(key)
        history.set(key, output)
      }
      input = output
    }
    if (mix) pass(mix, -1, true)
    steps.forEach((step, i) => pass(step, i, false))
    if (input) pass({ type: null, amount: 1 }, steps.length - 1, false)
    for (const [key, frame] of history) {
      if (!active.has(key)) {
        drop(frame)
        history.delete(key)
      }
    }
    gl.enableVertexAttribArray(1)
    gl.enable(gl.BLEND)
  }
  return { render, reset }
}
