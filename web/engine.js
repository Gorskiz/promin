import { stripes } from './depth.js'
import { nyeNames, drawNYE } from './nye.js'
import { CELEBRATION_MS, newYearProject, drawMidnight } from './countdown.js'
import { reactiveLayer, WallPulse } from './beat.js'
import { drawMarkers, mapPoint } from './geometry.js'
import { drawInteraction, modes } from './interaction.js'
import { flowNames, liveFlowNames, flowKey, flowAudio, flowScore, flowShader, crystalFrame, crystalAtlas, gridTable, silhouettes } from './flow.js'
import { createRack, rackSteps, sceneMixer } from './fx.js'
import { prismName, prismRenderer } from './prism.js'
import { chromaName, chromaRenderer } from './chroma.js'

const sculptures = new Map([[prismName, prismRenderer], [chromaName, chromaRenderer]])

export const W = 1280,
  H = 720,
  full = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
export const festive = ['Candy Spiral', 'Frost Bloom', 'Santa Shuffle']
export const effects = [
  ...nyeNames,
  ...festive,
  'Aurora',
  'Contour',
  'Orbit',
  'Prism',
  'Pulse',
  'Solid',
  'Grid',
  'Countdown',
  'Interactive',
  ...flowNames,
]
export function warp(q) {
  const [[x, y], [a, b], [c, d], [e, f]] = q
  const det = (a - c) * (f - d) - (e - c) * (b - d)
  const g = ((x - a + c - e) * (f - d) - (y - b + d - f) * (e - c)) / det
  const h = ((y - b + d - f) * (a - c) - (x - a + c - e) * (b - d)) / det
  return (u, v) => {
    const w = g * u + h * v + 1
    return [
      ((a * (1 + g) - x) * u + (e * (1 + h) - x) * v + x) / w,
      ((b * (1 + g) - y) * u + (f * (1 + h) - y) * v + y) / w,
      w,
    ]
  }
}
export function valid(points) {
  return (
    points.length === 4 &&
    points.every(([x, y], i) => {
      const [a, b] = points[(i + 1) % 4],
        [c, d] = points[(i + 2) % 4]
      return x >= 0 && x <= 1 && y >= 0 && y <= 1 && (a - x) * (d - y) - (b - y) * (c - x) > 0.00001
    })
  )
}
export function defaults() {
  const points = [
    [0.09, 0.14],
    [0.91, 0.14],
    [0.91, 0.86],
    [0.09, 0.86],
  ]
  return {
    version: 1,
    rev: 0,
    name: 'Studio 01',
    active: 0,
    transition: { type: 'crossfade', ms: 1200 },
    start: Date.now(),
    seconds: 30,
    bpm: 112,
    assets: [],
    surfaces: [{ id: 'first', name: 'Main wall', points }],
    scenes: ['Aurora', 'Contour', 'Orbit'].map((name, i) => ({
      name,
      layers: { first: { source: name, color: ['#709fff', '#ff906f', '#90efcc'][i] } },
    })),
  }
}
function makeTexture(gl) {
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  for (const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, param, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  return tex
}

// Average opposite edges in display pixels so rotated boxes keep their
// proportions. A spanned layer uses the whole output as its coordinate space.
export function cameraAspect(s, displayAspect, span) {
  if (span) return displayAspect
  const [a,b,c,d] = s.points
  const edge = (u,v) => Math.hypot((u[0]-v[0])*displayAspect, u[1]-v[1])
  return Math.max(.05, Math.min(20, (edge(a,b)+edge(d,c))/Math.max(.00001,edge(a,d)+edge(b,c))))
}
function frameCamera(gl, uniform, aspect) {
  // Keep radial geometry circular while fitting the entire 80 x 45 mask.
  gl.uniform4f(uniform, 2*Math.max(1,aspect), 2*Math.max(1,1/aspect),
    Math.max(1,aspect*H/W), Math.max(1,W/H/aspect))
}
// One shared context for library thumbnails and the shaped-mask fallback.
let preview
export function flowPreview(c, source, t, audio, time, motion, aspect = W/H) {
  if (!preview) {
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 270
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false })
    if (!gl) return
    const triangle = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, triangle)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    preview = { gl, triangle, programs: new Map() }
  }
  const { gl, programs } = preview
  if (sculptures.has(source)) {
    preview[source] ??= sculptures.get(source)(gl, program)
    preview[source](t, audio, aspect, gl.canvas.width, gl.canvas.height)
    gl.disableVertexAttribArray(1)
    gl.bindBuffer(gl.ARRAY_BUFFER, preview.triangle)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    c.drawImage(gl.canvas, 0, 0, W, H)
    return true
  }
  if (!programs.has(source)) {
    const pg = program(gl, 'attribute vec2 p; varying vec2 uv; void main(){uv=.5+p*vec2(.5,-.5);gl_Position=vec4(p,0.,1.);}',
      'precision mediump float; varying vec2 uv; uniform sampler2D img;' + flowShader(source) +
      'void main(){gl_FragColor=vec4(flow(uv)*(1.+.22*score.z),1.);}', ['p'])
    programs.set(source, { pg, score: gl.getUniformLocation(pg,'score'), framing: gl.getUniformLocation(pg,'framing'),
      orbit: gl.getUniformLocation(pg,'orbit[0]') })
  }
  const { pg, score, framing, orbit } = programs.get(source)
  gl.useProgram(pg)
  if (framing) frameCamera(gl, framing, aspect)
  if (orbit) crystalFrame(gl, orbit, t)
  if (motion) {
    preview.uploadMask ??= silhouettes(gl, makeTexture(gl))
    preview.uploadMask(time, motion)
  }
  gl.uniform4fv(score, flowScore(t, audio, source))
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  c.drawImage(gl.canvas, 0, 0, W, H)
  return true
}

export function pattern(c, b, t, beat, now, name, receiver, energy = 0) {
  if (b.source === 'Grid' && Number.isInteger(b.scan)) return stripes(c, W, H, b.scan)
  if (flowNames.includes(b.source)) return flowPreview(c, b.source, t, [energy,energy*.6,.35])
  const color = b.color || '#82b0ff'
  c.fillStyle = '#04060c'
  c.fillRect(0, 0, W, H)
  c.strokeStyle = c.fillStyle = color
  if (b.source === 'Midnight') {
    drawMidnight(c, now, b.target, energy)
    // Open a circular window into the finale during the last two seconds.
    const remaining = b.target + CELEBRATION_MS - now
    if (remaining < 2000) {
      c.save()
      c.beginPath()
      c.arc(640, 360, 750 * (1 - remaining / 2000) ** 2, 0, 2 * Math.PI)
      c.clip()
      if (b.bloom) c.drawImage(b.bloom, ...b.bloom.tile, 0, 0, W, H)
      else drawNYE(c, nyeNames[0], 8 - remaining / 1000, energy, color)
      c.restore()
    }
  } else if (nyeNames.includes(b.source)) drawNYE(c, b.source, t, energy, color)
  else if (festive.includes(b.source)) christmas(c, b.source, t, energy, color)
  else if (b.source === 'Grid') {
    c.lineWidth = 2
    for (let i = 0; i <= W; i += 80) c.strokeRect(i, 0, 80, H)
    for (let i = 0; i <= H; i += 80) c.strokeRect(0, i, W, 80)
    c.fillStyle = '#fff'
    c.font = 'bold 40px sans-serif'
    ;['1', '2', '3', '4'].forEach((l, i) =>
      c.fillText(l, [24, W - 56, W - 56, 24][i], [55, 55, H - 24, H - 24][i]),
    )
    c.textAlign = 'center'
    c.fillText(name, W / 2, H / 2)
    drawMarkers(c)
  } else if (b.source === 'Countdown') {
    c.font = 'bold 156px monospace'
    c.textAlign = 'center'
    const d = Math.max(0, Math.ceil(((b.until || now) - now) / 1000))
    c.fillText(
      d
        ? [Math.floor(d / 3600), Math.floor(d / 60) % 60, d % 60]
            .map((x) => String(x).padStart(2, '0'))
            .join(':')
        : '00:00:00',
      640,
      405,
    )
  } else if (b.source === 'Solid' || b.source === 'Pulse') {
    c.globalAlpha = b.source === 'Solid' ? 1 : 0.18 + 0.82 * Math.exp(-5 * (beat % 1))
    c.fillRect(0, 0, W, H)
  } else if (b.source === 'Contour') {
    c.lineWidth = 5
    for (let i = 0; i < 26; i++) {
      const k = ((i + t * 2) % 26) / 26
      c.globalAlpha = 1 - k
      c.strokeRect((W * k) / 2, (H * k) / 2, W * (1 - k), H * (1 - k))
    }
    c.globalAlpha = 1
    c.lineWidth = 12
    c.setLineDash([360, 1640])
    c.lineDashOffset = -t * 500
    c.strokeStyle = '#fff'
    c.strokeRect(7, 7, W - 14, H - 14)
  } else if (b.source === 'Orbit') {
    c.translate(640, 360)
    c.scale(1.35, 1)
    const step = receiver ? 2 : 1
    c.rotate(0.038)
    for (let i = 0; i < 60; i += step) {
      c.beginPath()
      c.ellipse(
        0,
        0,
        90 + i * 6,
        30 + Math.cos(t + i / 18) * 20 + i * 4,
        Math.sin(t * 0.6) * 0.9,
        0,
        Math.PI * 2,
      )
      c.lineWidth = 2 * step
      c.stroke()
      c.rotate(0.038 * step)
    }
  } else if (b.source === 'Prism') {
    c.translate(640, 360)
    c.rotate(t * 0.18)
    for (let i = 0; i < 42; i++) {
      c.rotate(Math.PI / 21)
      c.globalAlpha = 0.35 + 0.3 * Math.sin(i + t * 2)
      c.beginPath()
      c.moveTo(0, 0)
      c.lineTo(900, 0)
      c.lineTo(900, 100)
      c.fill()
    }
  } else {
    const grad = c.createLinearGradient(0, 0, W, H)
    ;['#ff956a', color, '#e7c3ff', '#4969fe', '#65ffe0'].forEach((s, i) =>
      grad.addColorStop(i / 4, s),
    )
    c.strokeStyle = grad
    c.globalCompositeOperation = 'lighter'
    // Older receivers rasterize these gradient curves in software.
    const count = receiver ? 26 : 130
    for (let i = 0; i < count; i++) {
      const k = i / count,
        phase = t * 0.5 + k * 3
      c.lineWidth = receiver ? 5 : 1.7
      c.globalAlpha = 0.26 + 0.26 * Math.sin(k * 9) ** 2
      c.beginPath()
      c.moveTo(-5, 370 + 240 * Math.sin(phase))
      c.bezierCurveTo(
        420,
        -420 + 1010 * k,
        700,
        1040 - 1340 * k,
        1290,
        310 + 280 * Math.sin(k * 4 - t * 0.45),
      )
      c.stroke()
    }
  }
}
export function program(gl, vertex, fragment, attributes) {
  const pg = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(pg, shader)
    gl.deleteShader(shader)
  }
  attributes.forEach((name, i) => gl.bindAttribLocation(pg, i, name))
  gl.linkProgram(pg)
  if (!gl.getProgramParameter(pg, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(pg))
  return pg
}
// A contour atlas stores distance (0–64 pixels), reveal time and luminance.
// Masks and spans use the original movie through the canvas compositor.
function contourMap(s, b) {
  if (!b || b.span || !plainQuad(s)) return
  const file = b.contour?.source === b.source && b.contour?.file
  if (/^\d+\.png$/.test(file)) return file
}

