// Run with Node 22+. Uses synthetic FFT bins and an in-memory microphone.
const assert = require('node:assert/strict')
const { test, before } = require('node:test')

let SpectrumTracker, BeatTracker, microphone, reactiveLayer
before(async () => {
  ;({ SpectrumTracker, BeatTracker, microphone, reactiveLayer } = await import('../web/beat.js'))
})

const instant = { smoothing: 0, attack: 0, decay: 0 }
const spectrum = () => new Uint8Array(2048)
const tracker = () => new SpectrumTracker(48000, 4096)
const keys = ['sub', 'bass', 'lowMid', 'mid', 'presence', 'high']

test('HDMI draws an early beat once without shifting the regular frames', async () => {
  const { projectionClock } = await import('../web/beat.js')
  const tick = projectionClock()
  const drawn = []
  for (let i=0; i<60; i++) {
    const time = i*1000/60
    if (tick(time, 1000+time, i >= 5 ? 1080 : 0)) drawn.push(i)
  }
  assert.deepEqual(drawn, [0,2,4,5,6,...Array.from({length:26},(_,i) => 8+2*i)])
  assert.equal(tick(2000,3000,1080),true)
  assert.equal(tick(2005,3005,3004),false)
  assert.equal(tick(2017,3017,3004),true)
})

test('frequency windows follow sample rate and sparse tones remain visible', () => {
  for (const rate of [32000, 44100, 48000, 96000]) {
    const size = rate > 64000 ? 8192 : 4096
    const analysis = new SpectrumTracker(rate, size)
    for (const [i, hz] of [46, 105, 280, 950, 3500, 8200].entries()) {
      const bins = new Uint8Array(size / 2)
      bins[Math.round(hz * size / rate)] = 255
      const { bands } = analysis.sample(i * 40, bins, instant)
      assert(bands[keys[i]] >= 0.6)
      assert.deepEqual(keys.filter(key => bands[key]), [keys[i]])
      for (const v of Object.values(bands)) assert(Number.isFinite(v) && v >= 0 && v <= 1)
    }
  }
})

test('transients decay on sustained tones, vocal and energy persist', () => {
  const analysis = tracker()
  const bins = spectrum()
  bins[9] = 255
  let { bands } = analysis.sample(0, bins, instant)
  assert(bands.kick > 0.8 && !bands.snare && !bands.hat)
  assert.equal(analysis.sample(40, bins, instant).bands.kick, 0)
  bins.fill(0)
  bins[85] = bins[340] = 255
  bands = analysis.sample(80, bins, instant).bands
  assert(bands.snare > 0.8 && !bands.kick)
  bands = analysis.sample(120, bins, instant).bands
  assert(bands.vocal > 0.5 && !bands.snare && bands.energy > 0)
  bins.fill(0)
  bins[680] = 255
  bands = analysis.sample(160, bins, instant).bands
  assert(bands.hat > 0.8 && !bands.snare && !bands.kick)
})

test('sensitivity scales levels, time constants work independently of frame rate', () => {
  const bins = spectrum().fill(138)
  const get = settings => tracker().sample(0, bins, { ...instant, ...settings }).bands.mid
  assert.equal(get({ sensitivity: 2 }), 0.8)
  assert.equal(get({ sensitivity: 0 }), 0)
  assert.equal(get({ sensitivity: 100 }), 1)
  assert(get({ smoothing: 200 }) < get({}))
  for (const step of [10, 25, 50]) {
    const analysis = tracker()
    analysis.sample(0, spectrum())
    let value
    const options = { attack: 100, decay: 200, smoothing: 0 }
    for (let t = step; t <= 100; t += step) value = analysis.sample(t, bins, options)
    assert.equal(value.bands.mid, 0.253)
    assert.equal(analysis.sample(300, spectrum(), options).bands.mid, 0.093)
    assert.equal(analysis.sample(5, spectrum(), options).bands.mid, 0)
  }
})

test('a swell arms one drop, sustained loudness and long pauses do not retrigger it', () => {
  const analysis = tracker()
  const bins = spectrum()
  const read = (time, amplitude) => analysis.sample(time, bins.fill(amplitude), instant).bands
  let bands
  for (let t = 0; t < 5000; t += 40) {
    bands = read(t, 100 + Math.max(0, t - 1000) / 30)
    assert.equal(bands.drop, 0)
  }
  assert(bands.build > 0.7)
  for (let t = 5000; t < 5400; t += 40) assert.equal(read(t, 0).silence, 0)
  assert.equal(read(5400, 250).drop, 1)
  for (let t = 5440; t < 9000; t += 40) {
    bands = read(t, 250)
    assert.equal(bands.drop + bands.build, 0)
  }
  for (let t = 9000; t < 11000; t += 40) bands = read(t, 15)
  assert.equal(bands.silence, 1)
  bands = read(11000, 255)
  assert.equal(bands.silence + bands.drop, 0)
})

test('a regular loud kick loop after a quiet intro never triggers a drop', () => {
  const analysis = tracker()
  const bins = spectrum()
  for (let t = 0; t < 10000; t += 33) {
    const active = t > 400 && t % 330 < 150
    assert.equal(analysis.sample(t, bins.fill(active ? 230 : 90), instant).bands.drop, 0)
  }
})

