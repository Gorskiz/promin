// All movement is a function of one eight-second turn. Audio can change shape
// and brightness, but never advances a clock or carries state across frames.
export const nyeNames = [
  'Midnight Bloom',
  'Acid Cathedral',
  'Liquid Chrome',
  'Laser Horizon',
  'Iris Engine',
]

const tau = 2 * Math.PI
const { sin, cos } = Math
const fract = x => x - Math.floor(x)
const seed = i => fract(43758.5453 * sin(i * 12.9898 + 4.1414))

function surface(width, height = width, options) {
  if (typeof document === 'undefined')
    return new OffscreenCanvas(width, height).getContext('2d', {willReadFrequently:true})
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.getContext('2d', options)
}

function ramp(gradient, colors) {
  colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color))
  return gradient
}

function circle(c, r, color, x = 0, y = 0) {
  c.beginPath()
  c.arc(x, y, r, 0, tau)
  c.fillStyle = color
  c.fill()
}

function stroke(c, width, color) {
  c.lineWidth = width
  c.strokeStyle = color
  c.stroke()
}

// Scale small cached light sprites instead of rasterizing a full gradient
// for every flash. Bound the cache as the studio colour picker changes.
const lights = new Map()
function glow(c, x, y, r, color, opacity) {
  if (!lights.has(color)) {
    if (lights.size >= 16) lights.delete(lights.keys().next().value)
    const sprite = surface(128)
    sprite.fillStyle = ramp(sprite.createRadialGradient(64, 64, 0, 64, 64, 64), [color, 'transparent'])
    sprite.fillRect(0, 0, 128, 128)
    lights.set(color, sprite.canvas)
  }
  c.globalAlpha = opacity
  c.drawImage(lights.get(color), x - r, y - r, 2 * r, 2 * r)
  c.globalAlpha = 1
}

function flare(c, x, y, r) {
  c.fillStyle = '#fffbe3'
  c.beginPath()
  c.moveTo(x - r * 1.5, y)
  for (let i = 0; i < 4; i++) {
    const s = i < 2 ? -1 : 1
    const h = i % 2 ? -s : s
    c.quadraticCurveTo(x + h * r * .08, y + s * r * .08,
      x + (i % 2 ? h * r * 1.5 : 0), y + (i % 2 ? 0 : s * r))
  }
  c.fill()
}

const stars = Array.from({ length: 220 }, (_, i) => [
  seed(i) * 1280 - 640, seed(i + 300) * 720 - 360, seed(i + 600),
])

function starfield(c, a) {
  c.fillStyle = '#fff'
  for (const [x, y, k] of stars) {
    const r = 1.6 + 1.4 * cos(4 * a + 32 * k)
    if (k > .93) flare(c, x, y, r * 2.7)
    else c.fillRect(x, y, r, r)
  }
}

// A shell has three speeds. Sample the same ballistic curve at earlier
// instants to leave tapering streaks without a feedback buffer.
const sparks = Array.from({ length: 3 }, (_, band) =>
  Array.from({ length: 44 }, (_, i) => {
    const angle = (i + band * .33 + .35 * seed(i)) * tau / 44
    const speed = (.54 + .2 * band) * (.8 + .3 * seed(i + band * 44))
    return [cos(angle) * speed, sin(angle) * speed, seed(i + 42)]
  }),
)
const sparseSparks = sparks.map((band, i) => band.filter((_, j) => (i + j) % 2))

