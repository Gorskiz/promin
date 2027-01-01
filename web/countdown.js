export const CELEBRATION_MS = 60_000

// Query the zone at the destination date. Using today's offset when arming
// during Atlantic daylight time would start the show an hour early.
export function nextHalifaxMidnight(nowMs = Date.now()) {
  const timeZone = 'America/Halifax'
  const year = Number(new Intl.DateTimeFormat('en', { timeZone, year: 'numeric' }).format(nowMs))
  const noon = Date.UTC(year + 1, 0, 1, 12)
  // UTC noon is the same calendar day in Halifax.
  const localHour = new Intl.DateTimeFormat('en', { timeZone, hour: 'numeric', hourCycle: 'h23' })
  return noon - Number(localHour.format(noon)) * 3600000
}

// One temporary quad per display. Omit output so every projector gets the
// whole frame, independent of the room's masks, assignments and empty space.
const screen = { id: 'midnight', points: [[0, 0], [1, 0], [1, 1], [0, 1]] }
const fullScreen = [screen]

export function newYearProject(p, time, finaleName) {
  const target = p.newYearAt
  if (!Number.isSafeInteger(target) || target <= 0 || time < target - 300_000) return p
  const finale = time >= target + CELEBRATION_MS
  const source = finale ? finaleName : 'Midnight'
  const layers = { [screen.id]: { source, target, color: '#ffbf52' } }
  return {
    ...p,
    surfaces: fullScreen,
    grid: false,
    solo: null,
    active: 0,
    start: finale ? target + CELEBRATION_MS : target,
    scenes: [{ name: source, layers }],
  }
}

const tau = Math.PI * 2
const gold = '#ffca56'
const ice = '#64faff'
const rose = '#ff3696'
const iris = '#9860ff'
const light = '#fff9dd'
const colors = [ice, iris, rose, gold]
const fract = (x) => x - Math.floor(x)
const clamp = (x) => Math.max(0, Math.min(1, x))

// Cut corners and deep counters keep the display readable on narrow quads.
// Build only the current inscription, once per second, even across outputs.
const glyphs = {
  0: 'M24 0H76L100 24V116L76 140H24L0 116V24Z M38 28L32 34V106L38 112H62L68 106V34L62 28Z',
  1: 'M8 24L41 0H70V112H96V140H6V112H36V37L8 55Z',
  2: 'M0 24L24 0H76L100 24V65L80 85L32 100V112H100V140H0V94L20 74L68 59V34L62 28H38L32 34V48H0Z',
  3: 'M0 24L24 0H76L100 24V56L86 70L100 84V116L76 140H24L0 116V95H32V106L38 112H62L68 106V91L61 84H35V56H61L68 49V34L62 28H38L32 34V45H0Z',
  4: 'M50 0H85V80H100V108H85V140H54V108H0V78Z M54 41L29 80H54Z',
  5: 'M0 0H98V28H32V51H78L100 73V116L76 140H24L0 116V98H32V106L38 112H62L68 106V85L62 79H0Z',
  6: 'M24 0H76L100 24V42H68V34L62 28H38L32 34V53H79L100 74V116L76 140H24L0 116V24Z M32 79V106L38 112H62L68 106V85L62 79Z',
  7: 'M0 0H100V27L52 140H16L65 29H0Z',
  8: 'M24 0H76L100 24V56L86 70L100 84V116L76 140H24L0 116V84L14 70L0 56V24Z M38 27L32 33V51L38 57H62L68 51V33L62 27Z M38 83L32 89V107L38 113H62L68 107V89L62 83Z',
  9: 'M24 0H76L100 24V116L76 140H24L0 116V98H32V106L38 112H62L68 106V87H21L0 66V24Z M38 28L32 34V55L38 61H68V34L62 28Z',
  ':': 'M15 30L30 45L15 60L0 45Z M15 80L30 95L15 110L0 95Z',
}
let inscription, face, width
function digits(c, text, height, y, accent, shine) {
  if (text !== inscription) {
    face = new Path2D()
    width = 0
    for (const ch of text) {
      face.addPath(new Path2D(glyphs[ch]), new DOMMatrix().translate(width, 0))
      width += ch === ':' ? 42 : 112
    }
    width -= 12
    inscription = text
  }
  c.save()
  c.translate(0, y)
  c.scale(height / 140, height / 140)
  c.translate(-width / 2, -70)
  c.lineJoin = 'round'
  c.strokeStyle = '#110826'
  c.lineWidth = 9
  c.stroke(face)
  c.translate(0, 5)
  c.fillStyle = accent
  c.fill(face, 'evenodd')
  c.translate(0, -5)
  const metal = c.createLinearGradient(0, 0, 0, 140)
  metal.addColorStop(0, '#fff')
  metal.addColorStop(0.46, light)
  metal.addColorStop(0.51, accent)
  metal.addColorStop(0.98, light)
  c.fillStyle = metal
  c.fill(face, 'evenodd')
  c.strokeStyle = '#fff'
  c.lineWidth = 1.2
  c.stroke(face)
  const x = (width + 150) * shine - 80
  const gleam = c.createLinearGradient(x, 0, x + 60, 23)
  gleam.addColorStop(0, '#fff0')
  gleam.addColorStop(0.5, '#fffe')
  gleam.addColorStop(1, '#fff0')
  c.fillStyle = gleam
  c.fill(face, 'evenodd')
  c.restore()
}

