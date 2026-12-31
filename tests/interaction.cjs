// node tests/interaction.cjs [--render] (optional pixel checks use Playwright)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const moduleURL = (source) =>
  'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
const source = (name) => fs.readFileSync(path.join(__dirname, '..', 'web', name + '.js'), 'utf8')
const renderer = moduleURL(source('interaction'))
const camera = moduleURL(source('camera').replace('./interaction.js', renderer))

function scene(offset = 0, raised = false, value = 185) {
  const pixels = new Uint8ClampedArray(80 * 45 * 4)
  function rect(x, y, width, height) {
    for (let i = y; i < y + height; i++) {
      for (let j = x; j < x + width; j++) pixels[4 * (i * 80 + j + offset)] = value
    }
  }
  rect(19, 7, 5, 5)
  rect(17, 12, 9, 19)
  rect(7, 13, 30, 3)
  if (raised) rect(34, 4, 3, 9)
  rect(0, 1, 1, 1) // isolated sensor noise
  rect(43, 16, 4, 12) // second smaller dancer
  return pixels
}

const empty = scene(0, false, 0)
const bits = (frame, x, y) => (frame[8 + y * 10 + (x >> 3)] >> (2 * (x % 8))) & 3

function trackTests(tracker) {
  const track = tracker()
  assert.deepEqual(track(empty), [])
  assert.deepEqual(track(empty, {}, true), [])
  const normal = { mirror: false }
  const first = track(scene(), normal)
  assert.equal(first.length, 458)
  assert(first.every((x) => Number.isInteger(x) && x >= 0 && x <= 65535))
  assert.deepEqual(first.slice(4, 8), [7, 13, 36, 13])
  assert.equal(bits(first, 0, 1), 0)
  assert.equal(bits(first, 45, 17), 3)
  assert.equal(bits(first, 21, 8), 3)
  const still = track(scene(), normal)
  assert.equal(bits(still, 21, 8), 1)
  const hand = track(scene(0, true), normal)
  assert.equal(hand[7], 4)
  const moved = track(scene(14, true), normal)
  assert.equal(moved[2], hand[2] + 14)
  assert.equal(bits(moved, 21, 8), 0)
  assert.equal(bits(moved, 33, 8), 3)
  assert.equal(bits(moved, 35, 8), 1) // previous raised arm overlaps the head
  const mirror = track(scene(14, true))
  assert.equal(mirror[4], 79 - moved[6])
  assert.equal(mirror[5], moved[7])
  assert.equal(bits(mirror, 44, 8), 1)
  const gone = track(empty)
  assert(gone.slice(2).every((n) => n === 0))
  const dark = scene(0, false, 25)
  assert.equal(bits(track(dark, { sensitivity: 0, ...normal }), 21, 8), 0)
  assert.equal(bits(track(dark, { sensitivity: 100, ...normal }), 21, 8), 1)
  assert(
    track(new Uint8Array(empty.length).fill(65))
      .slice(2)
      .every((n) => n === 0),
  )
  return { first, still, moved, hand, gone }
}