test('legacy beat estimates and timeout are preserved', () => {
  for (const bpm of [90, 120, 145, 174]) {
    const beat = new BeatTracker()
    let sample, next = 1000
    for (let t = 1000; t < 9000; t += 33) {
      const hit = t >= next
      if (hit) next += 60000 / bpm
      sample = beat.sample(t, hit ? 0.88 : 0.05)
    }
    assert(Math.abs(sample.tempo - bpm) <= 2)
    assert.equal(beat.sample(12000, 0).tempo, 0)
  }
})

test('routes combine on a frame copy, stay bounded and respect the master toggle', () => {
  const clock = { bands: { kick: 0.8, mid: 1, sub: 0.5 } }
  const b = Object.freeze({
    react: true, color: '#ff0000', zoom: 4.9, panX: 0.4, opacity: 0.6,
    routes: [
      { source: 'kick', target: 'opacity', amount: -0.5 },
      { source: 'sub', target: 'zoom', amount: 1 },
      { source: 'mid', target: 'hue', amount: 2 / 3 },
      { source: 'mid', target: 'panX', amount: 1 },
      { source: 'mid', target: 'panY', amount: -1 },
    ],
  })
  const { layer, level } = reactiveLayer(b, clock, 0.2)
  assert.equal(layer.react, false)
  assert.equal(level, 0)
  assert(Math.abs(layer.opacity - 0.2) < 1e-6)
  assert.equal(layer.zoom, 5)
  assert.equal(layer.color, '#00ff00')
  assert.equal(layer.panX, 0.5)
  assert.equal(layer.panY, -0.5)
  assert.equal(reactiveLayer(b, {}, 0.2).layer.color, b.color)
  for (const base of [{ react: true }, { ...b, react: false }]) {
    assert.deepEqual(reactiveLayer(base, clock, 0.2), { layer: base, level: 0.2 })
  }
  const pulse = { source: 'kick', target: 'pulse', amount: 0.5 }
  assert.equal(reactiveLayer({ ...b, routes: [pulse] }, clock, 0).level, 0.4)
  assert.equal(reactiveLayer({ ...b, routes: [pulse, pulse, pulse] }, clock, 0).level, 1)
})

test('microphone exposes only numeric cues and clock, reuses bins and stops the track', async t => {
  let time, buffer, stopped, closed
  const stream = { getTracks: () => [{ stop: () => { stopped = true } }] }
  const analyser = {
    frequencyBinCount: 1024,
    getByteFrequencyData(bins) {
      if (buffer) assert.equal(buffer, bins)
      buffer = bins
      bins.fill(time % 500 < 115 ? 225 : 8)
    },
  }
  const ctx = {
    sampleRate: 48000,
    resume: async () => {},
    close: async () => { closed = true },
    createAnalyser: () => analyser,
    createMediaStreamSource: () => ({ connect() {} }),
  }
  global.AudioContext = function () { return ctx }
  navigator.mediaDevices = { getUserMedia: async () => stream }
  t.after(() => {
    delete navigator.mediaDevices
    delete global.AudioContext
  })
  const mic = await microphone()
  assert.equal(mic.stream, stream)
  let clock
  for (time = 1000; time <= 5500; time += 25) clock = mic.read(time, { decay: 2500 })
  assert.equal(clock.tempo, 120)
  assert.equal(clock.beatAt, 5500)
  assert.deepEqual(Object.keys(clock).sort(), ['bands', 'beatAt', 'level', 'tempo'])
  const expected = [...keys, 'energy', 'kick', 'snare', 'hat', 'vocal', 'build', 'drop', 'silence']
  assert.deepEqual(Object.keys(clock.bands).sort(), expected.sort())
  for (const v of Object.values(clock.bands)) assert(v >= 0 && v <= 1)
  mic.stop()
  assert(stopped && closed)

  // A failure after permission was granted must also release the mic.
  stopped = closed = false
  ctx.createAnalyser = () => { throw new Error('analyser unavailable') }
  await assert.rejects(microphone(), /analyser unavailable/)
  assert(stopped && closed)
})

test('wall pulses respond once per attack and drain completely to white', async () => {
  const { WallPulse } = await import('../web/beat.js')
  const wall = new WallPulse()
  const kick = {bands:{kick:.9}}
  assert.equal(wall.sample(0, {}, 0).length, 0)
  assert.equal(wall.sample(100, kick, 1).length, 1)
  assert.equal(wall.sample(330, kick, 1).length, 1)
  wall.sample(350, {}, 0)
  const hits = wall.sample(500, kick, 1)
  assert.equal(hits.length, 2)
  assert.notEqual(hits[0][1], hits[1][1])
  assert.equal(wall.sample(1500, {}, 0).length, 0)
  assert.equal(wall.sample(1600, {}, .85).length, 1)
  const phone = new WallPulse()
  const quietBass = {bands:{kick:.05}}
  assert.equal(phone.sample(100, quietBass, .8).length, 1)
  assert.equal(phone.sample(550, quietBass, .85).length, 1)
  phone.sample(700, quietBass, .1)
  assert.equal(phone.sample(800, quietBass, .95).length, 2)
})
