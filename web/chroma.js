// Chroma's fireplace sculptures and folded light field, adapted to WebGL 1.
// The ceiling needs only one sector of the field. Mirror it around the
// optical axis and sample that same texture in the moving glass.
export const chromaName = 'Chroma'
const { sin, cos, PI, floor } = Math,
  TAU = PI * 2
const sub = (a, b) => a.map((v, i) => v - b[i]),
  unit = (a) => {
    const m = Math.hypot(...a) || 1
    return a.map((x) => x / m)
  }
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x]
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k)
function sculpture(kind, n, twist) {
  const data = []
  function tri(a, b, c) {
    const N = unit(cross(sub(b, a), sub(c, a)))
    data.push(...a, ...N, ...b, ...N, ...c, ...N)
  }
  function tube(path, w, steps, sides, flat = false) {
    let last
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * TAU,
        p = path(t),
        dir = unit(sub(path(t + 0.0001), path(t - 0.0001)))
      const right = unit(cross(dir, [0, 0, 1])),
        up = cross(right, dir)
      const row = []
      for (let j = 0; j <= sides; j++) {
        const a = (j * TAU) / sides + t * twist
        const normal = add(
          right.map((v) => v * cos(a)),
          up,
          sin(a),
        )
        const xyz = add(p, normal, w(t))
        row.push([...xyz, ...normal])
        if (i && j) {
          const v = [last[j - 1], last[j], row[j], row[j - 1]]
          if (flat) {
            const [m, l, o, h] = v.map((x) => x.slice(0, 3))
            tri(m, l, o)
            tri(m, o, h)
          } else data.push(...v[0], ...v[1], ...v[2], ...v[0], ...v[2], ...v[3])
        }
      }
      last = row
    }
  }
  function crystal(r, h, k, cut) {
    for (let i = 0; i < k; i++) {
      function p(j, y, w) {
        return [w * cos((TAU * j) / k), w * sin((TAU * j) / k), y]
      }
      const A = p(i, 0, r),
        B = p(i + 1, 0, r)
      for (const d of [-1, 1]) {
        const C = p(i + 0.5, d * h * 0.55, r * cut),
          D = p(i + 1.5, d * h * 0.55, r * cut)
        tri(A, B, C)
        tri(C, B, D)
        tri(C, D, [0, 0, d * h])
      }
    }
  }
  if (kind === 0) {
    const m = n % 2 ? 3 : 5
    tube(
      (t) => {
        const r = 0.58 + 0.23 * cos(m * t)
        return [r * cos(2 * t), r * sin(2 * t), 0.34 * sin(m * t)]
      },
      (t) => 0.134 + 0.021 * cos(t * 6),
      144,
      14,
    )
  } else if (kind === 1) {
    crystal(0.68, 0.69, n, 0.71)
    for (let j = 0; j < 2; j++)
      tube(
        (t) => [0.9 * cos(t), 0.9 * sin(t) * 0.65, 0.68 * sin(t) * (j ? 1 : -1)],
        () => 0.044,
        68,
        6,
        true,
      )
  } else if (kind === 2) {
    const k = n + 2
    tube(
      (t) => {
        const r = 0.56 + 0.266 * cos(k * t)
        return [r * cos(t), r * sin(t), 0.25 * sin(k * t)]
      },
      (t) => 0.125 + 0.044 * sin(k * t),
      168,
      12,
    )
    crystal(0.29, 0.37, k, 0.6)
  } else if (kind === 3) {
    for (let i = 0; i < 3; i++) {
      const a = (i * TAU) / 3
      tube(
        (t) => {
          const x = 0.8 * cos(t),
            y = 0.36 * sin(t)
          return [x * cos(a) - y * sin(a), x * sin(a) + y * cos(a), 0.7 * sin(t)]
        },
        (t) => 0.087 + 0.026 * cos(4 * t),
        84,
        10,
      )
    }
    crystal(0.285, 0.34, 6, 0.65)
  } else if (kind === 4) {
    for (const q of [-1, 1]) {
      tube(
        (t) => {
          const r = 0.62 + q * 0.13 * sin(n * t)
          return [r * cos(t), r * sin(t), q * 0.255 * cos(n * t)]
        },
        (t) => 0.137 + 0.042 * q * cos(n * t),
        156,
        7,
        true,
      )
    }
  } else {
    const m = n + 2
    for (let i = 0; i < m; i++) {
      const a = (TAU * i) / m,
        pt = (r, w, z) => [r * cos(a) - w * sin(a), r * sin(a) + w * cos(a), z]
      const A = pt(0.32, -0.19, 0),
        B = pt(0.32, 0.19, 0),
        C = pt(0.93, 0.04, 0.16 * cos(i * PI)),
        D = pt(0.5, 0, 0.31),
        E = pt(0.5, 0, -0.31)
      for (const z of [D, E]) {
        tri(A, z, C)
        tri(C, z, B)
        tri(A, B, z)
      }
    }
    crystal(0.37, 0.65, m, 0.81)
  }
  return new Float32Array(data)
}

