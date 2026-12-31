// Track bass transients on the controller. Only scalar readings leave this device.
export class BeatTracker {
  mean = 0
  peak = 0
  previous = 0
  hits = []
  tempo = 0
  beatAt = 0
  sample(time, bass) {
    const rise = bass - this.previous
    this.previous = bass
    this.mean += (bass - this.mean) * 0.08
    this.peak = Math.max(bass, this.peak * 0.98)
    if (time - this.beatAt > 2000 || time < this.beatAt) {
      this.hits.length = 0
      this.tempo = this.beatAt = 0
    }
    if (
      rise > Math.max(0.035, this.peak * 0.11) &&
      bass > this.mean * 1.12 &&
      (!this.hits.length || time - this.beatAt >= 275)
    ) {
      this.beatAt = time
      this.hits.push(time)
      if (this.hits.length > 11) this.hits.shift()
      if (this.hits.length >= 5) {
        const gaps = this.hits.slice(1).map((t, i) => t - this.hits[i])
        const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]
        const consistent = gaps.filter((gap) => Math.abs(gap - median) < median * 0.2)
        const bpm = Math.round((60000 * consistent.length) / consistent.reduce((a, b) => a + b, 0))
        this.tempo =
          consistent.length >= Math.max(3, gaps.length * 0.6) && bpm >= 60 && bpm <= 200 ? bpm : 0
      }
    }
    const hit = this.hits.length ? Math.exp(-(time - this.beatAt) / 145) : 0
    const level = Math.min(1, hit + (Math.max(0, bass - 0.02) / Math.max(0.15, this.peak)) * 0.55)
    return { level, tempo: this.tempo, beatAt: this.beatAt }
  }
}

const clamp = (x, min = 0, max = 1) => Math.max(min, Math.min(max, x))
const follow = (current, next, dt, ms) =>
  ms === 0 ? next : current + (next - current) * -Math.expm1(-dt / ms)

export const audioDefaults = {
  sensitivity: 1,
  smoothing: 35,
  attack: 15,
  decay: 210,
  sync: true,
}

// The analyser maps -95 to -15 dBFS onto bytes. Suppress the bottom of that
// range, then mix peak and RMS so wide bands also register narrow tones.
const ranges = [
  ['sub', 25, 65],
  ['bass', 65, 185],
  ['lowMid', 185, 500],
  ['mid', 500, 2000],
  ['presence', 2000, 5500],
  ['high', 5500, 16000],
]

export class SpectrumTracker {
  constructor(sampleRate, fftSize) {
    const bin = hz => Math.ceil(hz * fftSize / sampleRate)
    this.windows = ranges.map(([name, lo, hi]) => [name, bin(lo), bin(hi)])
    this.reset()
  }

  reset() {
    this.tracker = new BeatTracker()
    this.previous = {}
    this.smoothed = {}
    this.output = {}
    this.fast = this.slow = this.build = this.quiet = 0
    this.peak = this.windowMs = this.risingWindows = 0
    this.lastPeak = Infinity
    this.armedUntil = this.lastDrop = -Infinity
    this.last = undefined
  }