// Object animation sheets contain painted replacements for small areas of a
// contour. Transparent pixels leave the original linework untouched. Opaque
// black can hide a line entirely (e.g. a closing mouth or a turning page).
export function detailFrame(part, frame) {
  frame = Math.floor(frame) % part.n
  for (const [x, y, count] of part.runs) {
    if (frame < count) return [x + frame * part.tw, y]
    frame -= count
  }
}

function validDetails(d, image) {
  return image.naturalWidth === 2048 && image.naturalHeight === d.sheetHeight &&
    d.width > 0 && d.height > 0 && Array.isArray(d.parts) && d.parts.length > 0 &&
    d.parts.length <= 32 && d.parts.every(p =>
      p && [p.x,p.y,p.w,p.h,p.tw,p.th,p.n,p.seconds].every(Number.isFinite) &&
      p.w > 0 && p.h > 0 && p.tw > 2 && p.th > 2 && p.seconds > 0 && p.n > 0 &&
      Array.isArray(p.runs) && p.runs.length <= 256 &&
      p.runs.every(r => Array.isArray(r) && r.length === 3 && r.every(Number.isSafeInteger) &&
        r[0] >= 0 && r[1] >= 0 && r[2] > 0 && r[0] + r[2]*p.tw <= 2048 && r[1]+p.th <= d.sheetHeight) &&
      p.runs.reduce((sum,r) => sum + r[2],0) === p.n)
}

// A motion atlas holds 12 x 12 poses. Each pose is a 41 x 41 sampling grid.
// R and G are offsets from the registered artwork in units of 1/2048 UV.
// Keep this on the existing mesh programs: some receivers cannot link a
// second fragment sampler alongside their contour and wall pulse effects.
const motionCells = 40, motionSide = motionCells + 1, posesAcross = 12
const motionSize = motionSide * posesAcross
function readMotion(image) {
  if (image.naturalWidth !== motionSize || image.naturalHeight !== motionSize) return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = motionSize
  const ctx = canvas.getContext('2d')
  try {
    ctx.drawImage(image, 0, 0)
    return ctx.getImageData(0, 0, motionSize, motionSize).data
  } catch {
    return null
  }
}

// Interpolate in artwork space. The projection mesh still owns the corners,
// edge fades and cross-surface beat positions, even while a pose changes.
export function sampleMotion(data, seconds, vertices) {
  const pose = (seconds % posesAcross) * posesAcross
  const a = Math.floor(pose), b = (a + 1) % (posesAcross * posesAcross)
  const offset = frame => (Math.floor(frame / posesAcross) * motionSize + frame % posesAcross) * motionSide * 4
  const weight = pose - a
  let i = offset(a), j = offset(b), k = 3
  for (let y = 0; y < motionSide; y++) {
    for (let x = 0; x < motionSide; x++, i += 4, j += 4, k += 5) {
      vertices[k] = x / motionCells + (data[i] - 128 + weight * (data[j] - data[i])) / 2048
      vertices[k + 1] = y / motionCells + (data[i+1] - 128 + weight * (data[j+1] - data[i+1])) / 2048
    }
    i += (motionSize - motionSide) * 4
    j += (motionSize - motionSide) * 4
  }
}

function movingMesh(gl, mesh) {
  const indices = new Uint16Array(motionCells * motionCells * 6)
  for (let row = 0, i = 0; row < motionCells; row++)
    for (let col = 0; col < motionCells; col++) {
      const a = row * motionSide + col, b = a + motionSide
      indices.set([a, a+1, b+1, a, b+1, b], i)
      i += 6
    }
  const index = gl.createBuffer(), buffer = gl.createBuffer()
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  const geometry = new WeakMap()
  return (surface, data, seconds) => {
    let grid = geometry.get(surface)
    const key = JSON.stringify([surface.points, surface.bendX, surface.bendY, surface.curves, surface.mesh])
    if (grid?.key !== key) {
      const vertices = new Float32Array(motionSide * motionSide * 5)
      const map = warp(surface.points)
      for (let row = 0, i = 0; row < motionSide; row++)
        for (let col = 0; col < motionSide; col++, i += 5) {
          const u = col / motionCells, v = row / motionCells
          const f = Math.sin(Math.PI*u) * Math.sin(Math.PI*v)
          const point = map(u + f*(surface.bendX || 0), v + f*(surface.bendY || 0))
          vertices.set(mapPoint(surface, u, v, point), i)
          vertices[i+2] = point[2]
        }
      grid = { key, vertices }
      geometry.set(surface, grid)
    }
    sampleMotion(data, seconds, grid.vertices)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, grid.vertices, gl.STREAM_DRAW)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index)
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null)
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12)
  }
}

const blackout = { source: 'Solid', color: '#000000' }
// One or two handles are editing guides. Only a closed polygon can clip.
const hasMask = s => s.mask?.length >= 3
const plainQuad = s => !hasMask(s) && (!s.shape || s.shape === 'Quad')

// Prism Relay is evaluated from the scene clock. No edits to saved layers,
// timers on the phone, or repeated room writes are needed during the show.
const relayLayer = Symbol('relayLayer')
const relaySlide = Symbol('relaySlide')
const relayCanvas = Symbol('relayCanvas')
function paintCamera(ctx, aspect, p, time, clock, level, b) {
  ctx.save()
  ctx.translate(W/2, H/2)
  ctx.scale(Math.min(1, W/H/aspect), Math.min(1, aspect*H/W))
  ctx.translate(-W/2, -H/2)
  drawInteraction(ctx, p, time, clock, level, b.react === true, b.cameraMode)
  ctx.restore()
}

// The relay worker sees only numeric cues and the low-resolution motion mask.
if (typeof DedicatedWorkerGlobalScope !== 'undefined' && self instanceof DedicatedWorkerGlobalScope) {
  let brush
  self.onmessage = ({data:{layer,t,time,level,width,height,aspect,clock}}) => {
    if (brush?.canvas.width !== width || brush.canvas.height !== height) {
      brush = new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true})
      brush.scale(width/W,height/H)
    }
    brush.save()
    if (layer.cameraMode) {
      brush.fillStyle = '#030611'
      brush.fillRect(0,0,W,H)
      paintCamera(brush,aspect,{},time,clock,level,layer)
    } else pattern(brush,layer,t,0,time,'',false,level)
    brush.restore()
    const pixels = brush.getImageData(0,0,width,height).data
    self.postMessage({source:layer.source,mode:layer.cameraMode,t,width,height,pixels},[pixels.buffer])
  }
}

const relayDeck = liveFlowNames.flatMap((mode,i) => [flowNames[i],mode].filter(Boolean))
const accents = [...modes.filter(name => !liveFlowNames.includes(name)), ...nyeNames,
  'Prism','Orbit','Contour','Aurora', ...festive]
const wrap = (i,n) => (i%n+n)%n
function relaySurfaces(surfaces, elapsed, camera, clips) {
  const ordered = surfaces.map(s => {
    const [a,b,c,d] = s.points
    const x = (a[0]+b[0]+c[0]+d[0])/4-.5, y = (a[1]+b[1]+c[1]+d[1])/4-.5
    const area = Math.abs((a[0]-c[0])*(b[1]-d[1])-(a[1]-c[1])*(b[0]-d[0]))/2
    // Project the clockwise tangent onto the local axes of a rotated quad.
    const along = point => x*(point[1]-a[1])-y*(point[0]-a[0])
    const u = along(b), v = along(d), vertical = Math.abs(v)>Math.abs(u)
    return {s, area, angle:Math.atan2(y,x), vertical, sign:(vertical ? v : u)<0 ? -1 : 1}
  })
  const small = ordered.filter(o => o.area < .1 && plainQuad(o.s)).sort((a,b) => a.area-b.area)
  const ranks = new Map(ordered.sort((a,b) => a.angle-b.angle).map((o,i) => [o.s,i]))
  const turns = elapsed/8
  const result = []
  // Preserve painter order. Stagger the changeovers so one panel receives
  // the previous panel's look with its animation phase still running.
  for (const s of surfaces) {
    const rank = ranks.get(s), o = ordered[rank]
    const phase = turns - rank/ordered.length
    const step = Math.floor(phase)
    const progress = Math.min(1,(phase-step)*Math.min(5,ordered.length*.72))
    const amount = progress*progress*(3-2*progress)
    function panel(turn, shift) {
      const pick = turn-rank
      let name = relayDeck[wrap(pick,relayDeck.length)]
      if (!camera && liveFlowNames.includes(name)) name = flowNames[wrap(pick,flowNames.length)]
      let canvas = false
      // Keep CPU-painted accents on one small panel. Reuse mapped Tides
      // on a second panel without loading the whole video library.
      if (o === small[0] && wrap(turn,2) === 0) {
        const guest = accents[wrap(turn/2,accents.length)]
        if (camera || !modes.includes(guest)) {
          name = guest
          canvas = true
        }
      } else if (o === small[1] && clips.length && wrap(turn,2) === 1) {
        name = clips[wrap((turn-1)/2,clips.length)]
      }
      const live = modes.includes(name) || liveFlowNames.includes(name)
      const layer = {source:live ? 'Interactive' : name, cameraMode:live ? name : undefined,
        react:true, color:'#51ffd5', [relayCanvas]:canvas}
      result.push({...s,[relayLayer]:layer,[relaySlide]:{vertical:o.vertical,shift:shift*o.sign}})
    }
    if (plainQuad(s) && !s.mesh && !s.curves && !s.bendX && !s.bendY &&
        !s.left && !s.right && !s.top && !s.bottom && !s.blank && amount<1) {
      panel(step-1,amount)
      if (amount>0) panel(step,amount-1)
    } else panel(step,0)
  }
  return result
}

export function clipAreas(p, output, scene = p.scenes[p.active]) {
  const areas = new Map()
  for (const s of p.surfaces) {
    if (s.hidden || (s.output && s.output !== output) || (p.solo && p.solo !== s.id)) continue
    if (s.blank) continue
    const b = scene.layers[s.id],
      file = b?.cast || b?.source
    if (contourMap(s, b) || !/^\d+\.(mp4|webm)$/.test(file)) continue
    let twiceArea = 0
    for (let i = 0; i < 4; i++) {
      const [x, y] = s.points[i],
        [a, b] = s.points[(i + 1) % 4]
      twiceArea += x * b - y * a
    }
    areas.set(file, Math.max(areas.get(file) || 0, Math.abs(twiceArea)))
  }
  return areas
}