const common = `
precision mediump float;
uniform vec3 audio;
uniform vec4 phase;
uniform sampler2D lightmap;
float glow(float x){return 1./(1.+x*x);}
vec3 dye(float h){
  vec3 c=.5+.5*cos(6.283185*(h+vec3(0.,-.333,.333)));
  return .009+1.18*c*c;
}`

const field =
  common +
  `
varying vec2 p;
uniform vec4 wave, pattern;
uniform vec2 fold;
uniform vec4 chamber[3];
vec2 reflectPlane(vec2 z,vec2 n){
  return z-2.*max(0.,dot(z,n))*n;
}
void main(){
  float r=length(p);
  float f=phase.x;
  float tint=phase.y+.085*r;
  float k=pattern.x;
  float bend=wave.x*sin(3.6*r-1.16*f)+wave.y*r;
  float a=atan(p.y,p.x+.00001)+bend;
  float theta=abs(fract(.159155*k*a+.5)-.5)*6.283185/k;
  vec2 z=r*vec2(cos(theta),sin(theta));
  float lobes=cos(k*theta);
  float band=sin(log(.115+r)*wave.z-f*2.+lobes*.9-.55*audio.y);
  vec3 col=vec3(.014,.002,.036)+dye(tint+.08)*(.04+.13*pow(.5+.5*lobes,3.));
  col+=.36*dye(tint+.28)*glow(4.6*band);
  z+=.094*sin(4.4*z.yx+vec2(f,-.84*f)+1.32*cos(z*6.-f));
  for(int j=0;j<3;j++){
    float i=float(j);
    vec4 c=chamber[j];
    z=abs(mat2(c.x,c.y,-c.y,c.x)*z)-c.zw;
    // Three reflections fold every quadrant into a 45 or 22.5 degree sector.
    z=abs(z);
    z=vec2(max(z.x,z.y),min(z.x,z.y));
    z=reflectPlane(z,fold.xy);
    float arc=length(z)-.19-.1*cos(f*1.4+i);
    float petal=z.y-.087-.066*cos(11.*z.x+f*1.4+i);
    float facet=max(.85*z.x+.52*z.y,z.y)-.246-.092*sin(1.3*f+i);
    float dist;
    if(pattern.y<.5)dist=mix(arc,petal,.5+.43*sin(f*.49+i));
    else if(pattern.y<1.5)dist=min(abs(facet),abs(arc)-.044);
    else if(pattern.y<2.5)dist=sin(14.*z.x-f*1.45+3.*sin(z.y*9.+f+i))*.095;
    else if(pattern.y<3.5)dist=length(z-vec2(.24+.07*cos(f),.075))-.079-.046*sin(i+f);
    else dist=sin(10.*arc+2.5*cos(16.*petal-f)+f)*.115;
    float stripe=sin(dist*pattern.z+f*.7+i);
    vec3 hue=dye(tint+wave.w*i+dist*.47+.11*stripe);
    float w=(.49+.29*cos(i*2.09+f*.48))*(1.-i*.13);
    float s=.5+.5*stripe;
    col+=w*hue*(1.15*s*s*s*s+.63*glow(7.*stripe));
    col+=w*(hue+.49)*glow(91.*dist)*(1.+.55*audio.z);
    col+=w*(hue+.23)*glow(120.*(dist-.046))*.72;
    z=(z-vec2(.185+.036*cos(f+i),.064))*pattern.w;
  }
  col+=dye(tint+.63)*glow(55.*(r-.63-.11*lobes-.15*sin(f)));
  col=1.-exp(-col*col*1.23-col*.53);
  col*=.29+.59*smoothstep(.32,1.48,r);
  // Collapse to a common moving wave while changing the number of mirrors.
  float ring=sin(12.*r-phase.w);
  vec3 ripple=dye(.12*r+.17*sin(phase.w))*(.26+.64*glow(5.*ring));
  gl_FragColor=vec4(mix(ripple,col,phase.z),1.);
}`