  sample(time, bins, settings = {}) {
    if (time < this.last || time - this.last > 2000) this.reset()
    const dt = this.last === undefined ? 33 : time - this.last
    this.last = time
    const setting = (key, min, max) =>
      Number.isFinite(settings?.[key]) ? clamp(settings[key], min, max) : audioDefaults[key]
    const gain = setting('sensitivity', 0, 4)
    const attack = setting('attack', 0, 500)
    const decay = setting('decay', 0, 3000)
    const smoothing = setting('smoothing', 0, 500)
    const raw = {}
    for (const [name, start, end] of this.windows) {
      const stop = Math.min(end, bins.length)
      let power = 0,
        peak = 0
      for (let i = start; i < stop; i++) {
        const value = Math.max(0, bins[i] - 60) / 195
        peak = Math.max(peak, value)
        power += value * value
      }
      const rms = Math.sqrt(power / Math.max(1, stop - start))
      raw[name] = clamp(gain * (0.6 * peak + 0.4 * rms))
    }
    const { sub, bass, lowMid, mid, presence, high } = raw
    const low = Math.max(sub, bass)
    // Track onsets before applying user envelopes so a long fade never
    // moves the downbeat. These are musical cues, not isolated stems.
    const clock = this.tracker.sample(time, low)
    const rise = name => Math.max(0, raw[name] - (this.previous[name] || 0) - 0.035)
    raw.kick = clamp(1.8 * Math.max(rise('sub'), rise('bass')) - 0.35 * rise('high'))
    raw.snare = clamp(1.6 * Math.sqrt(rise('presence') * Math.max(rise('lowMid'), rise('mid'))))
    raw.hat = clamp(1.8 * rise('high') - 0.6 * rise('mid'))
    raw.vocal = clamp(0.7 * mid + 0.3 * presence + 0.2 * lowMid - 0.3 * high - 0.2 * low)
    raw.energy = Math.hypot(sub, bass, lowMid, mid, presence, high) / Math.sqrt(6)
    this.previous = raw

    // Compare phrase and beat timescales. Require sustained growth before
    // arming a drop, and allow a short break before the bass returns.
    this.quiet = raw.energy < 0.055 ? this.quiet + dt : 0
    raw.silence = this.quiet >= 450 ? 1 : 0
    if (this.fast === 0 && this.slow === 0) this.fast = this.slow = raw.energy
    this.fast = follow(this.fast, raw.energy, dt, 300)
    this.slow = follow(this.slow, raw.energy, dt, 2500)
    const growth = clamp((this.fast - this.slow - 0.045) * 5)
    this.build = follow(this.build, growth, dt, 950)
    // A regular kick loop starting abruptly also raises the average. Require
    // successive louder peaks before treating a later kick as a drop.
    this.peak = Math.max(this.peak, raw.energy)
    this.windowMs += dt
    if (this.windowMs >= 750) {
      this.risingWindows = this.peak > this.lastPeak + 0.025 ? this.risingWindows + 1 : 0
      this.lastPeak = this.peak
      this.peak = this.windowMs = 0
    }
    if (this.risingWindows >= 2 && this.build > 0.38 && growth > 0.1 && time - this.lastDrop > 2200)
      this.armedUntil = time + 1400
    if (this.quiet > 1400) {
      this.armedUntil = -Infinity
      this.build = 0
      this.fast = this.slow = 0
      this.risingWindows = 0
    }
    raw.drop = 0
    if (time < this.armedUntil && raw.kick > 0.4 && low > 0.48 && raw.energy > this.fast + 0.07) {
      this.lastDrop = time
      this.armedUntil = -Infinity
      this.build = 0
      this.fast = this.slow = raw.energy
      this.risingWindows = 0
      raw.drop = 1
    }
    raw.build = this.build
    const bands = {}
    for (const key in raw) {
      const prev = this.output[key] || 0
      const ms = raw[key] > prev ? attack : decay
      this.output[key] = follow(prev, raw[key], dt, ms)
      const value = follow(this.smoothed[key] || 0, this.output[key], dt, smoothing)
      this.smoothed[key] = value
      bands[key] = Math.round(clamp(value) * 1000) / 1000
    }
    return { ...clock, bands }
  }
}

// Rotate RGB around the gray axis. Keep hex output for both the canvas and
// shader paths. Grays stay neutral even at full modulation.
function rotateInk(color, amount) {
  const hex = /^#[0-9a-f]{6}$/i.test(color) ? color : '#82b0ff'
  const rgb = hex.slice(1).match(/../g).map(v => parseInt(v, 16))
  const gray = (rgb[0] + rgb[1] + rgb[2]) / 3
  const c = Math.cos(Math.PI * amount),
    s = Math.sin(Math.PI * amount) / Math.sqrt(3)
  const rotated = rgb.map((channel, i) => {
    const value = gray + (channel - gray) * c + (rgb[(i + 2) % 3] - rgb[(i + 1) % 3]) * s
    return Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0')
  })
  return '#' + rotated.join('')
}

