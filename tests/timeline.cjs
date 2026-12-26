// node tests/timeline.cjs [--render]   No server, room or output needed.
const assert = require('node:assert/strict')
const path = require('node:path')
const web = path.resolve(__dirname, '../web')

async function run() {
  const { validateSchedule, newYearShow } = await import('../web/timeline.js')
  const scenes = ['a', 'b'].map(timelineId => ({ timelineId, layers: { s: { source: 'Orbit' } } }))
  const now = Date.parse('2026-06-06T12:00Z')
  const cues = newYearShow(now, scenes)
  const valid = (list, repeat = 0) => validateSchedule(list, scenes, repeat, [])
  assert.equal(cues[1].at, Date.parse('2027-01-01T03:55Z'))
  assert.equal(valid(cues), '')
  assert.equal(valid(cues, 86400000), '')
  assert.match(valid([cues[0], cues[0]]), /finish/)
  assert.match(valid([{ ...cues[0], sceneId: 'z' }]), /existing/)
  assert.match(valid([cues[1], { ...cues[2], at: cues[1].at + 359999 }]), /finish/)
  assert.match(valid([{ ...cues[0], transition: { type: 'zoom', ms: 0 } }]), /duration/)
  assert.match(valid([cues[0], { ...cues[2], at: cues[0].at + 86400000 }], 86400000), /repeat/)
  scenes[0].layers.s.source = '99.mp4'
  assert.match(valid(cues), /Missing source/)
  if (process.argv.includes('--render')) await render()
  console.log('Timeline checks passed')
}

async function render() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 830 }, timezoneId: 'America/Halifax' })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('**/*', route => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (/^[\w-]+\.(js|css)$/.test(file)) return route.fulfill({ path: path.join(web, file) })
      if (file) return route.fulfill({ status: 404 })
      return route.fulfill({ contentType: 'text/html', body: `
        <link rel="stylesheet" href="style.css"><link rel="stylesheet" href="timeline.css">
        <div id="side"></div><dialog id="panel"><div id="content"></div></dialog>
        <script type="module">
          import { timelineTools } from './timeline.js'
          import { defaults } from './engine.js'
          const p = window.project = defaults()
          const el = (tag, parent, text) => {
            const n = document.createElement(tag)
            n.textContent = text ?? ''
            parent.append(n)
            return n
          }
          function ui() {
            side.replaceChildren()
            timelineTools({ p, el, side, content, panel, view: 1, media: 'media',
              now: () => Date.parse('2026-06-06T12:00Z'), say: msg => { throw Error(msg) },
              dialog() { content.replaceChildren(); panel.showModal() },
              change(fn) { fn(); ui() },
              row(parent) { const n = el('div', parent); n.className = 'row'; return n },
              button(parent, label, fn, on) {
                const b = el('button', parent, label)
                b.onclick = fn
                b.classList.toggle('on', !!on)
                return b
              },
            })
          }
          ui()
        </script>` })
    })
    await page.goto('http://localhost/')
    const button = name => page.getByRole('button', { name, exact: true })
    const click = name => button(name).click()
    const project = () => page.evaluate(() => window.project)
    const before = await project()
    await click('Open timeline')
    await click('Aurora')
    await button('Orbit').dragTo(page.locator('.tl-track'), { targetPosition: { x: 410, y: 30 } })
    assert.equal(await page.locator('.tl-cue').count(), 2)
    const at = page.getByLabel('Cue time')
    const original = await at.inputValue()
    const b = await page.locator('.tl-cue.on').boundingBox()
    await page.mouse.move(b.x + 10, b.y + 15)
    await page.mouse.down()
    await page.mouse.move(b.x + 80, b.y + 15, { steps: 5 })
    await page.mouse.up()
    assert.notEqual(await at.inputValue(), original)
    await page.getByLabel('Transition').selectOption('tunnel')
    await page.getByLabel('Repeat').selectOption('86400000')
    await click('Rehearse')
    await page.locator('.tl-preview output').filter({ hasText: 'Local rehearsal' }).waitFor()
    await page.getByLabel('Speed').selectOption('60')
    await click('Pause')
    await click('End rehearsal')
    assert.deepEqual(await project(), before)
    await page.getByLabel('Template name').fill('Matinee')
    await click('Save template')
    assert.equal((await project()).showTemplates[0].cues[1].transition.type, 'tunnel')
    await click('Open timeline')
    await page.getByLabel('Load template').selectOption('nye')
    await page.setViewportSize({ width: 375, height: 790 })
    assert(await page.locator('#panel').evaluate(n => n.scrollWidth <= n.clientWidth))
    await click('Rehearse')
    await page.getByLabel('Rehearsal position').evaluate(n => {
      n.value = +n.min + 895000
      n.dispatchEvent(new Event('input'))
    })
    await page.locator('.tl-preview output').filter({ hasText: 'New Year' }).waitFor()
    await click('End rehearsal')
    await page.getByLabel('Load template').selectOption('0')
    await click('Arm timeline')
    const armed = await project()
    assert.equal(armed.timeline.armed, true)
    assert.equal(armed.timeline.repeatMs, 86400000)
    assert.equal(armed.nextScene, 0)
    assert.equal(armed.timeline.cues[0].at, Date.parse('2027-01-01T03:45Z'))
    await click('Disarm timeline')
    assert.equal((await project()).timeline.armed, false)
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
}
run().catch(err => { console.error(err); process.exitCode = 1 })