function bloom(c, a, e, ink) {
  const particles = c.canvas.width <= 640 ? sparseSparks : sparks
  c.globalCompositeOperation = 'lighter'
  glow(c, 0, 80, 700, '#5b00ff', .42)
  starfield(c, a)
  const colors = ['#ff005a', '#00dfff', '#ff8e00', '#ac11ff', ink, '#ff00ab']
  // Stagger peripheral blooms around a double-size downbeat at midnight.
  for (let i = 0; i < 15; i++) {
    const age = fract(a / tau + .066 - i / 15) * 3.4
    if (age >= 1) continue
    const side = i % 3 !== 0
    const radius = (side ? 260 : 425) * (1 + .17 * e)
    const x = side ? (i % 3 === 1 ? -1 : 1) * (310 + 230 * seed(i)) : 85 * sin(i)
    const y = side ? seed(120 + i) * 390 - 236 : -64
    const color = colors[i % 6]
    const fade = Math.min(1, 7 * age) * (1 - age * age)
    const reach = radius * (1 - (1 - age) ** 4)
    c.save()
    c.translate(x, y)
    glow(c, 0, 0, radius * 1.4, color, fade * .75)
    glow(c, 0, 0, radius * .42, '#ff7326', fade * (1 - age))
    for (let band = 0; band < 3; band++) {
      const hue = band === 1 ? '#ffb833' : color
      c.beginPath()
      for (const [u, v, k] of particles[band]) {
        const tail = Math.max(0, age - .12 - .2 * k)
        const d = radius * (1 - (1 - tail) ** 4)
        c.moveTo(u * d, v * d + 308 * tail * tail)
        c.quadraticCurveTo(u * reach, v * reach + 308 * tail * age, u * reach, v * reach + 308 * age * age)
      }
      c.globalAlpha = fade * .2
      stroke(c, 12 + e * 4, hue)
      c.globalAlpha = fade
      stroke(c, 4 + e * 2, hue)
      stroke(c, 1, '#ffdcac')
      c.fillStyle = '#fff4df'
      for (const [u, v, k] of particles[band]) {
        const dx = u * reach, dy = v * reach + 308 * age * age
        const r = 3 + 2.6 * cos(38 * age + k * 33)
        if (k < .18) flare(c, dx, dy, r * 2.8)
        else c.fillRect(dx - r / 2, dy - r / 2, r, r)
      }
    }
    c.globalAlpha = fade * (1 - age)
    flare(c, 0, 0, (1 - age) * 85)
    c.restore()
  }
  // Spinning foil crosses the wrap point outside the projected area.
  for (let i = 0; i < 126; i++) {
    const x = (i * 709 % 1390) - 695 + 44 * cos(a * 2 + i)
    const y = fract(i * .618 + (1 + i % 3) * a / tau) * 780 - 390
    const dx = 9 * sin(5 * a + i), dy = 9 * cos(5 * a + i)
    c.beginPath()
    c.moveTo(x - dx, y - dy)
    c.lineTo(x + dx, y + dy)
    stroke(c, 1 + 6 * sin(7 * a + i) ** 2, colors[i % 6])
  }
}

// A single stained-glass rosette is instanced at different depths. Its open
// centre frames the next copy. The outermost and innermost copies fade away.
let rose
function stainedGlass() {
  const c = surface(1280)
  c.translate(640, 640)
  const glass = ramp(c.createLinearGradient(0, 205, 0, 622),
    ['#1b0064', '#6702fe', '#ff0777', '#ff7233', '#dcff34'])
  const cut = ramp(c.createLinearGradient(0, 255, 0, 550),
    ['#ffefab', '#ff1ed6', '#4a10ff', '#120636'])
  c.lineJoin = 'round'
  for (let i = 0; i < 12; i++) {
    c.rotate(tau / 12)
    c.beginPath()
    c.moveTo(0, 206)
    c.bezierCurveTo(-72, 251, -141, 323, 0, 626)
    c.bezierCurveTo(141, 323, 72, 251, 0, 206)
    c.fillStyle = glass
    c.fill()
    stroke(c, 14, '#1a0359')
    stroke(c, 5, '#7affff')
    c.beginPath()
    c.moveTo(0, 241)
    c.bezierCurveTo(-54, 316, -96, 337, 0, 561)
    c.bezierCurveTo(96, 337, 54, 316, 0, 241)
    c.fillStyle = cut
    c.fill()
    stroke(c, 4, '#fff6bb')
    for (let j = 0; j < 6; j++) {
      c.beginPath()
      c.moveTo(0, 279 + j * 12)
      c.lineTo(-48 + j * 8, 356)
      c.lineTo(0, 521 - j * 28)
      c.lineTo(48 - j * 8, 356)
      c.closePath()
      stroke(c, j % 2 ? 4 : 7, ['#100642', '#38ffe2', '#240748', '#f9ff4a', '#ff038d', '#fff'][j])
    }
    for (let j = 0; j < 8; j++) {
      circle(c, 3 - j * .23, '#fff', 0, 559 + 7 * j)
      circle(c, 3 - j * .23, '#fff', 0, 218 + 7 * j)
    }
    c.save()
    c.rotate(tau / 24)
    c.beginPath()
    c.moveTo(0, 336)
    c.quadraticCurveTo(-12, 416, -81, 490)
    c.quadraticCurveTo(0, 468, 0, 596)
    c.quadraticCurveTo(0, 468, 81, 490)
    c.quadraticCurveTo(12, 416, 0, 336)
    c.fillStyle = '#180341'
    c.fill()
    stroke(c, 6, '#adff15')
    circle(c, 28, '#ff1c98', 0, 461)
    circle(c, 19, '#490384', 0, 461)
    flare(c, 0, 461, 20)
    c.restore()
  }
  return c.canvas
}