// Pace ordinary HDMI frames at 30 Hz. If an onset lands between two ticks,
// use the next display refresh immediately without moving the regular ticks.
export function projectionClock() {
  let next, last = -Infinity, shown = 0
  return (time, now, beat) => {
    const onset = beat > 0 && beat !== shown && now >= beat && now-beat < 100
    if (time-last < 14) return false
    if (time < next-4) {
      if (!onset) return false
    } else {
      // Recover one missed refresh, but never queue a backlog of draws.
      next = Math.max((next ?? time) + 1000/30, time + 20)
    }
    if (onset) shown = beat
    last = time
    return true
  }
}

// One onset history for the entire output, sampled once per frame even in a mix.
export class WallPulse {
  hits = []
  last = -Infinity
  previous = 0
  lastLevel = 0
  hue = 0
  sample(time, clock, level) {
    const bands = clock.bands
    const strength = clamp(bands
      ? Math.max(bands.kick || 0, (bands.snare || 0) * .8, bands.drop || 0)
      : level || 0)
    if (time < this.last) {
      this.last = -Infinity
      this.previous = 0
      this.lastLevel = 0
      this.hits = []
    }
    const beat = clock.beatAt
    const detected = beat > 0 && beat > this.last && time - beat >= 0 && time - beat < 160 &&
      (level > .15 || strength > .1)
    // A phone can suppress deep bass. Its beat envelope still has a sharp
    // leading edge before the tempo tracker has enough hits to lock.
    const attack = level > .65 && level - this.lastLevel > .25
    if (time - this.last >= 185 &&
        (attack || detected || (strength > .14 && strength - this.previous > .045))) {
      this.last = time
      this.hue = (this.hue + 2.4 + (bands?.high || 0) * .9) % (2 * Math.PI)
      this.hits.unshift([time, this.hue, Math.min(1, .6 + Math.max(strength, level * .5) * .8)])
      this.hits.length = Math.min(3, this.hits.length)
    }
    this.previous = strength
    this.lastLevel = level || 0
    while (this.hits.length && time - this.hits[this.hits.length - 1][0] > 900) this.hits.pop()
    return this.hits
  }
}

export function reactiveLayer(b, clock, level) {
  if (!b?.react || !Array.isArray(b.routes) || !b.routes.length) return { layer: b, level }
  const layer = { ...b, react: false }
  let pulse = 0,
    hue = 0
  for (const route of b.routes) {
    if (!route) continue
    const value = clock?.bands?.[route.source]
    const amount = Number.isFinite(route.amount) ? clamp(route.amount, -1, 1) : 1
    const delta = Number.isFinite(value) ? clamp(value) * amount : 0
    switch (route.target) {
      case 'pulse':
        layer.react = true
        pulse += delta
        break
      case 'opacity':
        layer.opacity = clamp((layer.opacity ?? 1) + delta)
        break
      case 'zoom':
        layer.zoom = clamp((layer.zoom ?? 1) + delta, 1, 5)
        break
      case 'panX':
      case 'panY':
        layer[route.target] = clamp((layer[route.target] ?? 0) + delta / 2, -0.5, 0.5)
        break
      case 'hue':
        hue += delta
        break
    }
  }
  if (hue) layer.color = rotateInk(b.color, hue)
  return { layer, level: clamp(pulse) }
}

export async function microphone() {
  const context = new AudioContext()
  let stream
  const stop = () => {
    stream?.getTracks().forEach((track) => track.stop())
    if (context.state !== 'closed') context.close()
  }
  try {
    const resume = context.resume()
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
    await resume
    const analyser = context.createAnalyser()
    analyser.fftSize = context.sampleRate > 64000 ? 8192 : 4096
    analyser.minDecibels = -95
    analyser.maxDecibels = -15
    analyser.smoothingTimeConstant = 0
    context.createMediaStreamSource(stream).connect(analyser)
    const bins = new Uint8Array(analyser.frequencyBinCount)
    const tracker = new SpectrumTracker(context.sampleRate, analyser.fftSize)
    return {
      stop,
      stream,
      read(time, settings) {
        analyser.getByteFrequencyData(bins)
        return tracker.sample(time, bins, settings)
      },
    }
  } catch (e) {
    stop()
    throw e
  }
}
