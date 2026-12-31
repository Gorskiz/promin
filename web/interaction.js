export const cols = 80,
  rows = 45
export const modes = ['Particles', 'Ripple water', 'Dancer trails', 'Avoidance', 'Hand geometry']
export const partyModes = ['Signal weave', 'Phase echo',
  'Aqua prism', 'Velvet eclipse', 'Acid stencil', 'Chrome ghost', 'Dream relay']
modes.push(...partyModes)

const history = new WeakMap()
const tau = Math.PI * 2
const px = (n) => n * 16 + 8
const xOf = (i) => px(i % cols)
const yOf = (i) => px(Math.floor(i / cols))
const ink = (hue, light = 64) => 'hsl(' + hue + ',95%,' + light + '%)'

function decode(data, time) {
  const body = new Uint8Array(rows * cols)
  const cells = [],
    moving = []
  for (let i = 0; i < body.length; i++) {
    const bits = data[8 + (i >> 3)] >> ((i % 8) * 2)
    if (!(bits & 1)) continue
    body[i] = 1
    cells.push(i)
    if (bits & 2) moving.push(i)
  }
  return {
    time,
    id: data[1],
    x: px(data[2]),
    y: px(data[3]),
    hands: data.slice(4, 8).map(px),
    body,
    cells,
    moving,
  }
}

function particles(c, frames, time, bass) {
  c.lineCap = 'round'
  for (const f of frames) {
    const age = (time - f.time) / 1000
    const moving = f.moving.length > 0
    const points = moving ? f.moving : f.cells
    const count = Math.min(moving ? 96 : 16, points.length)
    if (!count || age > 1) continue
    c.strokeStyle = ink(170 + f.id * 7, 82 - 35 * age)
    c.globalAlpha = (1 - age) ** 2 * (moving ? 1 : 0.48)
    c.lineWidth = 5 - 3 * age + 5 * bass
    c.beginPath()
    for (let n = 0; n < count; n++) {
      const i = points[(Math.floor((n * points.length) / count) + f.id * 7) % points.length]
      const theta = i * 2.4 + f.id
      const speed = (moving ? 310 : 75) * (0.7 + 0.3 * Math.sin(i))
      const vx = f.vx + speed * Math.cos(theta),
        vy = f.vy + speed * Math.sin(theta) - 85
      const x = xOf(i) + vx * age,
        y = yOf(i) + vy * age + 100 * age ** 2
      c.moveTo(x, y)
      c.lineTo(x + vx * 0.026, y + vy * 0.026)
    }
    c.stroke()
  }
}

// Sample concentric wave fronts on a mesh of horizontal water lines.
function water(c, frames, time, bass) {
  const drops = []
  for (const f of frames) {
    if (!f.moving.length || drops.length >= 7 || time - f.time >= 1200) continue
    const i = f.moving[(f.id * 83) % f.moving.length]
    const age = (time - f.time) / 1200
    drops.push({ x: xOf(i), y: yOf(i), r: age * 470, a: 31 * (1 - age) })
  }
  c.lineWidth = 2.6 + 3 * bass
  for (let y = 5; y < 720; y += 13) {
    c.strokeStyle = ink(177 + y * 0.07, 35 + 15 * Math.cos(y / 160))
    c.beginPath()
    for (let x = 0; x <= 1280; x += 10) {
      let dy = (5 + 12 * bass) * Math.sin(x / 100 + y / 70 + time / 700)
      for (const d of drops) {
        const distance = Math.sqrt((x - d.x) ** 2 + (y - d.y) ** 2) - d.r
        if (Math.abs(distance) < 90)
          dy += d.a * Math.cos(distance / 17) * (1 - Math.abs(distance) / 90)
      }
      c.lineTo(x, y + dy)
    }
    c.stroke()
  }
}

function trails(c, frames, time, bass) {
  c.lineCap = 'round'
  for (let n = frames.length - 1; n >= 0; n--) {
    if (n % 2) continue
    const f = frames[n],
      age = (time - f.time) / 1200
    c.globalAlpha = 0.88 * (1 - age) ** 2
    c.lineWidth = 15 - 8 * age + 9 * bass
    c.strokeStyle = ink(time / 14 + age * 350, n ? 54 : 78)
    c.beginPath()
    for (let j = 0; j < f.cells.length; j++) {
      const i = f.cells[j],
        y = yOf(i)
      while (f.cells[j + 1] === f.cells[j] + 1 && f.cells[j + 1] % cols) j++
      const dx = (80 * age + 26 * bass) * Math.sin(y / 90 + time / 480)
      c.moveTo(xOf(i) + dx - 1, y)
      c.lineTo(xOf(f.cells[j]) + dx + 1, y)
    }
    c.stroke()
  }
}