// Trim the receiver drawing buffer only when the rest of the wall is black.
// Leave the mesh and its projective coordinates in full output space.
export function contourBounds(p, output) {
  let points
  for (const s of p.surfaces) {
    if (s.hidden || (s.output && s.output !== output) || (p.solo && p.solo !== s.id)) continue
    if (s.blank) continue
    const b = p.scenes[p.active].layers[s.id]
    if (!b || (b.source === 'Solid' && b.color === '#000000' && !b.routes?.length)) continue
    if (points || !contourMap(s, b) || s.mesh || s.curves || s.bendX || s.bendY) return
    points = s.points
  }
  if (!points) return
  const x = points.map(a => a[0]), y = points.map(a => a[1])
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]
}

export function renderer(canvas, getURL, makePatterns, setBounds, hdmi = false) {
  const receiver = !!makePatterns
  canvas.width = W
  canvas.height = H
  const gl = canvas.getContext('webgl', {
    alpha: false,
    depth: hdmi,
    desynchronized: receiver,
    preserveDrawingBuffer: !receiver && !hdmi,
    antialias: !receiver && !hdmi,
  })
  if (!gl) throw Error('WebGL unavailable. Enable hardware acceleration.')
  const hasDepth = hdmi && gl.getContextAttributes().depth
  // Compute one continuous wave in output coordinates before perspective
  // interpolation. Older Cast fragment shaders have a tight uniform budget.
  const vertex = `
 attribute vec3 p;
 attribute vec2 uv;
 uniform bool wallSpace;
 varying mediump vec2 sampleAt;
 varying vec2 v;
 #ifdef DETAILS
 attribute vec3 nextPose;
 varying mediump vec3 tween;
 #endif
 #ifdef WALL_PULSE
 uniform vec3 hit0, hit1, hit2;
 varying mediump vec4 pulseColor;
 vec4 stripe(vec3 hit,float along) {
   float delta=hit.x-along;
   float w=hit.z*(1.-smoothstep(.015,.215,abs(delta)*(.68+.48*step(delta,0.))));
   vec3 rgb=.5+.5*cos(hit.y+delta*5.+vec3(0.,-2.094,2.094));
   return vec4(w*rgb*rgb,w);
 }
 #endif
 void main(){
   float w=wallSpace?1.:p.z;
   gl_Position=vec4((2.*p.x-1.)*w,(1.-2.*p.y)*w,0.,w);
   sampleAt=wallSpace?p.xy:uv;
   v=uv;
   #ifdef DETAILS
   tween=nextPose;
   #endif
   #ifdef WALL_PULSE
   float x=p.x+.105*(.5-p.y);
   pulseColor=stripe(hit0,x)+stripe(hit1,x)+stripe(hit2,x);
   #endif
 }`
  const fragment = (name) =>
    `precision mediump float; varying vec2 v;uniform sampler2D img;uniform float opacity;uniform vec4 edges;
 uniform bool multiply;
 varying mediump vec2 sampleAt;
 uniform float bass;
 uniform vec2 picture;
 uniform vec4 crop;
 uniform vec4 tile;
 uniform vec4 correction;
 uniform float edgeGamma;
 uniform float traceTime;
 uniform float depthPhase;
 #ifdef DETAILS
 varying mediump vec3 tween;
 #endif
 #ifdef WALL_PULSE
 varying mediump vec4 pulseColor;
 vec3 pulseLight(vec3 atlas) {
   float d=atlas.r*64.;
   float power=pulseColor.a;
   vec3 tint=pulseColor.rgb;
   float amount=min(power,1.);
   float core=exp(-.56*d*d);
   float bloom=exp(-d*.26);
   vec3 white=vec3(.78*core+.22*bloom);
   vec3 rgb=tint/max(.001,power)*(1.4*core+.66*bloom);
   return clamp(mix(white,rgb,amount),0.,1.);
 }
 #else
 vec3 traceLight(vec2 uv, vec3 atlas) {
   float d=atlas.r*64., t=traceTime, age=t-.275*atlas.g;
   vec2 pos=(uv-vec2(.493,.424))*vec2(.656,1.);
   float r=length(pos), a=atan(pos.y,pos.x);
   float head=exp(-pow(abs(age-.012)*46.,2.));
   float line=exp(-.72*d*d), halo=exp(-d/4.7);
   vec3 white=vec3(.88,.94,1.)*(line*.96+halo*(.27+head*.8));
   float k=18.84956*(t-.32);
   float swirl=sin(3.*a+24.*r-2.*k)*smoothstep(0.,.12,r);
   float phase=30.*r-2.*k+swirl*1.6+sin(uv.x*11.+k)+atlas.b*4.;
   vec3 angles=phase+vec3(0.,-2.094,2.094);
   vec3 rgb=pow(.5+.5*cos(angles),vec3(1.65));
   float wave=.5+.5*cos(.53*d-phase);
   float rings=pow(wave,5.)*exp(-d/22.);
   vec3 echo=.5+.5*cos(angles-.26*d);
   vec3 neon=rgb*(line*1.35+halo*.54)+echo*(rings*.77+.09*wave)+line*.13;
   float fade=1.-smoothstep(.88,1.,t+.033*(1.-atlas.g));
   return clamp(mix(white,neon,smoothstep(.32,.405,t-.06*atlas.g))
                *smoothstep(0.,.012,age)*fade,0.,1.);
 }
 #endif
 ${name ? flowShader(name) : ''}
 void main(){
   #ifdef OPAQUE_PANEL
   vec3 pixel=texture2D(img,sampleAt*crop.xy+crop.zw).rgb;
   vec4 c=vec4(mix(pixel,pixel.gbr,.24*bass)*(1.+.38*bass),1.);
   #elif defined(FLOW)
   vec4 c=vec4(flow(sampleAt)*(1.+.22*score.z),1.);
   #else
   vec2 uv=sampleAt*crop.xy+crop.zw;
   if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))) discard;
   vec4 c=texture2D(img,uv*tile.xy+tile.zw);
   if(depthPhase > 0.) {
     float phase=fract(c.r*.86-depthPhase);
     float wave=pow(.5+.5*cos(6.283185*phase),4.);
     vec3 color=.55+.45*cos(6.283185*(phase+vec3(.69,.13,.0)));
     c.rgb=step(.02,c.r)*wave*color;
   }
   #ifdef WALL_PULSE
   #ifdef DETAILS
   if(traceTime < -2.5) {
     vec4 other=texture2D(img,tween.xy);
     float a=mix(c.a,other.a,tween.z);
     c=vec4(mix(c.rgb*c.a,other.rgb*other.a,tween.z)/max(.001,a),a);
     float energy=max(c.r,max(c.g,c.b));
     c.rgb=mix(c.rgb,energy*pulseColor.rgb/max(.001,pulseColor.a),min(1.,pulseColor.a));
   } else
   #endif
   if(traceTime < -1.5) c.rgb=pulseLight(c.rgb);
   #else
   if(traceTime>=0.) c.rgb=traceLight(vec2(uv.x,1.-uv.y),c.rgb);
   #endif
   #endif
   #if defined(NEUTRAL) || defined(OPAQUE_PANEL)
   gl_FragColor=c;
   #else
   // Lift midtones without brightening the near-black pattern background.
   // Scale all channels together so highlights retain their hue.
   float peak=max(c.r,max(c.g,c.b));
   float gain=mix(1.,picture.x,smoothstep(.05,.12,peak));
   c.rgb*=gain/(1.+(gain-1.)*peak);
   float gray=dot(c.rgb,vec3(.2126,.7152,.0722));
   c.rgb=clamp(mix(vec3(gray),c.rgb,picture.y),0.,1.);
   c.rgb=mix(c.rgb,c.gbr,.24*bass);
   c.rgb=min(vec3(1.),c.rgb*(1.+.38*bass));
   if(correction.w!=1.) c.rgb=pow(c.rgb,vec3(1./correction.w));
   c.rgb*=correction.rgb;
   float a=c.a*opacity;
   if(any(greaterThan(edges,vec4(0.)))) {
     vec4 f=smoothstep(vec4(0.),max(edges,vec4(.0001)),vec4(v,1.-v));
     float fade=f.x*f.y*f.z*f.w;
     a*=edgeGamma==1.?fade:pow(fade,edgeGamma);
   }
   gl_FragColor=vec4(multiply?c.rgb*a:c.rgb,a);
   #endif
 }`
  function compileMesh(prefix, name) {
    const programId = program(gl, prefix + vertex, prefix + fragment(name), ['p', 'uv', 'nextPose'])
    const locations = { pg: programId }
    for (const name of ['wallSpace','picture','traceTime','depthPhase','crop','tile','bass','opacity','edges',
                        'correction','edgeGamma','multiply','hit0','hit1','hit2','score','framing','drift','spin'])
      locations[name] = gl.getUniformLocation(programId, name)
    if (name === 'Crystal orbit') {
      locations.orbit = gl.getUniformLocation(programId, 'orbit[0]')
      locations.crystalMap = gl.getUniformLocation(programId, 'crystalMap')
      locations.crystalSpin = gl.getUniformLocation(programId, 'crystalSpin')
    }
    return locations
  }
  const normal = compileMesh('')
  const flows = new Map(), listen = flowAudio()
  let audio, uploadMask, uploadGrid, displayAspect, opaqueMesh, renderCrystal
  let linkedMesh, detailEnabled = false
  try {
    linkedMesh = compileMesh('#define WALL_PULSE 1\n#define DETAILS 1\n')
    detailEnabled = true
  } catch {
    try {
      linkedMesh = compileMesh('#define WALL_PULSE 1\n')
    } catch {
      // The ordinary trace also supports a fixed, fully revealed white phase.
      linkedMesh = normal
    }
  }
  const pulseEnabled = linkedMesh !== normal
  if (receiver) canvas.dataset.wallPulse = pulseEnabled ? 'mesh' : 'surface'
  let pg = normal.pg
  gl.useProgram(pg)
  const pulse = new WallPulse()
  const hits = [linkedMesh.hit0, linkedMesh.hit1, linkedMesh.hit2]
  const waves = new Float32Array(9)
  gl.enable(gl.BLEND)
  const mesh = gl.createBuffer()
  let drawMotion, movingCount = 0
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh)
  const neutral = [1, 1, 1, 1]
  for (const [name, size, offset] of [
    ['p', 3, 0],
    ['uv', 2, 12],
  ]) {
    const loc = gl.getAttribLocation(pg, name)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 20, offset)
  }
  const texture = () => makeTexture(gl)
  const generate = makePatterns?.(gl, texture)
  const mixer = sceneMixer()
  let alternate, rack, processing = false, ready, viewport
  function restoreMesh() {
    gl.useProgram(pg)
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0)
  }
  const renderers = new Map()
  let prismTarget
  function drawPrism(key, t, bands, aspect, target) {
    if (!renderers.has(key)) renderers.set(key, sculptures.get(key)(gl, program))
    renderers.get(key)(t, bands, aspect, canvas.width, canvas.height, target)
    restoreMesh()
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12)
  }
  // Render the wall directly on HDMI. Mapped quads and decks can sample the
  // same 3D scene through a texture, with a private depth buffer for its glass.
  function prismTexture(key, t, bands, aspect, fb, blending, depth) {
    prismTarget ??= { fb:gl.createFramebuffer(), depth:gl.createRenderbuffer(), tex:texture() }
    const target=prismTarget
    gl.bindFramebuffer(gl.FRAMEBUFFER,target.fb)
    gl.bindTexture(gl.TEXTURE_2D,target.tex)
    if (target.w !== canvas.width || target.h !== canvas.height) {
      target.w=canvas.width
      target.h=canvas.height
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,target.w,target.h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target.tex,0)
      gl.bindRenderbuffer(gl.RENDERBUFFER,target.depth)
      gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,target.w,target.h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,target.depth)
      gl.bindRenderbuffer(gl.RENDERBUFFER,null)
    }
    drawPrism(key, t, bands, aspect, target.fb)
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
    if (viewport) gl.viewport(...viewport)
    if (blending) gl.enable(gl.BLEND)
    if (depth) gl.enable(gl.DEPTH_TEST)
  }
  const showTexture = texture(),
    scratch = texture(),
    layers = []
  const buffer = document.createElement('canvas')
  // Keep the output geometry at 720p but reduce texture upload bandwidth
  // on older Cast hardware.
  const scale = receiver ? 0.5 : 1
  buffer.width = W * scale
  buffer.height = H * scale
  const ctx = buffer.getContext('2d'),
    clips = new Map(),
    assets = new Map()
  ctx.scale(scale, scale)
  function get(file) {
    if (!assets.has(file)) {
      const el = /\.(webm|mp4)$/.test(file) ? document.createElement('video') : new Image()
      el.muted = true
      el.loop = true
      el.playsInline = true
      if (el.play) el.preload = 'auto'
      el.src = getURL(file === 'Studio feed' ? 'studio-feed' : file)
      assets.set(file, el)
    }
    return assets.get(file)
  }
  function motionFor(scene, b, used) {
    if (scene.objectMotion || !scene.livingContours || !/^\d+\.png$/.test(b.contour.motion)) return
    const field = get(b.contour.motion)
    used.add(field)
    if (field.complete && field.motion === undefined) field.motion = readMotion(field)
    return field.motion
  }
  let detailBuffer
  const corners = [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]
  function detailsFor(scene, b, used) {
    const d = b.contour.details
    if (!scene.objectMotion || !scene.wallPulse || !detailEnabled || !/^\d+\.png$/.test(d?.file)) return
    const sheet = get(d.file)
    used.add(sheet)
    if (!sheet.complete || !sheet.naturalWidth) return
    if (sheet.layout !== d) {
      sheet.layout = d
      sheet.vertices = validDetails(d, sheet) ? new Float32Array(d.parts.length * 48) : null
    }
    if (sheet.vertices) return sheet
  }
  function drawDetails(surface, sheet, seconds, fitRect) {
    const d = sheet.layout, vertices = sheet.vertices
    const [left,top,width,height] = fitRect
    const project = warp(surface.points)
    let k = 0
    for (const part of d.parts) {
      const frame = (seconds % part.seconds) * part.n / part.seconds
      const [tx,ty] = detailFrame(part,frame)
      const [nx,ny] = detailFrame(part,Math.floor(frame)+1)
      const x = (left + width*part.x/d.width)/W, y = (top + height*part.y/d.height)/H
      const w = width*part.w/(d.width*W), h = height*part.h/(d.height*H)
      // Clip when the operator zooms or pans inside the registered quad.
      if (x >= 1 || y >= 1 || x+w <= 0 || y+h <= 0) continue
      for (const [i,j] of corners) {
        const u = Math.max(0,Math.min(1,x+i*w)), v = Math.max(0,Math.min(1,y+j*h))
        const f = Math.sin(Math.PI*u)*Math.sin(Math.PI*v)
        const point = project(u+f*(surface.bendX||0),v+f*(surface.bendY||0))
        vertices.set(mapPoint(surface,u,v,point),k)
        vertices[k+2] = point[2]
        vertices[k+3] = (tx+1+(u-x)/w*(part.tw-2))/2048
        vertices[k+4] = (ty+1+(v-y)/h*(part.th-2))/d.sheetHeight
        vertices[k+5] = vertices[k+3] + (nx-tx)/2048
        vertices[k+6] = vertices[k+4] + (ny-ty)/d.sheetHeight
        vertices[k+7] = frame - Math.floor(frame)
        k += 8
      }
    }
    if (!sheet.texture) {
      sheet.texture = texture()
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,sheet)
    } else gl.bindTexture(gl.TEXTURE_2D,sheet.texture)
    gl.uniform1f(linkedMesh.traceTime,-3)
    gl.uniform4f(linkedMesh.crop,1,1,0,0)
    gl.uniform4f(linkedMesh.edges,0,0,0,0)
    detailBuffer ??= gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,detailBuffer)
    gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STREAM_DRAW)
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,32,0)
    gl.vertexAttribPointer(1,2,gl.FLOAT,false,32,12)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(2,3,gl.FLOAT,false,32,20)
    gl.drawArrays(gl.TRIANGLES,0,k/8)
    gl.disableVertexAttribArray(2)
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh)
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0)
    gl.vertexAttribPointer(1,2,gl.FLOAT,false,20,12)
  }
  // Budget texture pixels across distinct clips. One clip on several
  // surfaces shares the resolution of its largest visible projection.
  let planned, plannedOutput, sizes = new Map()
  const plans = new Map()
  function planClips(p, output, editing, scene) {
    if (planned !== p || plannedOutput !== output) {
      plans.clear()
      planned = p
      plannedOutput = output
    }
    sizes = plans.get(scene)
    if (sizes) return
    sizes = new Map()
    plans.set(scene, sizes)
    const areas = clipAreas(p, output, scene)
    const total = [...areas.values()].reduce((a, b) => a + b, 0)
    for (const [file, area] of areas) {
      // Keep resolution stable while a corner moves, then replan on save.
      const held = editing && clips.get(file)?.edge
      // RGB565 keeps 200k pixels per frame within ~115 MiB for ten seconds
      // of video, before rounding down to the available sheet sizes.
      const pixels = (200_000 * area) / total
      const edge =
        areas.size === 1 ? 320 : [320, 192, 128, 96, 64, 48].find((n) => n * n <= pixels) || 32
      sizes.set(file, held || edge)
    }
  }
  function release(clip) {
    for (const image of clip.pages.values()) if (image.texture) gl.deleteTexture(image.texture)
    clip.pages.clear()
    clip.last = null
  }
  function framePage(file, b, t, time, clock, preload = false) {
    let clip = clips.get(file)
    if (clip?.used) return clip.native ? null : clip.last || {}
    const edge = sizes.get(file) || 320
    if (clip?.edge !== edge) {
      if (clip) release(clip)
      clip = { edge, pages: new Map(), position: t, stamp: time }
      clips.set(file, clip)
      fetch('frames/' + encodeURIComponent(file) + '?edge=' + edge)
        .then((response) => {
          if (response.status === 400) {
            // FFmpeg unavailable, unsupported input or over the cache limit.
            clip.native = true
            return
          }
          if (!response.ok) throw Error()
          return response.json()
        })
        .then((count) => {
          clip.count = count
        })
        .catch(() => {
          // Reconnect after a network or server interruption.
          setTimeout(() => {
            if (clips.get(file) === clip) clips.delete(file)
          }, 1500)
        })
    }
    clip.used = true
    clip.preload = preload
    if (clip.native) return null
    if (!clip.count) return {}
    const duration = clip.count / 30
    if (!preload && b.beats && b.react && clock.tempo) {
      const phase = ((time - clock.beatAt) * clock.tempo) / 60000
      const error = phase - (clip.position * b.beats) / duration
      clip.position +=
        ((Math.max(0, Math.min(100, time - clip.stamp)) * clock.tempo * duration) /
          (60000 * b.beats)) *
        (1 + (error - Math.round(error)) * 0.42)
    } else clip.position = t
    clip.stamp = time
    clip.position %= duration
    const index = Math.min(clip.count - 1, Math.floor(clip.position * 30))
    const columns = edge <= 128 ? 12 : 6,
      rows = edge <= 128 ? 10 : 5
    const capacity = columns * rows
    const pageCount = Math.ceil(clip.count / capacity)
    const current = Math.floor(index / capacity)
    const next = (current + 1) % pageCount
    for (const n of preload ? [current] : [current, next]) {
      if (clip.pages.has(n)) continue
      const page = new Image()
      page.decoding = 'async'
      page.onerror = () => {
        // A dropped fetch must not send an otherwise working loop back to
        // the hardware video overlay. Hold the last good frame and retry.
        setTimeout(() => {
          if (clip.pages.get(n) === page) clip.pages.delete(n)
        }, 500)
      }
      page.src = getURL(file) + '.frames' + (edge === 320 ? '' : '-' + edge) + '/' + n + '.jpg'
      clip.pages.set(n, page)
    }
    const image = clip.pages.get(current)
    if (!image.tile && image.complete && image.naturalWidth) {
      image.sheetWidth = image.naturalWidth
      image.sheetHeight = image.naturalHeight
      image.tile = [0, 0, image.sheetWidth / columns, image.sheetHeight / rows]
    }
    if (image.tile) {
      image.tile[0] = (index % columns) * image.tile[2]
      image.tile[1] = Math.floor((index % capacity) / columns) * image.tile[3]
      clip.last = image
    }
    // Retain every page for short loops within the shared budget.
    // Long clips stream two sheets at a time.
    const resident =
      clip.count <= 300 &&
      sizes.size <= 16 &&
      (edge !== 320 ||
        !clip.last ||
        // Keep an entire eight-second 4:3 wall loop resident, including the wrap.
        clip.last.sheetWidth * clip.last.sheetHeight * pageCount <= 320 * 240 * 240)
    if (!resident)
      for (const [n, page] of clip.pages) {
        if (n !== current && n !== next && page !== clip.last) {
          if (page.texture) gl.deleteTexture(page.texture)
          clip.pages.delete(n)
        }
      }
    return clip.last || {}
  }

  // Optional K2B sidecars. Each 12 s loop has 360 independently addressable
  // ASTC 8x8 frames, so six different clips need no concurrent video decoders.
  // Keep only visible loops and fall back to the original media on any miss.
  const astc = hdmi && gl.getExtension('WEBGL_compressed_texture_astc')
  const movies = new Map()
  const frameBytes = W * H / 4
  const movieBytes = 360 * frameBytes
  async function fetchMovie(file, movie) {
    try {
      const response = await fetch(getURL(file) + '.astc', {
        signal: movie.controller.signal, cache: 'no-store',
      })
      if (!response.ok || Number(response.headers.get('Content-Length')) !== movieBytes)
        throw Error('No matching HDMI sidecar')
      // Stream directly into the final buffer. Avoid a second ~80 MiB copy
      // per clip while the first scene loads.
      const reader = response.body.getReader()
      const data = new Uint8Array(movieBytes)
      let count = 0
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        data.set(value, count)
        count += value.length
      }
      if (count !== movieBytes) throw Error('Incomplete HDMI sidecar')
      movie.frames = data
    } catch {
      movie.controller.abort()
    }
  }
  function planMovies(p, scenes, output) {
    const wanted = new Set()
    for (const scene of scenes) {
      for (const s of p.surfaces) {
        if (s.hidden || s.blank || !plainQuad(s) || (s.output && s.output !== output) ||
            (p.solo && p.solo !== s.id)) continue
        const b = scene.layers[s.id]
        if (b && !b.beats && !b.contour && /^[0-9]+\.mp4$/.test(b.source) &&
            p.assets?.some(a => a.file === b.source && a.tides)) wanted.add(b.source)
        if (wanted.size >= 6) break
      }
      if (wanted.size >= 6) break
    }
    for (const [file, movie] of movies) {
      if (wanted.has(file)) continue
      movie.controller.abort()
      if (movie.texture) gl.deleteTexture(movie.texture)
      movie.frames?.buffer.transfer?.(0)
      movies.delete(file)
    }
    for (const file of wanted) {
      if (movies.has(file)) continue
      const movie = { controller: new AbortController(), videoWidth: W, videoHeight: H, readyState: 4 }
      movies.set(file, movie)
      fetchMovie(file, movie)
    }
  }
  function playback(b, t, time, used, clock, preload = false) {
    const file = receiver && b.cast ? b.cast : b.source
    if (receiver && /^\d+\.(mp4|webm)$/.test(file)) {
      const page = framePage(file, b, t, time, clock, preload)
      if (page) {
        if (!page.tile) ready = false
        return page
      }
    }
    const el = get(file)
    if (!(el.videoWidth || el.naturalWidth) || el.readyState < 2) ready = false
    if (used.has(el)) return el
    used.add(el)
    if (preload || !el.play) return el
    let rate = b.speed ?? 1
    if (Number.isFinite(el.duration) && el.duration > 0) {
      if (b.react && b.beats && clock.tempo) {
        // Correct phase by varying playback speed, never seek on each hit.
        const phase = ((time - clock.beatAt) * clock.tempo) / 60000
        const actual = (el.currentTime * b.beats) / el.duration
        const error = phase - actual - Math.round(phase - actual)
        rate = ((clock.tempo * el.duration) / (60 * b.beats)) * (1 + error * 0.42)
      } else if (!receiver && !el.aligned) {
        // Align desktop outputs once. Repeated seeks can starve a slow decoder.
        el.aligned = true
        if (Math.abs(el.currentTime - (t % el.duration)) > 0.45) el.currentTime = t % el.duration
      }
    }
    rate = Math.max(0.25, Math.min(4, rate))
    if (Math.abs(el.playbackRate - rate) > 0.005) el.playbackRate = rate
    if (el.paused && !el.starting && !el.error) {
      el.starting = true
      el.play()
        .catch(() => {})
        .finally(() => {
          el.starting = false
        })
    }
    return el
  }
  // Preserve the loop's timeline. Move the crop on bass, kick and hats
  // even when a four-on-the-floor track holds the input near full scale.
  function loopPulse(b, level, p) {
    if (!b.react || b.routes?.length || !p.assets?.some(a => a.file === b.source && a.tides)) return level
    const [low, hit, air] = audio
    return .32*low + 1.6*hit + .18*air
  }
  function fit(el, b, level) {
    const w = el.tile?.[2] || el.videoWidth || el.naturalWidth,
      h = el.tile?.[3] || el.videoHeight || el.naturalHeight
    const scale = (b.fit === 'Cover' ? Math.max : Math.min)(W / w, H / h) * (b.zoom || 1)
    const pulse = b.react ? 1 + .09 * level : 1
    const dw = b.fit === 'Stretch' ? W * pulse : w * scale * pulse,
      dh = b.fit === 'Stretch' ? H * pulse : h * scale * pulse
    return [(W - dw) * (0.5 + (b.panX || 0)), (H - dh) * (0.5 + (b.panY || 0)), dw, dh]
  }
  const isPattern = source => source === 'Midnight' || effects.includes(source)
  // Let the compositor project a plain quad directly. It can retain an image
  // or a decoded video frame without another full-size upload on every tick.
  let plane, planeSource, planeMap
  // One bounded set of full-size frames for deterministic eight-second loops.
  // Retain source pixels, never the projected quad, so mapping stays live.
  const loopRate = 30
  let loop
  function releaseLoop() {
    if (!loop) return
    for (const frame of loop.frames) frame?.close()
    loop = null
  }
  function loopFrame(b, t, level) {
    if (!(nyeNames.includes(b.source) || festive.includes(b.source)) ||
        b.routes?.length || (b.react && level) || typeof createImageBitmap !== 'function') {
      releaseLoop()
      return null
    }
    if (loop?.source !== b.source || loop.color !== b.color) {
      releaseLoop()
      loop = { source: b.source, color: b.color, frames: [], pending: new Set(),
        since: performance.now(), samples: 0 }
    }
    // Avoid allocating a cache or limiting smooth sources to the cache rate.
    if (loop.samples < 12) {
      loop.samples++
      return null
    }
    loop.fps ??= 12000 / Math.max(1, performance.now() - loop.since)
    if (loop.fps >= loopRate * Math.min(1, b.speed ?? 1)) return null
    const index = Math.round(t * loopRate) % (8 * loopRate)
    if (loop.frames[index]) {
      if (loop.last !== index) ctx.drawImage(loop.frames[index], 0, 0)
      loop.last = index
      return true
    }
    return { index, cache: loop }
  }
  function direct(p, output, time, inputLevel, clock, used) {
    const scene = p.scenes[p.active]
    if (scene.wallPulse || (p.intensity ?? 1) !== 1 || (p.saturation ?? 1) !== 1) return false
    const visible = p.surfaces.filter(s => !s.hidden && (!s.output || s.output === output)
      && (!p.solo || p.solo === s.id) && scene.layers[s.id])
    if (visible.length !== 1) return false
    const s = visible[0]
    if (s.blank || s.bendX || s.bendY || s.mesh || s.curves || hasMask(s) || s.correction ||
        s.left || s.top || s.right || s.bottom || (s.shape && s.shape !== 'Quad')) return false
    const { layer: b, level } = reactiveLayer(scene.layers[s.id], clock, inputLevel)
    if (flowKey(b, p)) return false
    if (b.span || b.contour || b.depthWave || b.source === 'Studio feed' || (b.blend && b.blend !== 'Normal')) return false
    const procedural = isPattern(b.source)
    const loopVideo = !procedural && p.assets?.some(a => a.file === b.source && a.tides)
    if (movies.get(b.source)?.frames) return false
    if (!procedural && b.react && level && !loopVideo) return false
    const t = Math.max(0, time - p.start) / 1000 * (b.speed ?? 1)
    const el = procedural ? buffer : playback(b, t, time, used, clock)
    if (!plane) {
      plane = document.createElement('div')
      plane.style.cssText = 'position:fixed;top:0;left:0;width:1280px;height:720px;overflow:hidden;transform-origin:0 0;will-change:transform;pointer-events:none'
    }
    if (!plane.isConnected) canvas.after(plane)
    if (el !== planeSource) {
      plane.replaceChildren(el)
      planeSource = el
      el.style.cssText = 'position:absolute;top:0;left:0;max-width:none;max-height:none'
    }
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (planeMap?.surface !== s || planeMap.w !== w || planeMap.h !== h) {
      // Convert the same homogeneous warp used by the mesh to CSS pixels.
      const project = warp(s.points)
      const [x, y] = project(0, 0)
      const [a, b, u] = project(1, 0), [c, d, v] = project(0, 1)
      const matrix = [
        (a*u-x)*w/W, (b*u-y)*h/W, 0, (u-1)/W,
        (c*v-x)*w/H, (d*v-y)*h/H, 0, (v-1)/H,
        0, 0, 1, 0, x*w, y*h, 0, 1,
      ]
      plane.style.transform = 'matrix3d(' + matrix.join(',') + ')'
      planeMap = { surface: s, w, h }
    }
    const pulse = b.react && procedural && b.source !== 'Interactive' && !festive.includes(b.source) &&
      !nyeNames.includes(b.source) && !b.target
    plane.style.opacity = (b.opacity ?? 1) * (pulse ? .25 + .75 * level : 1)
    if (procedural) {
      const frame = loopFrame(b, t, level)
      if (frame !== true) {
        paint(p, s, b, frame ? frame.index / loopRate : t, time, used, clock, level, false, ctx)
        if (frame && (b.source !== 'Santa Shuffle' || santa?.naturalWidth)) {
          const { cache, index } = frame
          cache.last = index
          if (!cache.pending.has(index) && cache.pending.size < 3) {
            cache.pending.add(index)
            createImageBitmap(buffer).then(bitmap => {
              if (loop === cache) cache.frames[index] = bitmap
              else bitmap.close()
            }).catch(() => {}).finally(() => cache.pending.delete(index))
          }
        }
      }
    } else if (el.videoWidth || el.naturalWidth) {
      releaseLoop()
      // Keep the decoded video on its compositor layer. Resizing its layout
      // on every kick costs a full repaint on the K2B.
      const [x, y, width, height] = fit(el, b, loopPulse(b, level, p))
      el.style.transformOrigin = '0 0'
      el.style.width = W + 'px'
      el.style.height = H + 'px'
      el.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + width/W + ',' + height/H + ')'
    }
    canvas.style.visibility = 'hidden'
    return true
  }

  // Rasterize small animated panels above their projected pixel size. This
  // avoids transferring an entire HD canvas for each tiny HDMI overlay.
  const panels = new Map()
  function panelContext(s, b) {
    if (!hdmi || b.span || !plainQuad(s) || s.mesh || s.curves || s.bendX || s.bendY ||
        !(b[relayCanvas] || b.source === 'Iris Engine' || b.source === 'Interactive')) return ctx
    const points = s.points
    const edge = (i,j) => Math.hypot((points[i][0]-points[j][0])*canvas.width,
      (points[i][1]-points[j][1])*canvas.height)
    // Round each axis up separately with headroom for perspective and
    // filtering. Rotating a narrow panel shouldn't allocate a square.
    const size = n => Math.max(128,64*Math.ceil(n*1.2/64))
    const width = size(Math.max(edge(0,1),edge(3,2)))
    const height = size(Math.max(edge(0,3),edge(1,2)))
    if (width*height >= W*H) return ctx
    const key = width+'x'+height
    if (!panels.has(key)) {
      if (panels.size >= 6) panels.delete(panels.keys().next().value)
      const tile = document.createElement('canvas')
      tile.width = width
      tile.height = height
      const brush = tile.getContext('2d', {willReadFrequently:true})
      brush.scale(width/W, height/H)
      panels.set(key, brush)
    }
    return panels.get(key)
  }
  // Never queue stale frames behind an expensive vector effect. Camera
  // tracking and the live beat uniforms continue on the display thread.
  let accentWorker, busy = false, accentFrame
  function paintAccent(s, b, t, time, clock, level) {
    if (!hdmi || !b[relayCanvas] || b.source === 'Santa Shuffle' || accentWorker === null ||
        typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') return false
    if (!accentWorker) {
      try {
        accentWorker = new Worker(import.meta.url, {type:'module'})
      } catch {
        accentWorker = null
        return false
      }
      accentWorker.onmessage = ({data}) => { accentFrame = data; busy = false }
      accentWorker.onerror = () => {
        accentWorker.terminate()
        accentWorker = null
        accentFrame = null
      }
    }
    const {width,height} = panelContext(s,b).canvas
    if (!busy) {
      busy = true
      accentWorker.postMessage({layer:b, t, time, level, width, height,
        aspect:cameraAspect(s,displayAspect,false),
        clock:b.cameraMode ? {motion:clock.motion, bands:clock.bands} : null})
    }
    const f = accentFrame
    if (!f || f.source !== b.source || f.mode !== b.cameraMode || f.width !== width || f.height !== height ||
        t < f.t || t-f.t > .2) return false
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,f.pixels)
    return true
  }
  function paint(p, s, b, t, time, used, clock, level, upload = true, ctx = panelContext(s,b)) {
    ctx.clearRect(0, 0, W, H)
    ctx.save()
    if (s.shape === 'Ellipse') {
      ctx.beginPath()
      ctx.ellipse(640, 360, 640, 360, 0, 0, 7)
      ctx.clip()
    }
    if (s.shape === 'Triangle') {
      ctx.beginPath()
      ctx.moveTo(640, 0)
      ctx.lineTo(W, H)
      ctx.lineTo(0, H)
      ctx.clip()
    }
    // Plain quads sample the wall directly in the mesh shader. Keep shaped
    // clips in local canvas coordinates so their masks follow the surface.
    if (b.span && !plainQuad(s)) {
      const xs = s.points.map((a) => a[0]),
        ys = s.points.map((a) => a[1])
      ctx.scale(1 / (Math.max(...xs) - Math.min(...xs)), 1 / (Math.max(...ys) - Math.min(...ys)))
      ctx.translate(-Math.min(...xs) * W, -Math.min(...ys) * H)
    }
    const key = flowKey(b, p)
    if (b.source === 'Interactive') {
      const aspect = cameraAspect(s, displayAspect, b.span)
      if (b[relayCanvas]) {
        ctx.fillStyle = '#030611'
        ctx.fillRect(0,0,W,H)
      }
      if (!key || !flowPreview(ctx, key, t, b.react ? audio : [0,0,0], time, clock.motion || [], aspect)) {
        paintCamera(ctx, aspect, p, time, clock, level, b)
      }
    } else if (key) flowPreview(ctx, key, t, b.react ? audio : [0,0,0], time, null,
      cameraAspect(s, displayAspect, b.span))
    else if (isPattern(b.source)) {
      const beats =
        b.react && clock.tempo ? ((time - clock.beatAt) * clock.tempo) / 60000 : (t * p.bpm) / 60
      pattern(ctx, b, t, ((beats % 1) + 1) % 1, time, s.name, receiver, b.react || b.target ? level : 0)
    } else {
      const el = playback(b, t, time, used, clock)
      if (el.naturalWidth || (el.videoWidth && el.readyState >= 2))
        ctx.drawImage(el, ...(el.tile || []), ...fit(el, b, level))
    }
    ctx.restore()
    if (hasMask(s)) {
      ctx.save()
      ctx.beginPath()
      s.mask.forEach(([x, y], i) => {
        const prev = s.mask[(i + s.mask.length - 1) % s.mask.length],
          next = s.mask[(i + 1) % s.mask.length]
        if (s.round) {
          if (!i) ctx.moveTo((prev[0] + x) * 640, (prev[1] + y) * 360)
          ctx.quadraticCurveTo(x * W, y * H, (x + next[0]) * 640, (y + next[1]) * 360)
        } else ctx.lineTo(x * W, y * H)
      })
      ctx.closePath()
      ctx.globalCompositeOperation = s.cut ? 'destination-out' : 'destination-in'
      ctx.fill()
      ctx.restore()
    }
    if (upload) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ctx.canvas)
  }
  // A receiver gets a new immutable set of surfaces on each edit. Upload
  // all of its vertices together, then reuse the buffer until the next edit.
  // Studio editing mutates coordinates in place, so rebuild there each frame.
  let previous, previousPulse
  const ranges = new Map()
  function prepare(surfaces, pulsing) {
    if ((receiver || hdmi) && surfaces === previous && previousPulse === pulsing) return
    previousPulse = pulsing
    previous = surfaces
    ranges.clear()
    const data = []
    for (const s of surfaces) {
      const start = data.length / 5
      const map = warp(s.points),
        n = pulsing || s.mesh || s.curves ? 16 : s.bendX || s.bendY ? 14 : 1
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          for (const [x, y] of [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
            [1, 1],
            [0, 1],
          ]) {
            const slide = s[relaySlide]
            const dx = slide && !slide.vertical ? slide.shift : 0
            const dy = slide?.vertical ? slide.shift : 0
            const u = Math.max(0,dx) + (i+x)/n*(1-Math.abs(dx))
            const v = Math.max(0,dy) + (j+y)/n*(1-Math.abs(dy))
            const f = Math.sin(Math.PI * u) * Math.sin(Math.PI * v)
            const xy = map(u + f * (s.bendX || 0), v + f * (s.bendY || 0))
            data.push(...mapPoint(s, u, v, xy), xy[2], u-dx, v-dy)
          }

      ranges.set(s, { start, count: data.length / 5 - start })
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array(data),
      receiver ? gl.STATIC_DRAW : gl.STREAM_DRAW,
    )
  }
  let showingMidnight = false
  return function draw(p, time, output = 0, inputLevel = 0, editing = false, clock = {}) {
    // Preview against the armed midnight so the reveal uses the event year.
    if (editing && Number.isSafeInteger(p.rehearsalAt) && Number.isSafeInteger(p.newYearAt))
      time += p.newYearAt - p.rehearsalAt
    const saved = p
    p = newYearProject(p, time, nyeNames[0])
    const takeover = saved !== p
    if (takeover !== showingMidnight) {
      canvas.classList.toggle('midnight', takeover)
      showingMidnight = takeover
    }
    // Preload the loop while the celebration is on screen. Unavailable media
    // leaves the procedural finale running, including on offline HDMI outputs.
    const untilFinale = p.newYearAt + CELEBRATION_MS - time
    if (receiver && takeover && !p.black && untilFinale < 12000 &&
        /^\d+\.(mp4|webm)$/.test(p.newYearCast)) {
      const position = ((-untilFinale % 8000) + 8000) % 8000 / 1000
      const sheet = framePage(p.newYearCast, {}, position, time, clock)
      if (sheet?.tile) {
        for (const layer of Object.values(p.scenes[0].layers)) {
          if (untilFinale > 0) layer.bloom = sheet
          else Object.assign(layer, { source: p.newYearCast, fit: 'Stretch', react: true })
        }
      }
    }
    const used = new Set()
    movingCount = 0
    const live = !takeover && !p.black && !p.grid
    const mix = mixer(live ? p : null, time, clock)
    const steps = live && (p.fx?.length || p.pad) ? rackSteps(p, clock) : null
    audio = listen(time, clock, inputLevel)
    displayAspect = canvas.clientHeight ? canvas.clientWidth / canvas.clientHeight : W/H
    // The venue mic can sit near full scale throughout a track. Reserve
    // most of the movement for transients instead of clipping the peaks.
    if (clock.bands) inputLevel = Math.min(1, .36*audio[0] + .86*audio[1] + .1*audio[2])
    if (astc) planMovies(p, !live ? [] : mix ? [mix.from.scene, mix.to.scene] : [p.scenes[p.active]], output)
    let directFade = false
    if (hdmi) {
      // On a single opaque quad, blending the second pass directly over the
      // first is equivalent to crossfading two separate offscreen buffers.
      const s = p.surfaces[0]
      const opaque = ({scene}) => {
        const b = scene.layers[s.id]
        return b && flowKey(b,p) && (b.opacity ?? 1) === 1 &&
          (!b.blend || b.blend === 'Normal') && !b.routes?.length
      }
      directFade = mix?.type === 'crossfade' && !steps?.length && p.surfaces.length === 1 &&
        plainQuad(s) && !s.blank && !s.left && !s.right && !s.top && !s.bottom &&
        (p.intensity ?? 1) >= 1 && opaque(mix.from) && opaque(mix.to)
    }
    if (setBounds) viewport = setBounds(live && !mix && !steps?.length ? p : null, output)
    const history = pulse.sample(time, clock, inputLevel)
    waves.fill(0)
    for (let i = 0; i < history.length; i++) {
      const [at, hue, strength] = history[i]
      waves[i*3] = (time - at) / 720 + .065
      waves[i*3+1] = hue
      waves[i*3+2] = strength
    }
    const projected = hdmi && live && !p.scenes[p.active].relay && !mix && !steps?.length && direct(p, output, time, inputLevel, clock, used)
    if (!projected && plane?.isConnected) {
      releaseLoop()
      plane.remove()
      plane.replaceChildren()
      planeSource = null
      canvas.style.visibility = ''
    }
    let slot = 0
    if (directFade) {
      drawScene(p, mix.from.scene, mix.from.start, null, time, output, inputLevel,
        editing, clock, used, false, 0)
      drawScene(p, mix.to.scene, mix.to.start, null, time, output, inputLevel,
        editing, clock, used, false, 1, mix.amount)
    } else if (mix || steps?.length) {
      if (!rack) {
        rack = createRack(gl, texture, program)
        restoreMesh()
      }
      processing = true
      rack.render(steps || [], mix, time, (fb, deck) => {
        const scene = deck?.scene || p.scenes[p.active]
        return drawScene(p, scene, deck?.start ?? p.start, fb, time, output, inputLevel,
          editing, clock, used, false, slot++)
      })
      restoreMesh()
    } else {
      if (processing) {
        rack.reset()
        processing = false
      }
      if (!projected) drawScene(p, p.scenes[p.active], p.start, null, time, output, inputLevel,
        editing, clock, used, takeover, 0)
    }
    const cue = p.nextScene ?? p.mix?.index
    const next = live && cue !== p.active && p.scenes[cue]
    if (next && next !== mix?.to.scene && next !== mix?.from.scene) {
      if (receiver) planClips(p, output, editing, next)
      for (const s of p.surfaces) {
        if (s.hidden || (s.output && s.output !== output) || (p.solo && p.solo !== s.id)) continue
        if (s.blank) continue
        const b = next.layers[s.id]
        const atlas = contourMap(s, b)
        if (atlas) {
          used.add(get(atlas))
          motionFor(next, b, used)
          detailsFor(next, b, used)
        } else if (b && !isPattern(b.source) && b.source !== 'Studio feed')
          playback(b, 0, time, used, clock, true)
      }
    }
    let playing = 0
    for (const [file, clip] of clips) {
      if (!clip.used || clip.native) {
        release(clip)
        if (!clip.used) clips.delete(file)
      } else if (clip.last && !clip.preload) playing++
      clip.used = false
    }
    for (const [key, el] of assets)
      if (!used.has(el)) {
        if (el.texture) gl.deleteTexture(el.texture)
        el.pause?.()
        el.removeAttribute('src')
        el.load?.()
        assets.delete(key)
      } else if (el.play && !el.paused && el.readyState >= 2 && el.currentTime > 0) {
        playing++
      }
    if (receiver && canvas.dataset.livingContours !== String(movingCount))
      canvas.dataset.livingContours = String(movingCount)
    return playing
  }

  function opaquePanel(b) {
    return !b.span && (b[relayCanvas] || b.source === 'Iris Engine' ||
      (!b.beats && !b.contour && movies.get(b.source)?.frames &&
        (b.zoom ?? 1) >= 1 && !b.panX && !b.panY))
  }
  function ungradedPanel(s, b) {
    return !s.correction && !s.left && !s.right && !s.top && !s.bottom &&
      (b.opacity ?? 1) === 1 && (!b.blend || b.blend === 'Normal')
  }
  function drawScene(p, scene, start, fb, time, output, inputLevel, editing, clock, used, takeover, deck, fade) {
    ready = true
    const elapsed = Math.max(0, (time - start) / 1000)
    const relay = scene.relay && !takeover && !p.black && !p.grid
    if (relay) {
      const clips = Object.values(scene.layers).map(b => b?.source)
        .filter(file => movies.get(file)?.frames)
      p = {...p, surfaces:relaySurfaces(p.surfaces, elapsed, clock.motion?.length === 458, clips)}
    }
    if (!p.black) prepare(p.surfaces, !!scene.wallPulse)
    let generated, crystal, prismFrame
    if (receiver && !relay && !takeover && !p.black && !p.grid) {
      planClips(p, output, editing, scene)
      const generator = scene !== p.scenes[p.active] ? (alternate ??= makePatterns(gl, texture)) : generate
      generated = generator(p, scene, output, elapsed)
      if (generated?.size) restoreMesh()
    }
    const base = scene.wallPulse ? linkedMesh : normal
    if (pg !== base.pg) {
      pg = base.pg
      restoreMesh()
    }
    if (fb) gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    if (viewport) gl.viewport(...viewport)
    else gl.viewport(0, 0, canvas.width, canvas.height)
    // Reset between decks so unrelated layers never inherit a beat.
    if (scene.wallPulse && pulseEnabled) for (let i = 0; i < 3; i++)
      gl.uniform3f(hits[i], waves[i*3], waves[i*3+1], waves[i*3+2])
    gl.clearColor(0, 0, 0, fb ? 0 : 1)
    // Keep the original 0–100% fade separate from the RGB boost above 100%.
    const brightness = Math.max(0, Math.min(3, p.intensity ?? 1))
    const neutralPicture = brightness === 1 && (p.saturation ?? 1) === 1
    const simpleHDMI = hdmi && neutralPicture && !scene.wallPulse && !takeover && !fb && fade === undefined
    if (simpleHDMI && hasDepth && !relay && !p.grid && !p.black && !p.solo) {
      const wall=p.surfaces[0], layer=wall && scene.layers[wall.id]
      if (sculptures.has(layer?.source) && layer.span && !layer.routes?.length &&
          !wall.hidden && !wall.blank && (!wall.output || wall.output === output) &&
          ungradedPanel(wall,layer) && plainQuad(wall) && !wall.mesh && !wall.curves &&
          !wall.bendX && !wall.bendY && wall.points.every(([x,y],i)=>x===full[i][0] && y===full[i][1]) &&
          p.surfaces.slice(1).every(s=>!s.blank && scene.layers[s.id]?.opacity===0 && !scene.layers[s.id].routes?.length)) {
        drawPrism(layer.source,elapsed*(layer.speed ?? 1),layer.react ? audio : [0,0,0],displayAspect)
        gl.enable(gl.BLEND)
        return true
      }
    }
    // Opaque panels all have the same depth. Drawing the top one first
    // lets early depth rejection skip every covered background pixel.
    const frontFirst = simpleHDMI && hasDepth && !p.grid && !p.black && p.surfaces.length > 1 &&
      p.surfaces.every(s => {
        const b = s[relayLayer] || scene.layers[s.id]
        return b && !s.blank && plainQuad(s) && !s.mesh && !s.curves && !s.bendX && !s.bendY &&
          !b.routes?.length && ungradedPanel(s,b) && (flowKey(b,p) || opaquePanel(b))
      })
    if (frontFirst) gl.enable(gl.DEPTH_TEST)
    if (fade === undefined) gl.clear(gl.COLOR_BUFFER_BIT | (frontFirst ? gl.DEPTH_BUFFER_BIT : 0))
    let slot = deck * 12
    let blending = true
    if (!p.black)
      for (let i = 0; i < p.surfaces.length; i++) {
        const s = p.surfaces[frontFirst ? p.surfaces.length - 1 - i : i]
        if (s.hidden || (s.output && s.output !== output) || (p.solo && p.solo !== s.id)) continue
        const blank = s.blank && !p.grid
        let raw = p.grid ? { source: 'Grid' } : blank ? blackout : s[relayLayer] || scene.layers[s.id]
        if (!raw) continue
        if (receiver && raw.source === 'Studio feed') raw = { source: 'Grid' }
        const { layer: b, level } = reactiveLayer(raw, clock, inputLevel)
        if (b.opacity === 0 && flowNames.includes(b.source)) continue
        const key = plainQuad(s) && flowKey(b, p)
        const ungraded = neutralPicture && ungradedPanel(s,b)
        // Avoid discard and alpha blending on opaque tiles so the Mali GPU
        // can skip the background shader behind them. A panned or cropped
        // layer can expose the background and must use the normal shader.
        const opaque = simpleHDMI && !key && ungraded && plainQuad(s) && opaquePanel(b)
        const tiled = simpleHDMI && key === 'Crystal orbit' && b.span && ungraded
        const variant = tiled ? key + ':tile' : ungraded ? key + ':neutral' : key
        if (key && !flows.has(variant)) {
          const flags = '#define FLOW 1\n' + (ungraded ? '#define NEUTRAL 1\n' : '') +
            (tiled ? '#define CRYSTAL_TILE 1\n' : '') +
            (hdmi && key === 'Warehouse grid' ? '#define GRID_TABLE 1\n' : '') +
            (hdmi && key === 'Body kaleid' ? '#define FOLDED_ANGLE 1\n' : '')
          flows.set(variant, compileMesh(flags, key))
        }
        if (opaque) opaqueMesh ??= compileMesh('#define OPAQUE_PANEL 1\n')
        const uniforms = key ? flows.get(variant) : opaque ? opaqueMesh : base
        if (pg !== uniforms.pg) {
          pg = uniforms.pg
          restoreMesh()
        }
        const {picture, traceTime, crop, tile, bass, opacity, edges, correction, edgeGamma, multiply} = uniforms
        gl.uniform2f(picture, Math.max(1, brightness), Math.max(0, Math.min(2, p.saturation ?? 1)))
        gl.uniform1i(uniforms.wallSpace, b.span && plainQuad(s) ? 1 : 0)
        const t = elapsed * (b.speed ?? 1)
        // Re-warp cached pixels every frame. During a drag spend less time
        // rasterizing animated patterns. Limit the cache to ~11 MiB per TV.
        const range = ranges.get(s)
        let count = range.count
        const tex = generated && b.color === raw.color && generated.get(s)
        let motion, details, detailRect
        let needsBlend = !opaque
        gl.uniform1f(traceTime, -1)
        gl.uniform1f(uniforms.depthPhase, b.depthWave ? 1 + (t % 5) / 5 : 0)
        gl.uniform4f(crop, 1, 1, 0, 0)
        gl.uniform4f(tile, 1, 1, 0, 0)
        if (key) {
          if (uniforms.framing)
            frameCamera(gl, uniforms.framing, cameraAspect(s, displayAspect, b.span))
          if (uniforms.orbit) crystalFrame(gl, uniforms.orbit, t)
          if (sculptures.has(key)) {
            const aspect=cameraAspect(s,displayAspect,b.span)
            if (!prismFrame || prismFrame.key!==key || prismFrame.t!==t || prismFrame.aspect!==aspect || prismFrame.react!==b.react) {
              prismTexture(key,t,b.react ? audio : [0,0,0],aspect,fb,blending,frontFirst)
              prismFrame={key,t,aspect,react:b.react}
            }
            gl.bindTexture(gl.TEXTURE_2D,prismTarget.tex)
          }
          if (tiled) {
            if (!crystal || crystal.t !== t || crystal.react !== b.react) {
              renderCrystal ??= crystalAtlas(gl, program, texture)
              if (blending) gl.disable(gl.BLEND)
              crystal = renderCrystal(t, b.react ? audio : [0,0,0], canvas.width, canvas.height)
              crystal.t = t
              crystal.react = b.react
              gl.bindFramebuffer(gl.FRAMEBUFFER, null)
              gl.viewport(0, 0, canvas.width, canvas.height)
              if (blending) gl.enable(gl.BLEND)
              restoreMesh()
            }
            gl.bindTexture(gl.TEXTURE_2D, crystal.tex)
            gl.uniform4fv(uniforms.crystalMap, crystal.map)
            gl.uniform4fv(uniforms.crystalSpin, crystal.spin)
          }
          if (b.source === 'Interactive') {
            uploadMask ??= silhouettes(gl, texture())
            uploadMask(time, clock.motion)
          }
          const score = flowScore(t, b.react ? audio : [0,0,0], key)
          if (uniforms.spin) {
            const rotation = .23*Math.sin(score[0])
            gl.uniform3f(uniforms.spin, Math.cos(rotation), Math.sin(rotation), .17*Math.sin(2*score[0]))
          }
          if (uniforms.drift) {
            uploadGrid ??= gridTable(gl, texture())
            uploadGrid(uniforms.drift, score)
          }
          // Prism lighting already includes the kick in the 3D pass.
          if (sculptures.has(key)) score[2] = 0
          gl.uniform4fv(uniforms.score, score)
          needsBlend = !ungraded || fade !== undefined
        } else if (
          !isPattern(b.source) &&
          plainQuad(s)
        ) {
          // One hardware video upload for every surface sharing this clip.
          const atlas = contourMap(s, b)
          const map = atlas && get(atlas)
          if (map) {
            used.add(map)
            motion = motionFor(scene, b, used)
          }
          if (map && !map.complete) {
            ready = false
            continue
          }
          const movie = !b.beats && !b.contour && movies.get(b.source)
          const el = movie?.frames ? movie : map?.naturalWidth ? map : playback(b, t, time, used, clock)
          const linked = el === map && scene.wallPulse
          if (el !== map) motion = null
          if (el === map) gl.uniform1f(traceTime, linked ? (pulseEnabled ? -2 : .3) : (t % 20) / 20)
          if (!el.tile && (!(el.videoWidth || el.naturalWidth) || el.readyState < 2)) continue
          const [x, y, w, h] = fit(el, b, linked ? 0 : loopPulse(b, level, p))
          if (linked) {
            details = detailsFor(scene,b,used)
            if (details) detailRect = [x,y,w,h]
          }
          gl.uniform4f(crop, W / w, H / h, -x / w, -y / h)
          if (el.tile) {
            needsBlend = !(
              !b.react &&
              (b.opacity ?? 1) === 1 &&
              brightness >= 1 &&
              (!b.blend || b.blend === 'Normal') &&
              !s.left &&
              !s.right &&
              !s.top &&
              !s.bottom
            )
            const [u, v, tw, th] = el.tile
            // Half-texel inset prevents neighboring frames bleeding into edges.
            gl.uniform4f(
              tile,
              (tw - 1) / el.sheetWidth,
              (th - 1) / el.sheetHeight,
              (u + 0.5) / el.sheetWidth,
              (v + 0.5) / el.sheetHeight,
            )
          }
          el.texture ??= texture()
          gl.bindTexture(gl.TEXTURE_2D, el.texture)
          if (el === movie) {
            const index = Math.floor(t * 30) % 360
            if (el.uploaded !== index) {
              gl.compressedTexImage2D(gl.TEXTURE_2D, 0, astc.COMPRESSED_RGBA_ASTC_8x8_KHR, W, H, 0,
                el.frames.subarray(index * frameBytes, (index + 1) * frameBytes))
              el.uploaded = index
            }
          } else if (b.source === 'Studio feed' || el.uploaded !== (el.currentTime ?? 0)) {
            // JPEG sheets have no alpha. Pack two bytes per pixel on Cast.
            if (el.tile)
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, el)
            else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el)
            el.uploaded = el.currentTime ?? 0
          }
        } else if (takeover) {
          gl.bindTexture(gl.TEXTURE_2D, showTexture)
          paint(p, s, b, t, time, used, clock, level)
        } else if (tex) {
          gl.bindTexture(gl.TEXTURE_2D, tex)
          // Keep painter order. Adjacent quads with identical uniforms can
          // share one draw because their vertices are already contiguous.
          while (i + 1 < p.surfaces.length) {
            const next = p.surfaces[i + 1],
              layer = scene.layers[next.id]
            if (
              generated.get(next) !== tex ||
              raw.routes?.length || layer.routes?.length ||
              s.correction !== next.correction ||
              s.edgeGamma !== next.edgeGamma ||
              (b.opacity ?? 1) !== (layer.opacity ?? 1) ||
              !!b.react !== !!layer.react ||
              (b.blend ?? 'Normal') !== (layer.blend ?? 'Normal') ||
              (s.left || 0) !== (next.left || 0) ||
              (s.top || 0) !== (next.top || 0) ||
              (s.right || 0) !== (next.right || 0) ||
              (s.bottom || 0) !== (next.bottom || 0)
            )
              break
            count += ranges.get(next).count
            i++
          }
        } else if (receiver && slot < (deck + 1) * 12 && isPattern(b.source)) {
          const layer = layers[slot] ?? (layers[slot] = { texture: texture() })
          slot++
          gl.bindTexture(gl.TEXTURE_2D, layer.texture)
          const key = JSON.stringify([
            s.id,
            s.name,
            s.shape,
            s.mask,
            s.cut,
            s.round,
            b.source,
            b.color,
            b.speed,
            b.until,
            b.scan,
            b.span && s.points,
            start,
            p.bpm,
          ])
          const animated = b.source !== 'Grid' && b.source !== 'Solid'
          if (key !== layer.key || (animated && (!editing || Math.abs(time - layer.time) >= 125))) {
            paint(p, s, b, t, time, used, clock, level)
            layer.key = key
            layer.time = time
          }
        } else {
          gl.bindTexture(gl.TEXTURE_2D, scratch)
          if (!paintAccent(s, b, t, time, clock, level)) paint(p, s, b, t, time, used, clock, level)
        }
        const reactiveMedia = b.react && (b[relayCanvas] || !isPattern(b.source))
        gl.uniform1f(bass, reactiveMedia && !(scene.wallPulse && b.contour) ? level : 0)
        gl.uniform1f(
          opacity,
          (b.opacity ?? 1) *
            (b.react && !reactiveMedia && b.source !== 'Interactive' && !flowNames.includes(b.source) && !festive.includes(b.source) && !nyeNames.includes(b.source) && !b.target ? 0.25 + 0.75 * level : 1) *
          (blank ? 1 : Math.min(1, brightness)),
        )
        gl.uniform4f(edges, s.left || 0, s.top || 0, s.right || 0, s.bottom || 0)
        let channels = s.correction || neutral
        if (!pulseEnabled && scene.wallPulse && contourMap(s,b)) {
          // Minimal receiver fallback keeps the original white trace and
          // sweeps tint from surface to surface using their actual centers.
          const x = s.points.reduce((sum, point) => sum + point[0], 0) / 4
          channels = [channels[0], channels[1] * .93617, channels[2] * .88, channels[3]]
          for (let i = 0; i < waves.length; i += 3) {
            const w = waves[i+2] * Math.max(0, 1 - Math.abs(x-waves[i])/.25)
            for (let k = 0; k < 3; k++)
              channels[k] *= 1 - w + w * (.5 + .5*Math.cos(waves[i+1]-k*2.094))**2
          }
        }
        gl.uniform4fv(correction, channels)
        gl.uniform1f(edgeGamma, s.edgeGamma || 1)
        gl.uniform1i(multiply, b.blend === 'Multiply' ? 1 : 0)
        if (blending !== needsBlend) {
          if (needsBlend) gl.enable(gl.BLEND)
          else gl.disable(gl.BLEND)
          blending = needsBlend
        }
        const src = b.blend === 'Multiply' ? gl.DST_COLOR : gl.SRC_ALPHA
        const dst = b.blend === 'Add' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA
        if (fade !== undefined) {
          gl.blendColor(0, 0, 0, fade)
          gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA)
        } else if (fb) gl.blendFuncSeparate(src, dst, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        else gl.blendFunc(src, dst)
        if (motion) {
          drawMotion ??= movingMesh(gl, mesh)
          drawMotion(s, motion, t)
          movingCount++
        } else gl.drawArrays(gl.TRIANGLES, range.start, count)
        if (details) {
          drawDetails(s,details,t,detailRect)
          movingCount++
        }
      }
    if (frontFirst) gl.disable(gl.DEPTH_TEST)
    if (!blending) gl.enable(gl.BLEND)
    return ready
  }
}

