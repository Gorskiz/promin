// node tests/countdown.cjs [--render]   (render also needs Playwright + Chromium)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'web', file), 'utf8')
const source = read('countdown.js')
const target = Date.parse('2027-01-01T04:00:00.000Z')

function boundaries({ nextHalifaxMidnight, newYearProject, midnightLabel, CELEBRATION_MS }) {
  for (const now of [
    Date.parse('2026-06-01T14:00Z'),
    Date.parse('2027-01-01T00:00Z'),
    target - 1,
  ]) assert.equal(nextHalifaxMidnight(now), target)
  assert.equal(nextHalifaxMidnight(target), Date.parse('2028-01-01T04:00Z'))
  assert.equal(nextHalifaxMidnight(Date.parse('2028-02-29T12:00Z')), Date.parse('2029-01-01T04:00Z'))

  const room = {
    newYearAt: target,
    active: 1,
    start: 456,
    solo: 'one',
    grid: true,
    black: false,
    intensity: 0.7,
    surfaces: [
      { id: 'one', output: 1, shape: 'Triangle' },
      { id: 'two', output: 2, mask: [[0, 0], [0.5, 1], [1, 0]] },
      { id: 'three', hidden: true },
    ],
    scenes: [{ layers: {} }, { layers: { one: { source: 'Pulse' } } }],
  }
  const saved = JSON.stringify(room)
  const at = (ms, p = room) => newYearProject(p, target + ms, 'Midnight Bloom')
  for (const newYearAt of [null, undefined, 0, -1, NaN, Infinity, String(target)]) {
    const p = { ...room, newYearAt }
    assert.equal(at(0, p), p)
  }
  assert.equal(at(-300001), room)
  assert.equal(CELEBRATION_MS, 60000)
  for (const ms of [-300000, -10000, -1, 0, 59999, 60000, 3600000]) {
    const p = at(ms)
    assert.equal(p.surfaces.length, 1)
    const [screen] = p.surfaces
    assert.deepEqual(screen, { id: screen.id, points: [[0, 0], [1, 0], [1, 1], [0, 1]] })
    assert.equal(p.intensity, room.intensity)
    assert.equal(p.black, false)
    assert.equal(at(ms, { ...room, black: true }).black, true)
    assert(!p.grid && !p.solo)
    assert.equal(p.start, ms < 60000 ? target : target + 60000)
    const layers = p.scenes[p.active].layers
    assert.deepEqual(Object.keys(layers), [screen.id])
    assert.equal(layers[screen.id].source, ms < 60000 ? 'Midnight' : 'Midnight Bloom')
    assert.equal(layers[screen.id].target, target)
  }
  assert.equal(JSON.stringify(room), saved)
  const label = (ms) => midnightLabel(target + ms, target)
  assert.equal(label(-300000), '5:00')
  assert.equal(label(-299001), '5:00')
  assert.equal(label(-299000), '4:59')
  assert.equal(label(-60000), '1:00')
  assert.equal(label(-10001), '0:11')
  for (let i = 10; i >= 1; i--) {
    assert.equal(label(-1000 * i), String(i))
    assert.equal(label(-1000 * i + 999.5), String(i))
  }
  assert.equal(label(0), '2027')
  assert.equal(label(59999), '2027')
}

// Drive the actual receiver callbacks with deterministic network timing.
async function clock() {
  let t = 0, feed, frame, report, drawn, reply
  const script = read('live.html').split('<script type="module">')[1].split('</script>')[0]
  vm.runInNewContext(script.replace(/^ +import .*$/gm, ''), {
    document: { querySelector: () => ({ width: 1280, dataset: {} }) },
    renderer: () => (_, time) => { drawn = time },
    paintLayer: () => ({ update() {} }),
    patterns: {},
    performance: { now: () => t },
    requestAnimationFrame: (f) => { frame = f },
    setInterval: (f) => { report = f },
    EventSource: class { constructor() { feed = this } },
    fetch: async () => ({ ok: true, json: async () => reply }),
  })
  const sample = async (sent, delay, server) => {
    // Let the receiver slew toward the previous estimate at 30 fps.
    for (let stamp = t + 1000 / 30; stamp < sent; stamp += 1000 / 30) frame(stamp)
    t = sent
    reply = { now: server }
    report()
    t += delay
    await new Promise(setImmediate)
    frame(t)
  }
  feed.onmessage({ data: JSON.stringify({ now: target - 50, project: { grid: true } }) })
  frame(t)
  assert.equal(drawn, target - 50)
  await sample(1000, 10, target + 1005)
  assert.equal(drawn, target + 1010 - 49.75)
  feed.onmessage({ data: JSON.stringify({ now: target - 5000 }) })
  await sample(2000, 280, target + 2010)
  assert.equal(drawn, target + 2280 - 42.25)
  await sample(3000, 750, target + 3900)
  assert.equal(drawn, target + 3750 - 36.75)
  await sample(10000, 20, target + 10018)
  assert.equal(drawn, target + 10020.25)
  await sample(11000, 30, target + 14015)
  assert.equal(drawn, target + 14030)
}