const glass =
  common +
  `
varying vec3 N,P;
uniform vec4 atlas;
void main(){
  vec3 v=normalize(vec3(0.,0.,3.5)-P),n=normalize(N);
  if(dot(n,v)<0.) n=-n;
  vec3 ray=reflect(-v,n);
  float k=atlas.w;
  float theta=abs(fract(.159155*k*atan(ray.y,ray.x+.00001)+.5)-.5)*6.283185/k;
  vec2 uv=length(ray.xy)*vec2(cos(theta),sin(theta))*atlas.xy+atlas.z*atlas.xy;
  vec3 reflected=texture2D(lightmap,uv).rgb;
  float rim=1.-max(dot(v,n),0.);
  vec3 base=dye(phase.y+.18*P.y+.1*ray.x);
  float key=max(0.,dot(n,normalize(vec3(-.45,.8,.9))));
  float spec=pow(max(0.,dot(ray,normalize(vec3(-.5,.8,.75)))),21.);
  float strip=glow(17.*(ray.y+.24-.39*ray.x));
  vec3 c=base*(.08+.52*key)+reflected*(.29+.82*key);
  c+=vec3(1.,.87,.68)*(spec+.79*strip)+rim*rim*(dye(phase.y+.5)+.56);
  c+=vec3(.68,.91,1.)*glow(41.*(ray.x+.58))*(.52+.45*audio.z);
  c*=.92+.22*audio.y;
  gl_FragColor=vec4(c/(1.+.45*max(c-.65,vec3(0.))),1.);
}`

function nextScene(previous) {
  const random = Math.random
  const pick = (count, old) =>
    old == null ? floor(random() * count) : (old + 1 + floor(random() * (count - 1))) % count
  const kind = pick(6, previous?.kind)
  const mirrors = 7 + pick(6, previous && previous.mirrors - 7)
  const mesh = sculpture(kind, 4 + pick(5), 1 + pick(4))
  return {
    kind,
    mesh,
    mirrors,
    motif: pick(5, previous?.motif),
    hue: ((previous?.hue ?? random()) + 0.17 + random() * 0.66) % 1,
    spacing: 0.19 + random() * 0.36,
    seed: random() * TAU,
    speed: 0.56 + random() * 0.65,
    turn: (random() < 0.5 ? -1 : 1) * (0.12 + random() * 0.35),
    twist: random() * 1.8 - 0.9,
    stripe: 13 + 8 * random(),
    zoom: 1.56 + 0.54 * random(),
    fold: 4 + pick(5),
    duration: 6.4 + random() * 5.8,
    wipe: 0.88 + random() * 0.8,
  }
}

function rotation(a, b, c) {
  const R = []
  for (let [x, y, z] of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]) {
    ;[x, y] = [x * cos(a) - y * sin(a), x * sin(a) + y * cos(a)]
    ;[y, z] = [y * cos(b) - z * sin(b), y * sin(b) + z * cos(b)]
    R.push(x * cos(c) + z * sin(c), y, -x * sin(c) + z * cos(c))
  }
  return R
}