function cathedral(c, a, e, ink) {
  if (!rose) rose = stainedGlass()
  glow(c, 0, 0, 730, ink, .34)
  c.rotate(.24 * sin(a))
  for (let i = 0; i < 9; i++) {
    const z = i + fract(2 * a / tau)
    const r = 24 * 1.74 ** z * (1 + e * .14)
    c.save()
    c.rotate(z * .24 + sin(a * 2 - z * .9) * .26)
    c.globalAlpha = Math.min(1, z / 2, 9 - z)
    c.drawImage(rose, -r, -r, 2 * r, 2 * r)
    c.restore()
  }
  glow(c, 0, 0, 66 + 56 * e, ink, .82)
  flare(c, 0, 0, 22 + 8 * cos(8 * a))
}

// Cross-modulate two wave fields, then look up a reflective colour ramp.
// Keep the inner loop to integer indexing and arithmetic, with a small
// reusable raster that the canvas scaler can interpolate for projection.
const palettes = new Map()
function chromePalette(ink) {
  if (palettes.has(ink)) return palettes.get(ink)
  const strip = surface(4096, 1)
  const gradient = strip.createLinearGradient(0, 0, 4096, 0)
  for (const [pos, color] of [
    [0, '#080322'], [.08, '#270067'], [.14, '#692aff'], [.18, ink],
    [.23, '#74ffff'], [.25, '#faffff'], [.28, '#164faa'], [.36, '#030422'],
    [.385, '#902fff'], [.39, '#fffced'], [.41, '#ff8305'], [.46, '#ff006e'],
    [.56, '#36065e'], [.62, '#070520'], [.68, '#007577'], [.72, '#21ffd8'],
    [.75, '#ffeefe'], [.77, '#923fff'], [.82, '#1b026f'], [.86, '#ff35ca'],
    [.88, '#ffef7c'], [.9, '#ff5f54'], [.95, '#7c006a'], [1, '#080322'],
  ]) gradient.addColorStop(pos, color)
  strip.fillStyle = gradient
  strip.fillRect(0, 0, 4096, 1)
  const palette = new Uint32Array(strip.getImageData(0, 0, 4096, 1).data.buffer)
  if (palettes.size >= 8) palettes.delete(palettes.keys().next().value)
  palettes.set(ink, palette)
  return palette
}

let metal
function chromeMap() {
  const ctx = surface(512, 288)
  const frame = ctx.createImageData(512, 288)
  return {
    ctx, frame, pixels: new Uint32Array(frame.data.buffer),
    wave: Int16Array.from({length: 4096}, (_, i) => 1024 * sin(i * tau / 4096)),
  }
}

function chrome(c, a, e, ink) {
  if (!metal) metal = chromeMap()
  const { ctx, frame, pixels, wave } = metal
  const palette = chromePalette(ink)
  const p = Math.round(a * 4096 / tau) & 4095
  const warp = .86 + e * .28 + .13 * cos(2 * a)
  let index = 0
  for (let y = 0; y < 288; y++) {
    const row = wave[(y * 15 + p) & 4095]
    for (let x = 0; x < 512; x++) {
      const u = 11 * x + row + wave[(x * 6 - y * 13 + p) & 4095]
      const v = 14 * y + wave[(x * 12 - p) & 4095] + wave[(u - y * 4 + p) & 4095]
      const m = wave[(8192 + u + warp * wave[(v + p) & 4095] - p) & 4095]
      const n = wave[(4096 + v + warp * wave[(u - p) & 4095] + p) & 4095]
      pixels[index++] = palette[(4096 + p + m + n + wave[(u + v + n - m) & 4095] * .55) & 4095]
    }
  }
  ctx.putImageData(frame, 0, 0)
  c.drawImage(ctx.canvas, -640, -360, 1280, 720)
}