function sparkle(c, x, y, r) {
  c.beginPath()
  c.moveTo(x, y - r)
  c.lineTo(x + r * 0.16, y - r * 0.16)
  c.lineTo(x + r * 0.8, y)
  c.lineTo(x + r * 0.16, y + r * 0.16)
  c.lineTo(x, y + r)
  c.lineTo(x - r * 0.16, y + r * 0.16)
  c.lineTo(x - r * 0.8, y)
  c.lineTo(x - r * 0.16, y - r * 0.16)
  c.fill()
}

function caption(c, text, y, size, tracking) {
  c.font = '900 ' + size + 'px Arial, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const step = size * 0.76 + tracking
  const edge = (text.length * step) / 2
  c.fillStyle = light
  for (let i = 0; i < text.length; i++) c.fillText(text[i], (i + 0.5) * step - edge, y)
  sparkle(c, -edge - 30, y, size * 0.55)
  sparkle(c, edge + 30, y, size * 0.55)
}

function arc(c, radius, start, length, color, width) {
  c.beginPath()
  c.arc(0, 0, radius, start, start + length)
  c.lineWidth = width
  c.strokeStyle = color
  c.stroke()
}

// Time is relative to midnight throughout. All motion is seekable, including
// when a receiver joins halfway through the fireworks or misses several frames.
function tunnel(c, t, accent, pulse, speed) {
  const sky = c.createRadialGradient(0, 0, 70, 0, 0, 710)
  sky.addColorStop(0, '#06031b')
  sky.addColorStop(0.36, '#21105e')
  sky.addColorStop(0.49, accent + '80')
  sky.addColorStop(0.72, '#10083c')
  sky.addColorStop(1, '#030214')
  c.fillStyle = '#050322'
  c.fillRect(-640, -360, 1280, 720)
  c.fillStyle = sky
  c.fillRect(-640, -360, 1280, 720)
  // A spinning fan of paired light blades. Batch each color into one path.
  for (let j = 0; j < 3; j++) {
    c.beginPath()
    for (let i = 0; i < 24; i++) {
      const a = (i * tau) / 24 + 0.15 * t + 0.1 * Math.sin(t * 1.6 + j)
      const x = Math.cos(a)
      const y = Math.sin(a)
      const r = 235 + 65 * Math.sin(3 * a + t) - 25 * pulse
      const w = [45, 20, 5][j] * (1 + pulse)
      c.moveTo(r * x, r * y)
      c.lineTo(750 * x - w * y, 750 * y + w * x)
      c.lineTo(750 * x, 750 * y)
    }
    c.fillStyle = [iris, accent, ice][j]
    c.globalAlpha = 0.32 + pulse * 0.25
    c.fill()
  }
  c.globalAlpha = 1
  for (let j = 0; j < 3; j++) {
    c.beginPath()
    for (let i = j; i < 126; i += 3) {
      const a = i * 2.4 + t * 0.06
      const x = Math.cos(a)
      const y = Math.sin(a)
      const z = fract(i * 0.137 + speed * (0.63 + (i % 5) * 0.15))
      const r = 215 + 530 * z * z
      const trail = r + 2 + z * z * (28 + pulse * 100)
      c.moveTo(r * x, r * y)
      c.lineTo(trail * x, trail * y)
    }
    c.strokeStyle = [light, accent, ice][j]
    c.lineWidth = j + 1.6
    c.stroke()
  }
  c.fillStyle = light
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4 + 0.1 * t
    const r = 360 + (i * 139) % 290
    sparkle(c, r * Math.cos(a), r * Math.sin(a), 13 + 11 * Math.sin(t * 4 + i))
  }
}

