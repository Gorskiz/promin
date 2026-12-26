// node tests/decks.cjs [--render]   (optional browser test needs Playwright + Chromium)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const read = name => fs.readFileSync(path.join(__dirname, '..', 'web', name), 'utf8')
const code = read('decks.js').replace(/^import .*$/gm, '').replace(/^export /gm, '')
const deck = vm.runInNewContext(code + '\n;({ boundary, grid, choose, describe, automatic, defaults })',
  { effects: ['Pulse', 'Aurora', 'Contour'], festive: [], nyeNames: [] })
const p = {
  bpm: 120, start: 1000, active: 0, assets: [],
  scenes: ['Contour', 'Aurora', 'Pulse', 'Aurora'].map(source =>
    ({ name: source, layers: { wall: { source } } })),
  autoVJ: { duration: 8, energy: 10 },
}
const s = { start: 1000, since: 1000, count: 0, history: [] }
const timing = deck.grid(p, {}, s)
assert.equal(deck.boundary(1300, timing, 0), 1300)
assert.equal(deck.boundary(1300, timing, 1), 1500)
for (const beatAt of [1000, 1500, 2000, 2500]) {
  const g = deck.grid(p, { beatAt, tempo: 120 }, s)
  assert.equal(deck.boundary(beatAt, g, 4), 3000)
}
const pool = deck.describe(p)
assert.equal(deck.choose(pool, 0, deck.defaults, [pool[1]], .1, false), 2)
assert.equal(deck.choose(pool, 0, { ...deck.defaults, collection: 'Christmas' }, [], .5, false), undefined)
let time = 1000
const api = {
  p, now: () => time, queue() {}, previewLive() {},
  go(i) { p.active = i },
}
function tick(t, bands = {}) {
  time = t
  deck.automatic(api, s, time, timing, { bands })
}
tick(1000)
assert.equal(p.nextScene, 1)
tick(9000, { build: 1 })
assert.equal(p.active, 0)
tick(9200, { drop: 1 })
assert.equal(p.nextScene, 2)
tick(9500)
assert.equal(p.active, 2)
assert.equal(p.transition.beats, 1)
p.timeline = { armed: true }
tick(22000)
assert.equal(s.status, 'Paused')
p.timeline.armed = false
p.newYearAt = 310000
tick(23000)
assert.equal(s.status, 'Paused')
delete p.newYearAt
tick(23001)
tick(32000)
assert.equal(p.active, 1)
console.log('Beat grid, scene selection, history, builds, drops and takeover passed')

async function render() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 760 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(4000)
    await page.route('**/*', route => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (!file) return route.fulfill({ contentType: 'text/html', body: `
        <link rel="stylesheet" href="style.css"><link rel="stylesheet" href="decks.css">
        <main><aside id="list"></aside><section id="stage"><div id="viewport"><div id="frame"><canvas id="screen"></canvas></div></div></section>
        <aside id="inspector"></aside></main>` })
      if (!/^[\w-]+\.(js|css)$/.test(file)) return route.abort()
      return route.fulfill({ body: read(file), contentType: file.endsWith('js') ? 'text/javascript' : 'text/css' })
    })
    await page.goto('http://localhost/')
    await page.evaluate(async () => {
      const { defaults, renderer } = await import('./engine.js')
      const { deckTools, deckFrame, stopAutoVJ } = await import('./decks.js')
      const p = window.room = { ...defaults(), bpm: 120, start: 1000 }
      const stage = document.querySelector('canvas')
      const draw = renderer(stage, String)
      const side = document.querySelector('aside#inspector')
      let time = 1100
      const el = (tag, parent, text = '') => {
        const n = document.createElement(tag)
        parent.append(n)
        n.textContent = text
        return n
      }
      const ui = () => { side.replaceChildren(); deckTools(api) }
      const api = {
        p, side, el, stage, ui, view: 1, getClock: () => ({}), now: () => time,
        queue() {}, invalidate() {}, previewLive() {}, say: console.log,
        button(box, text, fn) { const b = el('button', box, text); b.onclick = fn; return b },
        go(index) { p.active = index; p.start = time; ui() },
        change(fn) { fn(); ui() },
      }
      window.tick = t => { time = t; draw(p, t, 1); deckFrame(api) }
      window.stopTransport = stopAutoVJ
      ui()
      tick(time)
    })
    const tick = t => page.evaluate(t => tick(t), t)
    const room = () => page.evaluate(() => room)
    const click = name => page.getByRole('button', { name, exact: true }).click()
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    await page.getByText('Orbit', { exact: true }).click()
    await tick(1200)
    assert.equal((await room()).active, 0)
    assert.equal((await room()).nextScene, 2)
    assert.match(await page.locator('.deck-monitors').innerText(), /Preview · Orbit/)
    await page.getByLabel('Trigger').selectOption('1')
    await click('Take')
    await tick(1499)
    assert.equal((await room()).active, 0)
    await tick(1500)
    assert.equal((await room()).active, 2)
    await click('Take')
    await page.evaluate(() => stopTransport())
    await tick(2000)
    assert.equal((await room()).active, 2, 'Fallback must cancel pending takes')
    await page.getByLabel('Crossfader').fill('42')
    assert.equal((await room()).mix.amount, .42)
    await click('Release')
    await tick(2200)
    assert((await room()).mix.amount < .42)
    await tick(2450)
    assert.equal((await room()).mix, undefined)
    await page.getByLabel('Trigger').selectOption('0')
    const pad = page.getByRole('button', { name: 'RGB split' })
    await pad.focus()
    await page.keyboard.down('Space')
    assert.equal((await room()).pad, 'RGB split')
    await page.keyboard.up('Space')
    assert.equal((await room()).pad, undefined)
    await click('Blackout')
    assert.equal((await room()).black, true)
    await click('Restore')
    await click('Tap BPM')
    await tick(3050)
    await click('Tap BPM')
    assert.equal((await room()).bpm, 100)
    await page.getByText('Auto VJ settings').click()
    await page.getByLabel('Preset').selectOption('Afterhours')
    assert.equal((await room()).autoVJ.genre, 'Ambient')
    await click('Start Auto VJ')
    await tick(3200)
    await page.evaluate(() => document.querySelector('#decks').remove())
    await tick(55000)
    assert.notEqual((await room()).active, 2)
    await page.evaluate(() => stopTransport())
    assert.deepEqual(errors, [])
    console.log('Mobile controls, preview, quantization, release, FX, blackout, tap and Auto VJ passed')
  } finally {
    await browser.close()
  }
}
if (process.argv.includes('--render')) render().catch(e => { console.error(e); process.exitCode = 1 })