// Displace the flowing field toward the nearest clear space around each silhouette.
function avoidance(c, f, time, bass) {
  const directions = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]
  c.lineCap = 'round'
  c.lineWidth = 4 + 4 * bass
  for (let y = 0; y < rows; y++) {
    c.strokeStyle = ink(160 + y * 2 + time / 80)
    c.beginPath()
    for (let x = 0; x < cols; x++) {
      const u = (x + time / 280 + Math.sin(y / 5)) % cols
      const v = y + 0.42 * Math.sin(u / 8 + time / 600)
      const col = Math.floor(u)
      let dx = 0,
        dy = 0
      if (f.body[y * cols + col]) {
        let best = Infinity
        for (const [a, b] of directions) {
          for (let r = 1; r < best; r++) {
            const xx = col + a * r,
              yy = y + b * r
            if (xx < 0 || xx >= cols || yy < 0 || yy >= rows) break
            if (f.body[yy * cols + xx]) continue
            const length = r * (a && b ? Math.SQRT2 : 1)
            if (length < best) {
              best = length
              dx = a * (r + 0.5)
              dy = b * (r + 0.5)
            }
            break
          }
        }
        if (!dx && !dy) continue
      }
      const x0 = (u + dx) * 16,
        y0 = px(v + dy)
      c.moveTo(x0, y0)
      c.lineTo(x0 + 4 + dx * 0.9, y0 + dy * 0.9)
    }
    c.stroke()
  }
}

function geometry(c, frame, time, bass) {
  if (!frame.cells.length) return
  const [lx, ly, rx, ry] = frame.hands
  const reach = Math.max(55, Math.hypot(rx - lx, ry - ly) / 2)
  const lift = Math.max(0, frame.y - (ly + ry) / 2)
  c.translate((lx + rx) / 2, (ly + ry) / 2)
  c.rotate(Math.atan2(ry - ly, rx - lx))
  c.lineWidth = 3 + 3 * bass
  for (let i = 0; i < 16; i++) {
    const phase = i / 16
    c.strokeStyle = ink(175 + phase * 125 + lift * 0.4, 78 - phase * 38)
    c.beginPath()
    for (let j = 0; j < 8; j++) {
      const a = (j * tau) / 8 + phase * (lift / 95 + Math.sin(time / 850))
      const r = reach * (1 - phase * 0.92) * (1 + .22 * bass)
      c.lineTo(r * Math.cos(a), r * Math.sin(a) * (0.35 + lift / 400))
    }
    c.closePath()
    c.stroke()
  }
}

// Smooth the low-res mask along each scan line. Draw back to front so raised
// ridges hide the lines behind them, like a stacked oscilloscope trace.
function weave(c, frame, time, bass, high) {
  c.globalCompositeOperation = 'source-over'
  c.fillStyle = '#020408'
  const beam = (time / 48) % (rows + 8) - 4
  const depth = 35 + bass * 54
  const line = new Float32Array(cols + 4)
  for (let y = 0; y < rows; ++y) {
    const z = y * cols
    for (let x = 0; x < cols; x++) {
      const i = z + x
      line[x+2] = frame.body[i] * .6 + (frame.body[i-cols] || 0) * .2 + (frame.body[i+cols] || 0) * .2
    }
    const light = Math.max(0, 1 - Math.abs(beam - y) / 3)
    c.beginPath()
    c.moveTo(-8, px(y))
    let last = px(y)
    for (let x = 0; x < cols; ++x) {
      const h = (line[x] + 4*line[x+1] + 6*line[x+2] + 4*line[x+3] + line[x+4]) / 16
      const wave = Math.sin(x * .22 + y * .38 - time / 300)
      const next = px(y) - h * (depth + 14 * wave) + (2 + bass * 6) * wave
      c.quadraticCurveTo(px(x)-16, last, px(x)-8, (last+next)/2)
      last = next
    }
    c.lineTo(1290, last)
    c.lineWidth = 4.8 + 4 * light + high * 3
    c.strokeStyle = light > .6 ? '#eaffef' : `hsl(${154 + y * 1.3},95%,${46 + light*30 + bass*13}%)`
    c.stroke()
    // Cover only the overlapping band instead of repainting the entire frame.
    c.lineTo(1290, px(y) + 10)
    c.lineTo(-10, px(y) + 10)
    c.fill()
  }
}

