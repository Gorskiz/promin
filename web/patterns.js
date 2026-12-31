// Render a source once per frame on the GPU. Geometry, edge fades, blend
// mode and reactive opacity are applied separately when mapping the texture.
import { W, H, program } from './engine.js'

const vertex = `
attribute vec3 samplePoint;
uniform float t;
uniform vec3 ink;
varying vec4 color;
const vec2 size = vec2(1280.,720.);
const vec2 center = size*.5;
mat2 rotation(float r) {
  float c=cos(r), s=sin(r);
  return mat2(c,s,-s,c);
}
`
const sources = {
  Contour: `
    // Each ring has four corners and wraps at the center of the image.
    float k=fract((i+2.*t)/26.);
    vec2 signXY=vec2(u==1. || u==2. ? 1. : -1., u==2. || u==3. ? 1. : -1.);
    pos=center+signXY*(center*(1.-k)+side*2.5);
    color=vec4(ink,1.-k);
    // Clip the two traveling white dashes to each edge of the inset border.
    if(i>=26.){
      float edge=mod(i-26.,4.);
      float start=mod(t*500.,2000.)+2000.*(floor((i-26.)/4.)-1.);
      vec2 corner=vec2(edge==1. || edge==2. ? 1273. : 7., edge>=2. ? 713. : 7.);
      vec2 dir=edge==0.?vec2(1.,0.):edge==1.?vec2(0.,1.):edge==2.?vec2(-1.,0.):vec2(0.,-1.);
      float offset=edge==0.?0.:edge==1.?1266.:edge==2.?1972.:3238.;
      pos=corner+dir*clamp(start+u*360.-offset,0.,abs(dir.x)*560.+706.)+vec2(-dir.y,dir.x)*side*6.;
      color=vec4(1.);
    }
  `,
  Aurora: `
    float k=i/26., v=1.-u;
    vec2 a=vec2(-5.,370.+240.*sin(.5*t+3.*k));
    vec2 b=vec2(420.,-420.+1010.*k);
    vec2 c=vec2(700.,1040.-1340.*k);
    vec2 d=vec2(1290.,310.+280.*sin(4.*k-.45*t));
    pos=v*v*v*a+3.*v*v*u*b+3.*v*u*u*c+u*u*u*d;
    vec2 tangent=v*v*(b-a)+2.*v*u*(c-b)+u*u*(d-c);
    pos+=side*2.5*normalize(vec2(-tangent.y,tangent.x));
    float f=4.*dot(pos,size)/dot(size,size);
    vec3 rgb=mix(vec3(255.,149.,106.)/255.,ink,clamp(f,0.,1.));
    rgb=mix(rgb,vec3(231.,195.,255.)/255.,clamp(f-1.,0.,1.));
    rgb=mix(rgb,vec3(73.,105.,254.)/255.,clamp(f-2.,0.,1.));
    rgb=mix(rgb,vec3(101.,255.,224.)/255.,clamp(f-3.,0.,1.));
    float alpha=sin(9.*k);
    color=vec4(rgb,.26+.26*alpha*alpha);
  `,
  Orbit: `
    vec2 radii=vec2(90.+i*6.,30.+cos(t+i/18.)*20.+i*4.);
    vec2 point=vec2(cos(u),sin(u));
    vec2 band=radii*point+2.*side*normalize(point/radii);
    pos=center+vec2(1.35,1.)*(rotation(.038*(i+1.)+.9*sin(.6*t))*band);
    color=vec4(ink,1.);
  `,
  Prism: `
    pos=center+rotation(t*.18+(i+1.)*3.14159265/21.)*vec2(u,side);
    color=vec4(ink,.35+.3*sin(i+2.*t));
  `,
}