async function cameraTests({ cameraTools, readMotion }) {
  let requests = 0,
    stopped = 0,
    permit,
    now = 1,
    pixels = empty
  const devices = {
    getUserMedia(options) {
      assert.equal(options.audio, false)
      requests++
      return new Promise((resolve) => {
        permit = resolve
      })
    },
  }
  const track = { stop: () => stopped++ }
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] }
  const video = { play: async () => {}, readyState: 4, currentTime: 0 }
  const context = {
    drawImage() {},
    fillRect() {},
    clearRect() {},
    getImageData: () => ({ data: pixels }),
  }
  global.window = Object.assign(new EventTarget(), { isSecureContext: true })
  global.document = {
    createElement: (tag) => (tag === 'video' ? video : { getContext: () => context }),
    querySelector: () => null,
  }
  Object.defineProperty(global, 'navigator', {
    configurable: true,
    value: { mediaDevices: devices },
  })
  Object.defineProperty(global, 'performance', { configurable: true, value: { now: () => now } })
  const buttons = new Map()
  const layer = { source: 'Grid' }
  const api = {
    p: {},
    layer: () => layer,
    button: (_, name, click) => buttons.set(name, click),
    el: () => ({ style: {}, setAttribute() {}, getContext: () => context }),
    row() {},
    field() {},
    toggle() {},
    invalidate() {},
    change(fn) {
      fn()
      api.ui()
    },
    ui() {
      buttons.clear()
      cameraTools(api)
    },
    say: assert.fail,
  }
  api.ui()
  buttons.get('Interactive projection')()
  assert.equal(layer.source, 'Interactive')
  assert.equal(requests, 0)
  assert.equal(readMotion(), null)
  const pending = buttons.get('Start camera')()
  buttons.get('Cancel camera')()
  permit(stream)
  await pending
  assert.equal(stopped, 1)
  assert.deepEqual(readMotion(), [])
  const started = buttons.get('Start camera')()
  permit(stream)
  await started
  assert.equal(requests, 2)
  assert.deepEqual(readMotion(), [])
  now += 2100
  video.currentTime++
  pixels = scene()
  assert.equal(bits(readMotion(), 58, 8), 3)
  assert.deepEqual(Object.keys(api.p.interaction).sort(), ['mirror', 'mode', 'sensitivity'])
  track.muted = true
  track.onmute()
  assert.deepEqual(readMotion(), [])
  track.muted = false
  video.currentTime++
  now += 80
  assert.equal(bits(readMotion(), 58, 8), 1)
  now += 500
  assert.deepEqual(readMotion(), []) // stalled video
  buttons.get('Reset view')()
  assert.deepEqual(readMotion(), [])
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(stopped, 2)
  assert.equal(video.srcObject, null)
  assert.deepEqual(readMotion(), [])
  now += 1100
  assert.equal(readMotion(), null)
  const restart = buttons.get('Start camera')()
  permit(stream)
  await restart
  buttons.get('Stop camera')()
  assert.equal(stopped, 3)
  assert.deepEqual(readMotion(), [])
  let warning
  api.say = (message) => {
    warning = message
  }
  devices.getUserMedia = async () => {
    throw new DOMException('blocked', 'NotAllowedError')
  }
  await buttons.get('Start camera')()
  assert.match(warning, /denied/)
  assert(buttons.has('Start camera'))
  assert.equal(video.srcObject, null)
}

async function pixelsTest(packets) {
  const browser = await require('playwright').chromium.launch()
  try {
    const page = await browser.newPage()
    const result = await page.evaluate(
      async ({ renderer, packets }) => {
        const { drawInteraction, modes, partyModes } = await import(renderer)
        const canvas = document.createElement('canvas')
        canvas.width = 1280
        canvas.height = 720
        const c = canvas.getContext('2d', { willReadFrequently: true })
        const { first, still, moved, gone, hand } = packets
        const results = []
        for (const mode of modes) {
          function render(motion, time, bands, reactive = true) {
            c.clearRect(0, 0, 1280, 720)
            drawInteraction(c, {}, time, { motion, bands }, 0, reactive, mode)
            const rgba = c.getImageData(0, 0, 1280, 720).data
            let lit = 0,
              sum = 0
            for (let i = 0; i < rgba.length; i += 4) {
              if (Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) <= 22) continue
              lit++
              sum += i
            }
            return { lit, sum }
          }
          const a = render(first, 1000)
          const repeat = render(first, 1000)
          const b = render(mode === 'Hand geometry' ? hand : moved, 1100)
          const stale = render(mode === 'Hand geometry' ? hand : moved, 1700)
          const cleared = render([], 1800)
          const blank = render(gone, 1100)
          render([], 1200)
          const quiet = render(still, 1000)
          const bad = render([1, 2], 1300)
          const loud = { kick: 1, hat: .8 }
          const pump = render(first, 1000, loud)
          const muted = render(first, 1000, loud, false)
          results.push({ mode, a, repeat, b, cleared, stale, blank, quiet, bad,
            party: partyModes.includes(mode), pump, muted })
        }
        return results
      },
      { renderer, packets },
    )
    for (const { mode, a, repeat, b, cleared, stale, blank, quiet, bad, party, pump, muted } of result) {
      if (party) {
        assert.notEqual(pump.sum, a.sum, mode)
        assert.deepEqual(muted, a, mode)
      }
      assert(a.lit > 100, mode)
      assert.deepEqual(a, repeat, mode)
      assert.notEqual(b.sum, a.sum, mode)
      assert.notEqual(b.sum, blank.sum, mode)
      assert.equal(cleared.lit + stale.lit + bad.lit, 0, mode)
      if (mode === 'Particles' || mode === 'Ripple water') assert.notEqual(a.sum, quiet.sum, mode)
    }
    console.log('Pixel checks passed for', result.map((x) => x.mode).join(', '))
  } finally {
    await browser.close()
  }
}

async function main() {
  const module = await import(camera)
  const packets = trackTests(module.tracker)
  if (process.argv.includes('--render')) await pixelsTest(packets)
  await cameraTests(module)
  console.log('Synthetic tracking and camera lifecycle passed')
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
