// node tests/fx.cjs with Playwright and Chromium. All media and pages are local fixtures.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const path = require('node:path')

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', line => { if (line.text().includes('GL_INVALID')) errors.push(line.text()) })
    await page.route('http://promin.test/**', route => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (!file) return route.fulfill({ contentType: 'text/html', body: '<main></main>' })
      if (file === 'blue.svg') return route.fulfill({ contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="36"><rect width="64" height="36" fill="blue"/></svg>' })
      if (!/^[a-z-]+\.js$/.test(file)) return route.abort()
      return route.fulfill({ path: path.join(__dirname, '..', 'web', file), contentType: 'text/javascript' })
    })
    await page.goto('http://promin.test/')
    const result = await page.evaluate(async () => {
      const { renderer, defaults, full } = await import('./engine.js')
      const { effectNames, rackSteps, sceneMixer } = await import('./fx.js')
      const { fxTools } = await import('./fx-tools.js')
      const { patterns } = await import('./patterns.js')
      const check = (ok, message) => { if (!ok) throw Error(message) }
      const side = document.querySelector('main'), project = {}
      const el = (tag, parent, text = '') => {
        const node = document.createElement(tag)
        parent.append(node)
        node.textContent = text
        return node
      }
      function ui() {
        side.replaceChildren()
        fxTools({ p: project, side, el, field() {}, row: box => el('div', box),
          button(box, name, fn) {
            const button = el('button', box, name)
            button.onclick = fn
            return button
          },
          change(fn) { fn(); ui() },
          say() {},
        })
      }
      const click = text => [...side.querySelectorAll('button')].find(b => b.textContent === text).click()
      ui()
      click('Add effect')
      check(project.fx[0].type === 'RGB split', 'add effect')
      side.querySelector('input').value = 'Live'
      click('Save rack preset')
      click('Bypass')
      check(project.fx[0].off && !project.fxPresets[0].fx[0].off, 'independent saved preset')
      click('Clear rack')
      side.querySelector('select').value = 'Live'
      click('Load preset')
      check(project.fx.length === 1 && !project.fx[0].off, 'recall')
      const audio = { fx: [{ type: 'Bloom', amount: .6, band: 'kick' }], pad: 'VHS' }
      const steps = rackSteps(audio, { bands: { kick: .5 } })
      check(steps[0].amount === .3 && steps[1].type === 'VHS', 'pad and band')
      const p = defaults()
      p.start = 0
      p.surfaces[0].points = full
      const red = { source: 'Solid', color: '#ff0000' }
      const blue = { source: 'Solid', color: '#0000ff' }
      p.scenes[0].layers.first = red
      p.scenes[1].layers.first = blue
      p.scenes[2].layers.first = { source: 'blue.svg' }
      const mixer = sceneMixer()
      mixer(p, 0, {})
      const beat = mixer({ ...p, active: 1, start: 100, transition: { type: 'zoom', beats: 2 } },
        600, { tempo: 120 })
      check(beat.amount === .5, 'beat duration')
      for (const cast of [false, true]) {
        const canvas = document.createElement('canvas')
        const requests = []
        const draw = renderer(canvas, name => { requests.push(name); return name + '?cast=' + cast }, cast ? patterns : undefined)
        canvas.width = 320
        canvas.height = 180
        const gl = canvas.getContext('webgl')
        let allocations = 0
        const create = gl.createFramebuffer.bind(gl)
        gl.createFramebuffer = () => { allocations++; return create() }
        const frame = (room, t, x = 160) => {
          draw(room, t, 1, 0, false, { bands: { kick: .5 } })
          const px = new Uint8Array(4)
          gl.readPixels(x, 90, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
          check(!gl.getError(), 'GL error ' + JSON.stringify(room.fx))
          return Array.from(px).slice(0, 3)
        }
        const expect = (px, rgb, name) =>
          check(px.every((c, i) => Math.abs(c - rgb[i]) <= 2), name + ': ' + px)
        expect(frame(p, 0), [255,0,0], 'original')
        frame({ ...p, fx: [{ type: 'Bloom', amount: 0 }] }, 1)
        check(!allocations, 'bypass allocated render targets')
        const mix = { index: 1, amount: .25 }
        expect(frame({ ...p, mix }, 10), [191,0,64], 'manual')
        expect(frame({ ...p, mix: { ...mix, amount: 1 } }, 20), [0,0,255], 'manual endpoint')
        for (const type of ['crossfade','liquid','particle','tunnel','kaleidoscope','zoom']) {
          frame({ ...p, transition: null }, 0)
          const next = { ...p, active: 1, start: 100, transition: { type, ms: 1000 } }
          expect(frame(next, 100), [255,0,0], type + ' start')
          const mid = frame(next, 600)
          if (type === 'crossfade') expect(mid, [128,0,128], type)
          check(mid[0]+mid[2] > 240, 'dark transition ' + type)
          expect(frame(next, 1100), [0,0,255], type + ' end')
        }
        const swap = { type: 'Color replacement', amount: 1 }
        const back = { ...swap, from: '#00ffff', to: '#00ff00' }
        const fx = [swap,back]
        expect(frame({ ...p, transition: null, fx }, 20), [0,255,0], 'rack order')
        expect(frame({ ...p, fx: [back,swap] }, 30), [0,255,255], 'reverse')
        const trail = { ...p, transition: null, fx: [{ type: 'Trails', amount: 1 }] }
        frame(trail, 31)
        const echo = frame({ ...trail, active: 1 }, 32)
        check(echo[0] > 220 && echo[2] > 220, 'no history')
        frame({ ...trail, black: true }, 33)
        expect(frame({ ...trail, active: 1 }, 34), [0,0,255], 'history after blackout')
        const all = effectNames.map(type => ({ type, amount: .75 }))
        frame({ ...p, fx: all }, 100)
        frame({ ...p, fx: all, mix }, 120)
        canvas.width = 288
        frame({ ...p, fx: all }, 140)
        expect(frame({ ...p, fx, mix, black: true }, 160), [0,0,0], 'blackout')
        expect(frame(p, 170), [255,0,0], 'reset')
        const corrected = { ...p, surfaces: [{ ...p.surfaces[0], correction: [.5,1,1,1] }] }
        expect(frame(corrected, 200), [128,0,0], 'surface gain')
        const routed = { ...p, scenes: [{ layers: { first: { ...red, react: true,
          routes: [{ source: 'kick', target: 'opacity', amount: -1 }] } } }] }
        expect(frame(routed, 210), [128,0,0], 'reactive opacity')
        const cue = { ...p, nextScene: 2 }
        expect(frame(cue, 230), [255,0,0], 'preload')
        check(requests.join() === 'blue.svg', 'cue did not preload')
        const show = { ...p, active: 2, start: 240 }
        expect(frame(show, 400), [255,0,0], 'unready media')
        await new Promise(resolve => setTimeout(resolve, 200))
        expect(frame(show, 1000), [128,0,128], 'ready media')
        check(requests.length === 1, 'preloaded media fetched twice')
        const generated = defaults()
        generated.transition = null
        generated.fx = [{ type: 'Dither', amount: .8 }]
        frame(generated, generated.start)
        frame({ ...generated, mix }, generated.start + 500)
        frame({ ...generated, fx: [] }, generated.start + 600)
        if (cast) {
          const wall = defaults()
          wall.transition = null
          wall.surfaces = Array.from({ length: 10 }, (_, i) => {
            wall.scenes[0].layers[i] = { source: 'Contour' }
            return { id: String(i), points: full.map(([x,y]) => [(i+x)/10,y]) }
          })
          const drawArrays = gl.drawArrays.bind(gl)
          let calls = 0
          gl.drawArrays = (...args) => { calls++; drawArrays(...args) }
          frame(wall, wall.start)
          check(calls === 2, 'Cast should batch ten surfaces in two draws, saw ' + calls)
        }
      }
      return effectNames.length
    })
    assert.deepEqual(errors, [])
    console.log(result + ' GPU effects, mixes, preload, blackout and bypass passed on desktop and Cast paths')
  } finally {
    await browser.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