const heights = [new Float32Array(49), new Float32Array(49)]
function horizon(c, a, e, ink) {
  const sky = ramp(c.createLinearGradient(0, -360, 0, 64),
    ['#050523', '#250263', '#a107a0', '#ff286e', '#ff9323'])
  c.fillStyle = sky
  c.fillRect(-640, -360, 1280, 424)
  starfield(c, a)
  const r = 155 + 13 * cos(2 * a) + 18 * e
  c.save()
  c.translate(0, 48 - r * .8)
  c.globalCompositeOperation = 'lighter'
  glow(c, 0, 0, r * 1.82, '#ff6327', .8)
  c.globalCompositeOperation = 'source-over'
  circle(c, r, ramp(c.createLinearGradient(0, -r, 0, r),
    ['#fffabd', '#ffde0e', '#ff5900', '#ff0883']))
  c.clip()
  c.fillStyle = '#62067d'
  for (let i = 0; i < 12; i++) {
    const j = i + fract(a * 2 / tau)
    c.fillRect(-r, r * (j / 9 - .25), r * 2, j * 1.25)
  }
  c.restore()

  // Two banks of scanning fans, reflected in a wireframe valley.
  c.globalCompositeOperation = 'lighter'
  for (const side of [-1, 1]) {
    const x = side * 245
    const color = side < 0 ? '#00fee4' : ink
    glow(c, x, 48, 275, color, .45)
    for (let i = 0; i < 10; i++) {
      const theta = .75 + .09 * i + .38 * cos(a * 2 + i * .08)
      const dx = side * 900 * cos(theta), dy = -900 * sin(theta)
      c.beginPath()
      c.moveTo(x, 48)
      c.lineTo(x + dx, 48 + dy)
      c.globalAlpha = .14 + .1 * e
      stroke(c, 15, color)
      c.globalAlpha = .88
      stroke(c, 3 + 2 * e, color)
      c.globalAlpha = 1
    }
  }
  c.globalCompositeOperation = 'source-over'
  // Project rows from far to near. Each opaque fill hides the mesh behind
  // the ridge. The last row is entirely below frame at its wrap point.
  const grid = ramp(c.createLinearGradient(-640, 0, 640, 0),
    ['#7840ff', '#12fcff', '#ff4ad7', '#fffd7b', '#ff4ad7', '#12fcff', '#7840ff'])
  const floor = ramp(c.createLinearGradient(0, -100, 0, 390),
    ['#0b1258', '#230757', '#0c053a', '#030217'])
  c.fillStyle = floor
  c.fillRect(-640, 48, 1280, 312)
  const rows = c.canvas.width <= 640 ? 20 : 30
  const offset = fract((rows === 20 ? 11 : 16) * a / tau)
  let previousStep = 28
  for (let i = 0; i <= rows; i++) {
    const z = i === 0 ? 0 : (i - 1 + offset) / rows
    const scale = z * z
    const step = 28 + 139 * scale
    const row = heights[i % 2], prev = heights[1 - i % 2]
    const columns = Math.ceil(640 / previousStep)
    const base = 48 + scale * 430
    for (let j = -columns; j <= columns; j++) {
      const x = j * step
      const ridge = Math.max(0, Math.min(1, (Math.abs(x) - 140) / 350))
      const height = ridge * (1 - z) * (136 + 52 * sin(j * .82 + z * 11 + a * 2)
        + 43 * cos(j * .37 - z * 18 + a) + 30 * sin(j * 2.5 + z * 8))
      row[j + 24] = base - height * (1 + e * .35)
    }
    // Fill only the peaks above the valley floor, not the whole foreground.
    c.beginPath()
    c.moveTo(-columns * step, base)
    for (let j = -columns; j <= columns; j++) c.lineTo(j * step, row[j + 24])
    c.lineTo(columns * step, base)
    c.fill()
    c.beginPath()
    for (let j = -columns; j <= columns; j++) {
      if (i) c.moveTo(j * previousStep, prev[j + 24])
      c.lineTo(j * step, row[j + 24])
      if (i && j > -columns) c.lineTo((j - 1) * step, row[j + 23])
    }
    stroke(c, 1.25 + z * 1.7, grid)
    previousStep = step
  }
}