// Three exposures at different times. The punch of the kick separates the
// channels, while a dancer's own motion controls the length of the afterimage.
function echo(c, frames, time, bass, high) {
  const spread = 9 + bass * 75
  const delay = ms => frames.find(f => time - f.time >= ms) || frames.at(-1)
  for (const [f, dx, color] of [
    [delay(360), -spread, '#fb2039'], [delay(155), spread, '#006aff'], [frames[0], 0, '#46f5c8'],
  ]) {
    c.fillStyle = color
    c.beginPath()
    for (let j = 0; j < f.cells.length; j++) {
      const i = f.cells[j], y = yOf(i)
      while (f.cells[j+1] === f.cells[j]+1 && f.cells[j+1] % cols) j++
      const offset = dx * (1 + .18 * Math.sin(time / 240 + y / 60))
      c.rect(xOf(i) - 8 + offset, y - 7, 16 * (f.cells[j]-i+1), 11 + 4*high)
    }
    c.fill()
  }
  // A thin moving timing strip keeps the frame alive between dancers.
  c.fillStyle = '#e1fff3'
  for (let i = 0; i < cols; ++i) {
    const h = 2 + (6 + bass * 38) * (.5 + .5 * Math.cos(i * .35 - time / 190))
    c.fillRect(px(i), 702 - h, i % 5 ? 2 : 5, h)
    c.fillRect(px(i), 18, i % 5 ? 2 : 5, h)
  }
}

export function drawInteraction(c, p, time, clock, level = 0, reactive = true, mode = p.interaction?.mode) {
  const data = clock?.motion
  if (
    !Array.isArray(data) ||
    data.length !== 8 + (rows * cols) / 8 ||
    data[0] !== 1 ||
    !data.every((n) => Number.isInteger(n) && n >= 0 && n <= 65535) ||
    data.slice(2, 8).some((n, i) => n >= (i % 2 ? rows : cols))
  ) {
    history.delete(c)
    return
  }
  let frames = history.get(c)
  // A disconnected receiver can continue drawing with the last clock object.
  if (frames?.[0].id === data[1] && time - frames[0].time >= 600) return
  if (!frames || time < frames[0].time || time - frames[0].time > 600 || frames[0].mode !== mode) {
    frames = []
    history.set(c, frames)
  }
  const last = frames[0]
  if (last?.id !== data[1]) {
    const frame = decode(data, time)
    const gain = last?.cells.length && frame.cells.length ? 400 / Math.max(40, time - last.time) : 0
    if (gain && mode === 'Hand geometry') {
      const smoothing = Math.exp((last.time - time) / 85)
      frame.hands = frame.hands.map((n, i) => n + smoothing * (last.hands[i] - n))
    }
    frame.vx = gain ? Math.max(-360, Math.min(360, gain * (frame.x - last.x))) : 0
    frame.vy = gain ? Math.max(-360, Math.min(360, gain * (frame.y - last.y))) : 0
    frame.mode = mode
    frames.unshift(frame)
    if (frames.length > 22) frames.pop()
  }
  while (frames.length > 1 && time - frames.at(-1).time > 1200) frames.pop()
  c.save()
  c.fillStyle = '#030611'
  c.fillRect(0, 0, 1280, 720)
  c.globalCompositeOperation = 'lighter'
  const bands = reactive && clock.bands
  const bass = reactive ? Math.min(1, Math.max(level, bands?.kick || 0, .35 * (bands?.bass || 0))) : 0
  const high = Math.max(bands?.hat || 0, bands?.high || 0)
  switch (mode) {
    case 'Aqua prism':
    case 'Velvet eclipse':
    case 'Acid stencil':
    case 'Chrome ghost':
    case 'Dream relay': {
      // Lightweight camera previews and fallback for non-quad surfaces.
      const palette = ['#18e5ff', '#fe805a', '#bdff00', '#a8cafa', '#feb1ee']
      const style = partyModes.indexOf(mode) - 2
      c.fillStyle = palette[style]
      for (let i=0; i<12; i++) {
        const y = (i*64+time*.06)%768
        c.fillRect(0, y, 1280, 2+5*bass)
      }
      for (const i of frames[0].cells) {
        const x = xOf(i), y = yOf(i)
        const shift = Math.sin(y*.021+time*.004)*(6+25*bass)
        const size = 9+6*bass+high
        if (style === 4) c.fillRect(x-90-shift, y, size, size)
        c.fillRect(x+(style===0 ? shift : 0), y, size, style===3 ? size*.6 : size)
      }
      break
    }
    case 'Signal weave':
      weave(c, frames[0], time, bass, high)
      break
    case 'Phase echo':
      echo(c, frames, time, bass, high)
      break
    case 'Ripple water':
      water(c, frames, time, bass)
      break
    case 'Dancer trails':
      trails(c, frames, time, bass)
      break
    case 'Avoidance':
      avoidance(c, frames[0], time, bass)
      break
    case 'Hand geometry':
      geometry(c, frames[0], time, bass)
      break
    default:
      particles(c, frames, time, bass)
  }
  c.restore()
}