export function midnightLabel(timestampMs, targetMs) {
  const seconds = Math.ceil((targetMs - timestampMs) / 1000)
  if (seconds <= 0) return String(new Date(targetMs).getUTCFullYear())
  if (seconds <= 10) return String(seconds)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

function countdown(c, t, label, energy) {
  const seconds = Math.ceil(-t)
  const last = seconds <= 10
  const phase = fract(t)
  const hit = Math.exp(-6 * phase)
  const build = clamp(1 + t / 60)
  const accent = last
    ? [gold, gold, rose, ice, iris, rose, ice, gold, rose, iris, ice][seconds]
    : colors[(Math.ceil(-t / 60) - 1) % 4]
  const pulse = 0.35 * energy + hit * (last ? 1 : 0.25)
  tunnel(c, t, accent, pulse, t * 0.26 + build * build * 16 + (last ? (t + 10) * 0.82 : 0))
  const angle = -tau / 4
  const progress = last ? 1 - phase : -t / 60 - Math.ceil(-t / 60) + 1
  c.save()
  if (!last) c.scale(1.4, 1)
  arc(c, 303, 0, tau, '#100432', 19)
  arc(c, 303, angle, progress * tau, accent, 9)
  c.beginPath()
  for (let i = 0; i < 60; i++) {
    const a = (i * tau) / 60
    const x = Math.cos(a)
    const y = Math.sin(a)
    const r = i % 5 ? 322 : 338
    c.moveTo(314 * x, 314 * y)
    c.lineTo(r * x, r * y)
  }
  c.strokeStyle = light
  c.lineWidth = 4
  c.stroke()
  c.fillStyle = light
  sparkle(c, 303 * Math.sin(progress * tau), -303 * Math.cos(progress * tau), 24 + 10 * hit)
  c.restore()
  if (last) {
    c.globalAlpha = 1 - phase
    arc(c, 225 + 480 * (1 - hit), 0, tau, accent, 20 * hit + 2)
    c.globalAlpha = 1
    for (let i = 0; i < 3; i++) {
      const a = t * 1.8 + (i * tau) / 3
      arc(c, 273, a, 1.42, accent, 5)
      arc(c, 264, a, 0.56, light, 3)
    }
    digits(c, label, (seconds === 10 ? 235 : 340) * (1 + pulse * 0.19), 0, accent, phase)
  } else {
    digits(c, label, 241 + 14 * pulse, -8, accent, fract(t / 3))
    caption(c, 'TO MIDNIGHT', 187, 29, 10)
  }
}

// Alternate two layers of embers. The tails follow the same drag and gravity
// as the leading sparks, so the burst opens fast then hangs in the air.
const embers = Array.from({ length: 64 }, (_, i) => {
  const angle = (i * tau) / 64 + 0.025 * Math.sin(i * 37)
  const v = 0.61 + 0.24 * (i % 2) + 0.15 * fract(i * 0.618)
  return [v * Math.cos(angle), v * Math.sin(angle)]
})

function burst(c, x, y, radius, age, color) {
  const small = c.canvas.width <= 640
  const fade = 1 - age * age
  const reach = radius * (1 - (1 - age) ** 4)
  const fall = 238 * age * age
  c.save()
  c.translate(x, y)
  c.globalAlpha = fade * 0.7
  const glow = c.createRadialGradient(0, 0, 0, 0, 0, reach)
  glow.addColorStop(0, color)
  glow.addColorStop(1, color + '00')
  c.fillStyle = glow
  c.fillRect(-reach, -reach, reach * 2, reach * 2)
  for (let band = 0; band < 2; band++) {
    const back = Math.max(0, age - 0.12 - band * 0.08)
    const tail = radius * (1 - (1 - back) ** 4)
    c.beginPath()
    for (let i = band; i < embers.length; i += small ? 4 : 2) {
      const [u, v] = embers[i]
      c.moveTo(u * tail, v * tail + 238 * back * back)
      c.quadraticCurveTo(u * reach, v * reach + 238 * back * age, u * reach, v * reach + fall)
    }
    c.globalAlpha = fade
    c.strokeStyle = band ? color : gold
    c.lineWidth = 6
    c.stroke()
    c.strokeStyle = light
    c.lineWidth = 2
    c.stroke()
  }
  c.fillStyle = light
  for (let i = 0; i < embers.length; i += small ? 2 : 1) {
    const [u, v] = embers[i]
    const r = 3 + 2.7 * Math.sin(50 * age + i)
    if (i % 7 === 0) sparkle(c, u * reach, v * reach + fall, r * 3)
    else c.fillRect(u * reach - r / 2, v * reach + fall - r / 2, r, r)
  }
  sparkle(c, 0, 0, 130 * (1 - age) ** 4)
  c.restore()
}

function celebration(c, t, year, energy) {
  const hit = Math.exp(-4 * t)
  const pulse = 0.5 + 0.5 * Math.cos(t * tau * 2)
  c.fillStyle = '#090526'
  c.fillRect(-640, -360, 1280, 720)
  c.globalCompositeOperation = 'lighter'
  const compact = c.canvas.width <= 640
  for (let i = 0; i < (compact ? 2 : 4); i++) {
    const cycle = t * 0.44 + [0.18, 0.16, 0.26, 0.61][i]
    const n = Math.floor(cycle)
    const x = (i % 2 ? 1 : -1) * (i < 2 ? 440 : 142) + 87 * Math.sin(n * 7 + 2 * i)
    const y = 157 * Math.sin(n * 5 + i * 4) - 65
    burst(c, x, y, (i < 2 ? 300 : 430) * (1 + 0.12 * energy), fract(cycle), colors[(i + n) % 4])
  }
  if (t < 1) {
    c.globalAlpha = hit
    arc(c, 310 + 440 * (1 - hit), 0, tau, gold, 36 * hit)
    c.globalAlpha = 1
  }
  for (let i = 0; i < (compact ? 48 : 92); i++) {
    const x = (i * 703) % 1350 - 675 + Math.sin(i + t * 2) * 50
    const y = fract(i * 0.618 + t * (0.13 + (i % 4) * 0.03)) * 770 - 385
    c.fillStyle = colors[i % 4]
    if (i % 5 === 0) sparkle(c, x, y, 10 + 8 * Math.sin(i + 5 * t))
    else c.fillRect(x, y, Math.cos(i + t * 5) * 9, 12)
  }
  c.globalCompositeOperation = 'source-over'
  const shade = c.createLinearGradient(0, -245, 0, 245)
  shade.addColorStop(0, '#10012500')
  shade.addColorStop(0.3, '#100125e0')
  shade.addColorStop(0.7, '#100125b0')
  shade.addColorStop(1, '#10012500')
  c.fillStyle = shade
  c.fillRect(-640, -245, 1280, 490)
  const scale = 1 + hit * 0.14 + 0.018 * energy + 0.009 * pulse
  c.scale(scale, scale)
  digits(c, year, 257, 44, gold, fract(t * 0.68))
  caption(c, 'HAPPY NEW YEAR', -147, 50, 13)
  c.fillStyle = '#fff'
  sparkle(c, -336, -83, 23 + 18 * pulse)
  sparkle(c, 351, 166, 45 - 18 * pulse)
}

export function drawMidnight(c, timestampMs, targetMs, energy = 0) {
  const t = (timestampMs - targetMs) / 1000
  const label = midnightLabel(timestampMs, targetMs)
  c.save()
  c.translate(640, 360)
  if (t < 0) countdown(c, t, label, clamp(energy))
  else celebration(c, t, label, clamp(energy))
  c.restore()
}
