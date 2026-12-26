// Disposable local studio + simulated Cast launch. No TV or internet required.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const url = process.env.PROMIN_TEST_URL
const dir = process.env.PROMIN_DATA
const file = (name) => path.join(dir, name)
const read = (name) => JSON.parse(fs.readFileSync(file(name), 'utf8'))
const send = (endpoint, data) =>
  fetch(url + endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
;(async () => {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/\d+\/$/)
  assert.equal(fs.readFileSync(file('url'), 'utf8').trim(), url)
  assert(!fs.existsSync(file('room.json')) && !fs.existsSync(file('cast.json')))
  const device = {
    id: 'screen',
    host: '127.0.0.1',
    name: 'Test projector',
    active: false,
    output: 1,
    state: 'Available',
  }
  const status = () =>
    fs.writeFileSync(file('cast.json'), JSON.stringify({ updated: Date.now(), devices: [device] }))
  status()
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    const receiver = await browser.newPage()
    await receiver.addInitScript(() => {
      window.uploads = 0
      window.patterns = 0
      window.mapped = 0
      const draw = WebGLRenderingContext.prototype.drawArrays
      WebGLRenderingContext.prototype.drawArrays = function (...args) {
        if (this.getParameter(this.FRAMEBUFFER_BINDING)) window.patterns++
        else window.mapped++
        return draw.apply(this, args)
      }
      const upload = WebGLRenderingContext.prototype.texImage2D
      WebGLRenderingContext.prototype.texImage2D = function (...args) {
        window.uploads++
        return upload.apply(this, args)
      }
    })
    const errors = []
    for (const tab of [page, receiver]) {
      tab.setDefaultTimeout(8000)
      tab.on('pageerror', (e) => errors.push(e.message))
    }
    await page.goto(url)
    const click = (id) => page.locator('#' + id).click()
    await click('grid')
    await page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    await click('deploy')
    await page.getByLabel(/Test projector/).check()
    await page.getByRole('button', { name: 'Cast live' }).click()
    await page.locator('#panel').waitFor({ state: 'hidden' })
    const cmd = read('request.json')
    assert.equal(cmd.action, 'live')
    assert.equal(cmd.output, 1)
    assert.equal(fs.readdirSync(file('media')).length, 0)
    const live = new URL('/live/' + cmd.sessions.screen + '/', url)
    device.active = device.live = true
    status()
    assert.equal((await fetch(new URL('/live/invalid/events', url))).status, 404)
    await receiver.goto(live.href)
    await page.waitForFunction(() => document.querySelector('#deploy').textContent.includes('fps'))
    const lit = (expected) =>
      receiver.waitForFunction((expected) => {
        const gl = document.querySelector('canvas').getContext('webgl')
        const px = new Uint8Array(4 * 75 * 75)
        gl.readPixels(120, 720 - 185, 75, 75, gl.RGBA, gl.UNSIGNED_BYTE, px)
        return expected === px.some((v, i) => i % 4 !== 3 && v > 30)
      }, expected)
    await lit(true)
    const before = read('room.json')
    const box = await page.locator('#handles').boundingBox()
    const x = box.x + box.width * 0.09,
      y = box.y + box.height * 0.14
    const touch = await page.context().newCDPSession(page)
    const finger = (type, dx, dy) =>
      touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y: y + dy, radiusX: 9, radiusY: 9 }],
      })
    await finger('touchStart', 0, 0)
    await finger('touchMove', 54, 34)
    await lit(false)
    assert.deepEqual(read('room.json'), before, 'drag must stay in memory until pointer up')
    await finger('touchEnd')
    await page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    assert.equal(read('room.json').rev, before.rev + 1)
    assert.equal(await (await send('preview', { project: before })).json(), null)
    await click('undo')
    await lit(true)
    await page.getByRole('button', { name: 'Realign room' }).click()
    const pad = await page.locator('#panel canvas').boundingBox()
    await page.mouse.move(pad.x + 3, pad.y + 3)
    await page.mouse.down()
    await page.mouse.move(pad.x + 70, pad.y + 48)
    await lit(false)
    await page.mouse.up()
    await page.getByRole('button', { name: 'Close' }).click()
    await lit(true)
    await click('perform')
    const brightness = page.getByLabel(/Master brightness/)
    const saved = read('room.json')
    await brightness.evaluate((input) => {
      input.value = '0'
      input.dispatchEvent(new Event('input'))
    })
    await lit(false)
    assert.deepEqual(read('room.json'), saved)
    await brightness.dispatchEvent('change')
    await page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    assert.equal(read('room.json').intensity, 0)
    await click('undo')
    await lit(true)
    await send('preview', { level: 0.75 })
    assert.equal((await (await fetch(url + 'state')).json()).level, 0.75)
    await click('black')
    await lit(false)
    await click('black')
    await lit(true)
    assert.equal(await receiver.evaluate(() => window.uploads), 1, 'reuse the grid while mapping')
    await click('map')
    await click('grid')
    await receiver.waitForFunction(() => window.patterns > 3)
    await click('create')
    await page.getByText(/Browse library/).click()
    await page.locator('.library button').getByText('Solid', { exact: true }).click()
    await page.getByLabel('Ink').fill('#406080')
    await click('perform')
    const expectColor = (tab, rgb) =>
      tab.waitForFunction((expected) => {
        const gl = document.querySelector('canvas').getContext('webgl')
        const px = new Uint8Array(4)
        gl.readPixels(
          gl.drawingBufferWidth / 2,
          gl.drawingBufferHeight / 2,
          1,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          px,
        )
        return expected.every((value, i) => Math.abs(value - px[i]) < 2)
      }, rgb)
    await expectColor(receiver, [64, 96, 128])
    await page.getByRole('button', { name: 'Vivid' }).click()
    await expectColor(receiver, [76, 129, 182])
    await expectColor(page, [76, 129, 182])
    assert.equal(read('room.json').intensity, 2)
    assert.equal(read('room.json').saturation, 1.25)
    const saturation = page.getByLabel(/Saturation/)
    await saturation.evaluate((input) => {
      input.value = '0'
      input.dispatchEvent(new Event('input'))
    })
    await expectColor(receiver, [122, 122, 122])
    assert.equal(read('room.json').saturation, 1.25)
    await saturation.dispatchEvent('change')
    await page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    await click('undo')
    await expectColor(receiver, [76, 129, 182])
    await click('black')
    await expectColor(receiver, [0, 0, 0])
    await click('black')
    await expectColor(receiver, [76, 129, 182])
    await page.getByRole('button', { name: 'Original' }).click()
    await expectColor(receiver, [64, 96, 128])
    // Ten mapped surfaces should require only two animated source draws.
    const wall = await receiver.evaluate(async () => {
      const { renderer, defaults } = await import('/live/engine.js')
      const { patterns } = await import('/live/patterns.js')
      const canvas = document.createElement('canvas')
      const render = renderer(canvas, () => {}, patterns)
      const gl = canvas.getContext('webgl')
      const room = defaults()
      room.surfaces = Array.from({ length: 10 }, (_, i) => {
        const x = (i % 5) * 0.2,
          y = Math.floor(i / 5) * 0.5
        const id = String(i)
        room.scenes[0].layers[id] = { source: 'Contour' }
        return {
          id,
          points: [
            [x, y],
            [x + 0.18, y],
            [x + 0.18, y + 0.45],
            [x, y + 0.45],
          ],
        }
      })
      const results = []
      for (const source of ['Aurora', 'Orbit', 'Prism']) {
        room.scenes[0].layers['0'].source = source
        const snapshot = structuredClone(room)
        if (source === 'Orbit') snapshot.scenes[0].layers['5'].opacity = 0.5
        const before = window.mapped
        const frame = (t) => {
          const start = window.patterns
          render(snapshot, room.start + t, 1)
          const px = new Uint8Array(180 * 180 * 4)
          gl.readPixels(15, 490, 180, 180, gl.RGBA, gl.UNSIGNED_BYTE, px)
          return { draws: window.patterns - start, px }
        }
        const a = frame(0),
          b = frame(500)
        results.push([
          source,
          a.draws,
          b.draws,
          window.mapped - before,
          a.px.some((v, i) => Math.abs(v - b.px[i]) > 30),
          gl.getError(),
        ])
      }
      return results
    })
    assert.deepEqual(
      wall,
      ['Aurora', 'Orbit', 'Prism'].map((source) => [
        source,
        2,
        2,
        source === 'Orbit' ? 8 : 4,
        true,
        0,
      ]),
    )
    // Some Cast decoders report playback but expose black pixels to WebGL.
    // Require the receiver to map both colors and loop across a partial page.
    const video = require('node:child_process').execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=red:s=96x160:r=30:d=1',
      '-f',
      'lavfi',
      '-i',
      'color=blue:s=96x160:r=30:d=0.5',
      '-filter_complex',
      '[0:v][1:v]concat=n=2:v=1:a=0',
      '-an',
      '-c:v',
      'libvpx',
      '-f',
      'webm',
      'pipe:1',
    ])
    const clip = await (await fetch(url + 'upload/webm', { method: 'POST', body: video })).json()
    const manifest = new URL('frames/' + clip, live)
    assert.equal((await fetch(manifest)).status, 200)
    assert.equal(await (await fetch(manifest)).json(), 45)
    assert.equal((await fetch(new URL('/live/invalid/frames/' + clip, url))).status, 404)
    const room = read('room.json')
    room.scenes[room.active].layers.first = { source: clip, fit: 'Stretch' }
    await receiver.evaluate(() => {
      const upload = WebGLRenderingContext.prototype.texImage2D
      WebGLRenderingContext.prototype.texImage2D = function (...args) {
        if (args.at(-1) instanceof HTMLVideoElement) throw Error('native video is not readable')
        return upload.apply(this, args)
      }
    })
    assert((await send('state', room)).ok)
    for (const channel of [0, 2, 0]) {
      await receiver.waitForFunction((c) => {
        const gl = document.querySelector('canvas').getContext('webgl')
        const px = new Uint8Array(4)
        gl.readPixels(
          gl.drawingBufferWidth / 2,
          gl.drawingBufferHeight / 2,
          1,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          px,
        )
        return px[c] > 170 && px[2 - c] < 45
      }, channel)
    }
    // Ten distinct looping videos must not upload every page on every pass.
    const loop = require('node:child_process').execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=96x160:r=30:d=6',
      '-an',
      '-c:v',
      'libvpx',
      '-f',
      'webm',
      'pipe:1',
    ])
    const videos = await Promise.all(
      Array.from({ length: 10 }, async () =>
        (await fetch(url + 'upload/webm', { method: 'POST', body: loop })).json(),
      ),
    )
    const media = (await (await fetch(url + 'state')).json()).media
    const replay = await receiver.evaluate(
      async ({ videos, media }) => {
        const { renderer, defaults } = await import('/live/engine.js')
        const c = document.createElement('canvas')
        const draw = renderer(
          c,
          (file) => media + '/' + file,
          () => () => new Map(),
        )
        const p = defaults()
        p.surfaces = videos.map((source, i) => {
          const x = (i % 5) * 0.2,
            y = Math.floor(i / 5) * 0.5,
            id = String(i)
          p.scenes[0].layers[id] = { source, fit: 'Stretch' }
          return {
            id,
            points: [
              [x, y],
              [x + 0.19, y],
              [x + 0.19, y + 0.48],
              [x, y + 0.48],
            ],
          }
        })
        const gl = c.getContext('webgl')
        let uploads = 0,
          detailed = 0
        const put = gl.texImage2D.bind(gl)
        gl.texImage2D = (...args) => {
          uploads++
          // Ten equal areas should each get 128px on the long edge,
          // packed into 12 × 10 frames per 16-bit JPEG texture.
          if (args[4] === gl.UNSIGNED_SHORT_5_6_5 && args[5].naturalHeight === 1280) detailed++
          put(...args)
        }
        const step = (t) => draw(p, p.start + t, 1)
        const start = performance.now()
        while (step(0) !== 10 && performance.now() - start < 12000)
          await new Promise((r) => setTimeout(r, 60))
        const playing = step(0)
        for (let t = 0; t < 6000; t += 500) {
          step(t)
          await new Promise((r) => setTimeout(r, 75))
          step(t)
        }
        const sample = (time) => {
          step(time)
          return videos.map((_, i) => {
            const x = (i % 5) * 256,
              y = i < 5 ? 360 : 0
            const pixels = new Uint8Array(128 * 256 * 4)
            gl.readPixels(x + 50, y + 48, 128, 256, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
            return pixels
          })
        }
        const first = sample(6100),
          second = sample(10700)
        const moving = first.filter((a, i) =>
          a.some((value, j) => Math.abs(value - second[i][j]) > 40),
        ).length
        const warm = uploads
        for (let t = 6000; t < 12000; t += 100) step(t)
        // A translucent second surface must restore blending after an opaque one.
        p.scenes[0].layers['1'].opacity = 0.5
        const faded = sample(6100)[1]
        const bright = first[1].findIndex((v, i) => i % 4 !== 3 && v > 200)
        const fades = bright >= 0 && Math.abs(faded[bright] - first[1][bright] / 2) <= 2
        return {
          moving,
          playing,
          warm,
          detailed,
          fades,
          error: gl.getError(),
          repeat: uploads - warm,
        }
      },
      { videos, media },
    )
    assert.equal(replay.playing, 10)
    assert.equal(replay.moving, 10)
    assert.equal(replay.warm, 20)
    assert.equal(replay.repeat, 0)
    assert.equal(replay.error, 0)
    assert.equal(replay.detailed, 20)
    assert.equal(replay.fades, true)
    status()
    await click('deploy')
    await page.getByRole('button', { name: 'Stop' }).click()
    await page.getByText('Command sent').waitFor()
    assert.equal((await fetch(new URL('events', live))).status, 404)
    assert.deepEqual(errors, [])
    console.log(
      'Live casting, mid-drag pixels, saved revision, picture controls, undo, blackout and revocation passed',
    )
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