function geometry(name) {
  const vertices = []
  function strip(i, segments, step) {
    // Degenerate triangles between strips allow a single draw for every line.
    if (vertices.length) vertices.push(...vertices.slice(-3), i, 0, -1)
    for (let j = 0; j <= segments; j++) vertices.push(i, j * step, -1, i, j * step, 1)
  }
  if (name === 'Prism') {
    for (let i = 0; i < 42; i++) vertices.push(i, 0, 0, i, 900, 0, i, 900, 100)
  } else if (name === 'Orbit') {
    for (let i = 0; i < 60; i += 2) strip(i, 64, Math.PI / 32)
  } else {
    for (let i = 0; i < 26; i++) {
      if (name === 'Contour') strip(i, 4, 1)
      else strip(i, 32, 1 / 32)
    }
    if (name === 'Contour') for (let i = 26; i < 38; i++) strip(i, 1, 1)
  }
  return new Float32Array(vertices)
}

function compile(gl, name) {
  const vs =
    vertex +
    `
    void main() {
      float i=samplePoint.x, u=samplePoint.y, side=samplePoint.z;
      vec2 pos;
      ${sources[name]}
      gl_Position=vec4(pos/center-1.,0.,1.);
    }`
  const fs = `precision mediump float;
    varying vec4 color;
    void main(){gl_FragColor=color;}`
  const pg = program(gl, vs, fs, ['samplePoint'])
  const data = geometry(name),
    buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  const t = gl.getUniformLocation(pg, 't'),
    ink = gl.getUniformLocation(pg, 'ink')
  return (sec, rgb) => {
    gl.useProgram(pg)
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
    gl.uniform1f(t, sec)
    gl.uniform3f(ink, (rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255)
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      name === 'Aurora' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA,
      gl.ZERO,
      gl.ONE,
    )
    gl.drawArrays(name === 'Prism' ? gl.TRIANGLES : gl.TRIANGLE_STRIP, 0, data.length / 3)
  }
}

export function patterns(gl, texture) {
  const programs = new Map(),
    targets = []
  let previous, previousOutput, width
  const bySurface = new Map(),
    shared = new Map()
  function target(index) {
    const layer =
      targets[index] ?? (targets[index] = { tex: texture(), fb: gl.createFramebuffer() })
    if (layer.width !== width) {
      gl.bindTexture(gl.TEXTURE_2D, layer.tex)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        width,
        (width * H) / W,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      )
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, layer.tex, 0)
      layer.width = width
    }
    return layer
  }
  function plan(p, scene, output) {
    previous = p
    previousOutput = output
    width = gl.canvas.width / 2
    bySurface.clear()
    shared.clear()
    for (const s of p.surfaces) {
      if (s.hidden || (s.output && s.output !== output) || (p.solo && p.solo !== s.id)) continue
      const b = scene.layers[s.id]
      if (
        s.blank || !b ||
        !Object.prototype.hasOwnProperty.call(sources, b.source) ||
        b.span ||
        s.mask?.length >= 3 ||
        s.shape === 'Ellipse' ||
        s.shape === 'Triangle'
      )
        continue
      const speed = b.speed ?? 1,
        color = b.color || '#82b0ff'
      const key = b.source + ':' + color + ':' + speed
      let layer = shared.get(key)
      if (!layer) {
        if (shared.size >= 8) continue
        if (!programs.has(b.source)) programs.set(b.source, compile(gl, b.source))
        layer = target(shared.size)
        layer.draw = programs.get(b.source)
        layer.speed = speed
        layer.rgb = parseInt(color.slice(1), 16)
        shared.set(key, layer)
      }
      bySurface.set(s, layer.tex)
    }
  }
  return function render(p, scene, output, elapsed) {
    // Each receiver update replaces the entire snapshot.
    if (previous !== p || previousOutput !== output || width !== gl.canvas.width / 2)
      plan(p, scene, output)
    if (shared.size) {
      gl.disableVertexAttribArray(1)
      gl.viewport(0, 0, width, (width * H) / W)
      gl.clearColor(4 / 255, 6 / 255, 12 / 255, 1)
      for (const layer of shared.values()) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, layer.fb)
        gl.clear(gl.COLOR_BUFFER_BIT)
        layer.draw(elapsed * layer.speed, layer.rgb)
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.enableVertexAttribArray(1)
    }
    return bySurface
  }
}