// Cache the radial fibres and gold tick marks, then rotate the lens behind
// the eyelids. The outer rings and pupil oscillate independently.
let lens
function irisTexture() {
  // Small HDMI panels use a software canvas. Keep the cached lens in
  // CPU memory too, avoiding a GPU readback on every rotation.
  const c = surface(600, 600, {willReadFrequently:true})
  c.translate(300, 300)
  circle(c, 296, ramp(c.createRadialGradient(0, 0, 42, 0, 0, 295),
    ['#fe2b05', '#ffcb0f', '#f44100', '#ff0581', '#410165', '#080027']))
  c.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 680; i++) {
    c.rotate(tau / 680)
    const k = seed(i)
    c.beginPath()
    c.moveTo(0, 58 + k * 45)
    c.bezierCurveTo(33, 150, -39 * k, 169, 0, 205 + seed(i + 23) * 69)
    stroke(c, 1 + 2 * k, ['#7c1f00', '#ff3f13', '#450059', '#ff951c'][i % 4])
    if (i % 4 === 0) {
      c.beginPath()
      c.moveTo(0, 254)
      c.lineTo(0, i % 20 ? 270 : 285)
      stroke(c, 3, '#ffdd5c')
    }
  }
  return c.canvas
}

function iris(c, a, e, ink) {
  if (!lens) lens = irisTexture()
  const colors = ['#ff5423', '#ff1282', '#8b13ff', '#3626f4', ink, '#1affde', '#ffb72e']
  c.lineJoin = 'round'
  const open = .88 + .13 * cos(2 * a) + e * .16
  for (let j = 27; j >= 0; j--) {
    const w = 403 + 26 * j + 13 * sin(3 * a + .37 * j)
    const h = 224 * open + 22 * j + 10 * sin(j * .64 + a * 2)
    const bend = 51 * sin(a * 2 - j * .32)
    c.beginPath()
    c.moveTo(-w, 0)
    for (const side of [1, -1]) {
      c.bezierCurveTo(-side * w * .54, -side * (h + bend), -side * w * .35, -side * h, 0, -side * h)
      c.bezierCurveTo(side * w * .35, -side * h, side * w * .54, side * (bend - h), side * w, 0)
    }
    if (!j) {
      c.fillStyle = ramp(c.createLinearGradient(0, -h, 0, h),
        ['#8401bf', '#ff498a', '#ffeba6', '#ff498a', '#8401bf'])
      c.fill()
      stroke(c, 16, '#ffbb42')
      c.clip()
    } else {
      stroke(c, 10 + 9 * sin(j * .61 - a * 4), colors[j % colors.length])
    }
  }
  c.translate(68 * sin(a), 17 * cos(3 * a))
  c.rotate(-a)
  c.drawImage(lens, -251, -251, 502, 502)
  const pupil = 72 + 13 * sin(4 * a) + 38 * e
  circle(c, pupil + 5, '#fff2b2')
  circle(c, pupil, '#08001e')
  c.rotate(a)
  flare(c, 49, -48, 35 + 9 * cos(4 * a))
  circle(c, 6, '#fff6d6', 19, -25)
}

const scenes = [bloom, cathedral, chrome, horizon, iris]

export function drawNYE(c, source, t, energy = 0, ink = '#82b0ff') {
  const scene = scenes[nyeNames.indexOf(source)]
  if (!scene) return
  c.save()
  c.fillStyle = '#05021b'
  c.fillRect(0, 0, 1280, 720)
  c.translate(640, 360)
  scene(c, fract(t / 8) * tau, energy, ink)
  c.restore()
}

// The kiosk uses this same module as a worker for the relay's small
// animated accent. Pass only a clock, scalar energy and the tile size.
if (typeof DedicatedWorkerGlobalScope !== 'undefined' && self instanceof DedicatedWorkerGlobalScope) {
  let brush
  self.onmessage = ({data:{source, t, level, color, width, height}}) => {
    if (brush?.canvas.width !== width || brush.canvas.height !== height) {
      brush = surface(width, height)
      brush.scale(width/1280, height/720)
    }
    drawNYE(brush, source, t, level, color)
    const pixels = brush.getImageData(0,0,width,height).data
    self.postMessage({source,t,width,height,pixels}, [pixels.buffer])
  }
}