export function chromaRenderer(gl, program) {
  function shader(vertex, fragment, attributes) {
    const pg = program(gl, vertex, fragment, attributes)
    const u = {}
    for (let i = 0; i < gl.getProgramParameter(pg, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(pg, i).name
      u[name.split('[')[0]] = gl.getUniformLocation(pg, name)
    }
    return { pg, u }
  }
  const env = shader(
    `
    attribute vec2 pos;
    uniform vec4 region;
    varying mediump vec2 p;
    void main(){
      gl_Position=vec4(pos,0.,1.);
      p=pos*region.xy+region.zw;
    }`,
    field,
    ['pos'],
  )
  const mirrors = shader(
    `
    attribute vec2 pos,tex;
    uniform vec4 spin;
    varying mediump vec2 uv;
    void main(){
      gl_Position=vec4(mat2(spin.x,spin.y,-spin.y,spin.x)*pos*spin.zw,0.,1.);
      uv=tex;
    }`,
    `
    precision mediump float;
    uniform sampler2D lightmap;
    varying vec2 uv;
    void main(){gl_FragColor=texture2D(lightmap,uv);}`,
    ['pos', 'tex'],
  )
  const object = shader(
    `
    attribute vec3 pos,normal;
    uniform mat3 R;
    uniform vec2 lens;
    varying mediump vec3 N,P;
    void main(){
      P=R*pos;N=R*normal;
      gl_Position=vec4(P.xy*lens,-P.z,3.5-P.z);
    }`,
    glass,
    ['pos', 'normal'],
  )
  const fb = gl.createFramebuffer(),
    tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  for (const edge of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, edge, gl.CLAMP_TO_EDGE)
  function buffer(floats) {
    const id = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, id)
    gl.bufferData(gl.ARRAY_BUFFER, floats * 4, gl.DYNAMIC_DRAW)
    return id
  }
  // Largest sculpture is the atom, three tubes and a six-sided crystal.
  const wedge = buffer(6),
    fan = buffer(26 * 4),
    solid = buffer((3 * 84 * 10 * 6 + 36 * 3) * 6)
  const chamber = new Float32Array(12)
  let start, scene, layout
  function upload(id, data) {
    gl.bindBuffer(gl.ARRAY_BUFFER, id)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data)
  }
  return (t, audio, aspect, width, height, target = null) => {
    if (!scene || t < start || t - start >= scene.duration) {
      start = scene ? t : t - 1.8
      scene = nextScene(scene)
      upload(solid, scene.mesh)
    }
    const s = scene,
      n = s.mirrors,
      arc = PI / n
    const age = t - start,
      f = age * s.speed + s.seed
    const u = Math.min(1, age / s.wipe, (s.duration - age) / s.wipe)
    const fade = u * u * (3 - 2 * u)
    const ax = Math.min(1, 1 / aspect),
      ay = Math.min(1, aspect)
    const scale = Math.max(width * ax, height * ay) / 2
    const radius = Math.hypot(1 / ax, 1 / ay) / cos(arc / 2)
    const reach = scale * radius
    const phase = [f, s.hue + 0.084 * sin(f * 0.92) + 0.032 * age, fade, (3 * t) % TAU]
    const spin = age * s.turn + 0.27 * cos(0.76 * f)
    const size = 1.52 - 0.11 * sin(t * 0.39) - 0.075 * audio[0] - 0.09 * audio[1]
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    // Allocate for the widest possible wedge only on resize. Two texels
    // around its edges keep bilinear samples inside the rendered triangle.
    const w = Math.ceil((scale * Math.hypot(1 / ax, 1 / ay)) / cos(PI / 14)) + 8
    const h = Math.ceil((w - 8) * Math.tan(PI / 7)) + 8
    if (!layout || layout.w !== w || layout.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
      layout = { w, h }
    }
    if (layout.n !== n || layout.reach !== reach) {
      const vertices = [0, 0, 3 / w, 3 / h]
      for (let i = 0; i <= 2 * n; i++) {
        const a = i % 2 ? arc : 0
        vertices.push(cos(i * arc), sin(i * arc), (reach * cos(a) + 3) / w, (reach * sin(a) + 3) / h)
      }
      upload(fan, new Float32Array(vertices))
      upload(wedge, new Float32Array([-1 - 48 / w, -1, 1, -1, 1, (2 * ((w + 24) * Math.tan(arc))) / h - 1]))
      layout = { w, h, n, reach }
    }
    function setup({ pg, u }) {
      gl.useProgram(pg)
      gl.uniform3fv(u.audio, audio)
      gl.uniform4fv(u.phase, phase)
    }
    gl.viewport(0, 0, w, h)
    setup(env)
    gl.bindBuffer(gl.ARRAY_BUFFER, wedge)
    gl.disableVertexAttribArray(1)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const pixel = size / scale
    gl.uniform4f(env.u.region, w * 0.5 * pixel, h * 0.5 * pixel, (w * 0.5 - 3) * pixel, (h * 0.5 - 3) * pixel)
    gl.uniform4f(env.u.wave, s.twist * 0.42, 0.14 * sin(f * 0.47), 8 + 2 * s.fold, s.spacing)
    gl.uniform4f(env.u.pattern, n, s.motif, s.stripe, s.zoom)
    gl.uniform2f(env.u.fold, -sin(PI / s.fold), cos(PI / s.fold))
    for (let i = 0; i < 3; i++) {
      const a = s.seed + i * 1.5 + 0.47 * cos(0.83 * f + i)
      chamber.set([cos(a), sin(a), 0.33 + 0.21 * sin(f * 0.95 + i), 0.28 + 0.19 * cos(f * 0.81 - i)], 4 * i)
    }
    gl.uniform4fv(env.u.chamber, chamber)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    gl.viewport(0, 0, width, height)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.useProgram(mirrors.pg)
    gl.uniform4f(mirrors.u.spin, cos(spin), sin(spin), radius * ax, radius * ay)
    gl.bindBuffer(gl.ARRAY_BUFFER, fan)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8)
    gl.drawArrays(gl.TRIANGLE_FAN, 0, 2 * n + 2)
    setup(object)
    const zoom = 3.25 * (0.68 + 0.07 * sin(0.74 * t) + 0.044 * audio[0] + 0.085 * audio[1]) * fade
    gl.uniform2f(object.u.lens, ax * zoom, ay * zoom)
    gl.uniform4f(object.u.atlas, reach / w, reach / h, 3 / reach, n)
    gl.uniformMatrix3fv(
      object.u.R,
      false,
      rotation(f, 0.77 * sin(t * 0.84 + s.hue * 7) + 0.42, t * 0.37 * s.twist),
    )
    gl.bindBuffer(gl.ARRAY_BUFFER, solid)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0)
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.DEPTH_TEST)
    gl.drawArrays(gl.TRIANGLES, 0, s.mesh.length / 6)
    gl.disable(gl.DEPTH_TEST)
  }
}
