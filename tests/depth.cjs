// Isolated projector/camera simulation. No controller or camera access.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage()
    await page.route('**/*', route => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (!file) return route.fulfill({ contentType: 'text/html', body: '<aside></aside><dialog><div></div></dialog>' })
      if (!/^[a-z-]+\.js$/.test(file)) return route.abort()
      return route.fulfill({ path: path.join(__dirname, '../web', file) })
    })
    await page.goto('http://localhost/')
    const result = await page.evaluate(async () => {
      const { defaults, pattern, renderer } = await import('./engine.js')
      const { mapTools } = await import('./map-tools.js')
      const { patterns } = await import('./patterns.js')
      const { decoder } = await import('./depth.js')
      const p = defaults(), panel = document.querySelector('dialog'), content = panel.firstChild
      const screen = document.createElement('canvas')
      screen.width = 1280
      screen.height = 720
      let stopped = false, frames = 0, url, restored = false
      Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => screen.captureStream() } })
      const original = CanvasRenderingContext2D.prototype.drawImage
      CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
        if (!(image instanceof HTMLVideoElement)) return original.call(this, image, ...args)
        original.call(this, screen, ...args)
        // A rectangular foreground patch shifts right in the camera.
        original.call(this, screen, 400, 180, 480, 360, 324, 135, 360, 270)
      }
      const wait = window.setTimeout
      window.setTimeout = fn => wait(fn, 1)
      const el = (tag, parent, text = '') => {
        const node = document.createElement(tag)
        node.textContent = text
        parent.append(node)
        return node
      }
      mapTools({
        p, panel, content, side: document.querySelector('aside'), el,
        row: parent => el('div', parent), dialog: () => panel.showModal(),
        surface: () => p.surfaces[0], scene: () => p.scenes[0], change: fn => fn(),
        button(parent, label, fn) {
          const b = el('button', parent, label)
          b.onclick = fn
          return b
        },
        previewMapping(draft) {
          if (!draft) return restored = true
          const last = draft.surfaces.at(-1)
          if (last.output !== 1 || draft.surfaces[0] !== p.surfaces[0]) throw Error('Shared output changed')
          pattern(screen.getContext('2d'), draft.scenes[0].layers[last.id], 0)
          frames++
        },
        async request(endpoint, blob) {
          if (endpoint !== 'upload/png' || blob.type !== 'image/png') throw Error('Wrong upload')
          url = URL.createObjectURL(blob)
          return 'depth.png'
        },
      })
      const click = label => [...document.querySelectorAll('button')].find(b => b.textContent === label).onclick()
      click('Depth wave')
      screen.getContext('2d').fillRect(0, 0, 1, 1)
      const play = click('Start camera')
      wait(() => screen.getContext('2d').fillRect(0, 0, 1, 1), 100)
      await play
      const track = document.querySelector('video').srcObject.getVideoTracks()[0]
      await click('Scan surface')
      stopped = track.readyState === 'ended'
      if (content.lastChild.hidden) throw Error(content.innerText)
      const ctx = content.querySelector('canvas').getContext('2d')
      const sample = x => ctx.getImageData(x, 32, 1, 1).data[0]
      await click('Apply depth wave')
      const levels = []
      for (const receiver of [false, true]) {
        const canvas = document.createElement('canvas')
        const draw = renderer(canvas, () => url, receiver ? patterns : undefined)
        const gl = canvas.getContext('webgl')
        draw(p, p.start, 1)
        await new Promise(resolve => wait(resolve, 100))
        for (const ms of [0, 2500]) {
          draw(p, p.start + ms, 1)
          const pixel = new Uint8Array(4)
          gl.readPixels(640, 360, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
          levels.push(Math.max(...pixel.slice(0, 3)))
        }
      }
      const dark = decoder(100, 100)
      dark.pair(new Uint8Array(10000), new Uint8Array(10000))
      try { dark.result() } catch (e) {
        return { frames, stopped, restored, foreground: sample(64), background: sample(10), levels, error: e.message }
      }
    })
    assert.equal(result.frames, 26)
    assert.ok(result.stopped && result.restored)
    assert.match(result.error, /Too few/)
    assert.ok(result.foreground > result.background + 150, JSON.stringify(result))
    for (const i of [0, 2]) assert.ok(result.levels[i] > result.levels[i + 1] + 30, JSON.stringify(result))
    console.log('Depth scan, camera cleanup, PNG application and both WebGL renderers passed')
  } finally {
    await browser.close()
  }
})()