async function render() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({ timezoneId: 'Asia/Tokyo' })
    await page.route('http://promin.test/**', (route) => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (!file) return route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' })
      if (!['engine.js', 'countdown.js', 'nye.js', 'patterns.js', 'beat.js', 'geometry.js', 'fx.js', 'interaction.js', 'flow.js', 'acid.js', 'prism.js'].includes(file)) return route.abort()
      return route.fulfill({ contentType: 'text/javascript', body: read(file) })
    })
    await page.goto('http://promin.test/')
    const result = await page.evaluate(async (target) => {
      const { drawMidnight, nextHalifaxMidnight } = await import('./countdown.js')
      if (nextHalifaxMidnight(target - 1) !== target) throw Error('Local zone affected midnight')
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 360
      const c = canvas.getContext('2d', { willReadFrequently: true })
      c.scale(0.5, 0.5)
      const draw = (ms, energy = 0) => drawMidnight(c, target + ms, target, energy)
      const snapshot = (ms, energy) => {
        draw(ms, energy)
        const pixels = c.getImageData(0, 0, 640, 360).data
        if (!pixels.some((x, i) => i % 4 !== 3 && x > 200)) throw Error('Dark frame at ' + ms)
        return canvas.toDataURL()
      }
      const times = [-300000, -10001, ...Array.from({ length: 10 }, (_, i) => (i - 10) * 1000), -1, 0, 59999]
      const frames = times.map((ms) => snapshot(ms))
      if (new Set(frames).size !== times.length) throw Error('Repeated frame')
      if (snapshot(0) !== frames.at(-2)) throw Error('Fireworks depend on previous frames')
      if (snapshot(-1000, 1) === frames.at(-4)) throw Error('Audio response missing')
      const costs = {}
      for (const [phase, start] of Object.entries({ countdown: -60000, finalTen: -6000, fireworks: 0 })) {
        const begin = performance.now()
        for (let i = 0; i < 120; i++) {
          draw(start + (i * 1000) / 30, 0.7)
          c.getImageData(0, 0, 1, 1)
        }
        costs[phase] = ((performance.now() - begin) / 120).toFixed(2)
      }
      return costs
    }, target)
    console.log('Chromium 640x360 mean canvas ms/frame', result)
    await page.evaluate(async (target) => {
      const { renderer, defaults } = await import('./engine.js')
      const { patterns } = await import('./patterns.js')
      const room = defaults()
      room.newYearAt = target
      room.grid = true
      room.solo = 'first'
      room.surfaces = ['first', 'second', 'third'].map((id, i) => ({
        id,
        shape: i === 2 ? 'Ellipse' : 'Quad',
        points: [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => [(x + i) / 3, y]),
      }))
      room.surfaces[0].output = 1
      room.surfaces[1].blank = true
      room.scenes[0].relay = true
      for (const hdmi of [true, false]) {
        const canvas = document.createElement('canvas')
        const draw = renderer(canvas, () => '', hdmi ? null : patterns, null, hdmi)
        const gl = canvas.getContext('webgl')
        const original = gl.drawArrays.bind(gl)
        const calls = []
        gl.drawArrays = (mode, start, count) => {
          calls.push(count)
          original(mode, start, count)
        }
        const output = hdmi ? 1 : 2
        const pixels = new Uint8Array(240 * 420 * 4)
        for (const ms of [-300000, -10000, -1, 0, 59999, 60000, 65000]) {
          for (const black of [false, true]) {
            calls.length = 0
            draw({ ...room, black }, target + ms, output, 0.5)
            if (calls.join() !== (black ? '' : '6')) throw Error('Unexpected projection draws ' + calls)
            if (!canvas.classList.contains('midnight')) throw Error('Paint overlay still enabled')
            for (const x of [93, 520, 947]) {
              gl.readPixels(x, 150, 240, 420, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
              const lit = pixels.some((v, i) => i % 4 !== 3 && v > 70)
              if (lit === black) throw Error('Unexpected mapping at ' + ms + ' on x=' + x)
            }
          }
        }
        draw({ ...room, newYearAt: undefined }, target + 65001, output, 0.5)
        if (canvas.classList.contains('midnight')) throw Error('Takeover remained on disarm')
        gl.readPixels(947, 150, 240, 420, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        if (pixels.some((v, i) => i % 4 !== 3 && v)) throw Error('Solo mapping not restored')
        if (gl.getError()) throw Error('WebGL error during takeover')
      }
    }, target)
  } finally {
    await browser.close()
  }
}

;(async () => {
  boundaries(await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64')))
  await clock()
  if (process.argv.includes('--render')) await render()
  console.log('Halifax countdown passed')
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