// Four 200 ms frames from FG-A's santa-dancing-1.gif, packed for clocked playback.
let santa
function christmas(c, source, t, energy, ink) {
  const tau = 2 * Math.PI
  const phase = ((t % 8) / 8) * tau
  const palette = ['#ff174b', '#fff5cf', '#00e597', ink]
  c.translate(640, 360)
  if (source === 'Candy Spiral') {
    // Shared curved boundaries keep the ribbons continuous out to the corners.
    c.rotate(phase)
    for (let i = 0; i < 16; i++) {
      c.rotate(tau / 16)
      c.beginPath()
      for (let j = 0; j <= 80; j++) {
        const r = Math.min(j, 80 - j) * 20
        const a = r * (.0024 + .0007 * Math.sin(phase * 2) + .001 * energy)
          + (j > 40 ? tau / 16 + .002 : 0)
        c.lineTo(r * Math.cos(a), r * Math.sin(a))
        if (j === 40) c.lineTo(r * Math.cos(a + tau / 16 + .002), r * Math.sin(a + tau / 16 + .002))
      }
      c.fillStyle = palette[i % 4]
      c.fill()
    }
  } else if (source === 'Santa Shuffle') {
    // Marquee arches behind three dancers.
    for (let i = 0; i < 15; i++) {
      c.strokeStyle = palette[i % 4]
      c.lineWidth = 9 + 9 * energy
      c.globalAlpha = .35 + .3 * Math.cos(phase * 10 - i)
      c.beginPath()
      c.arc(0, 200, 60 + i * 59, 0, tau)
      c.stroke()
    }
    c.globalAlpha = 1
    if (!santa) {
      santa = new Image()
      santa.src = '/santa.png'
    }
    if (!santa.naturalWidth) return
    c.imageSmoothingEnabled = false
    for (let i = -1; i <= 1; i++) {
      const size = (i ? 430 : 610) + 60 * energy
      const frame = (Math.floor((t % 8) * 5) + (i ? 2 : 0)) % 4
      const hop = 36 * Math.sin(phase * 5 + i) ** 2
      c.drawImage(santa, frame * 100, 0, 100, 100, i * 405 - size / 2, 340 - size - hop, size, size)
    }
  } else {
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, 740)
    glow.addColorStop(0, '#7827d6')
    glow.addColorStop(.55, '#08288c')
    glow.addColorStop(1, '#030522')
    c.fillStyle = glow
    c.fillRect(-640, -360, W, H)
    c.lineCap = 'round'
    for (let i = -1; i <= 1; i++) {
      c.save()
      c.translate(i * 490, 0)
      c.rotate((i ? -1 : 1) * phase)
      for (let j = 0; j < 6; j++) {
        c.rotate(tau / 6)
        c.beginPath()
        c.moveTo(0, 0)
        const radius = (i ? 164 : 276) * (1 + energy * .16 + .06 * Math.sin(phase * 4))
        c.lineTo(0, radius)
        for (const side of [-1, 1])
          for (let k = 1; k <= 3; k++) {
            const y = radius * k / 4
            const branch = radius * (.37 - .06 * k)
            c.moveTo(0, y)
            c.lineTo(side * branch, y + branch)
          }
        c.lineWidth = 22
        c.strokeStyle = i ? ink : '#05c8ff'
        c.stroke()
        c.lineWidth = 7
        c.strokeStyle = '#efffff'
        c.stroke()
      }
      c.restore()
    }
  }
  // Wrap fully outside the frame, including the tips of each sparkle.
  for (let i = 0; i < 100; i++) {
    const x = (i * 497 % 1280) - 640 + 22 * Math.sin(phase + i)
    const y = (i * 173 + phase / tau * 800 * (1 + i % 3)) % 800 - 400
    const r = (4 + 3 * Math.sin(phase * 5 + i)) * (1 + energy)
    c.fillStyle = i % 3 ? '#ffffff' : '#ffdb46'
    c.fillRect(x - r, y - r / 4, 2 * r, r / 2)
    c.fillRect(x - r / 4, y - r, r / 2, 2 * r)
  }
}
