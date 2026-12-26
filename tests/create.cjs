// Disposable local room. Numeric bass samples simulate analysis without capturing audio.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.PROMIN_TEST_URL
;(async () => {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/\d+\/$/)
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
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(8000)
    const state = async () => await (await fetch(url + 'state')).json()
    assert.equal((await state()).project.rev, 0)
    await page.goto(url)
    const saved = () =>
      page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    await page.locator('.corners button').first().waitFor()
    await saved()
    const beats = await page.evaluate(async () => {
      const { BeatTracker } = await import('./beat.js')
      return [90, 120, 145, 174].map((bpm) => {
        const tracker = new BeatTracker()
        let next = 1000,
          sample
        for (let t = 1000; t < 9000; t += 33) {
          const hit = t >= next
          if (hit) next += 60000 / bpm
          sample = tracker.sample(t, hit ? 0.88 : 0.05)
        }
        return [bpm, sample.tempo, tracker.sample(12000, 0).tempo]
      })
    })
    for (const [bpm, got, expired] of beats) {
      assert(Math.abs(got - bpm) <= 2, JSON.stringify(beats))
      assert.equal(expired, 0)
    }
    const loops = await page.evaluate(async () => {
      const { nyeNames } = await import('./nye.js')
      const { defaults, renderer, festive } = await import('./engine.js')
      const canvas = document.createElement('canvas')
      const draw = renderer(canvas, () => '/santa.png?import')
      canvas.width = 320
      canvas.height = 180
      const room = defaults()
      const layer = room.scenes[0].layers.first
      function frame(offset, level = 0) {
        draw(room, room.start + offset, 0, level)
        return canvas.toDataURL()
      }
      const results = []
      for (const source of [...festive, ...nyeNames, '123.png']) {
        layer.source = source
        layer.react = true
        const cold = frame(0)
        if (source === 'Santa Shuffle' || source === '123.png') {
          for (let i = 0; i < 60 && frame(0) === cold; i++)
            await new Promise(requestAnimationFrame)
          if (frame(0) === cold) throw Error('Missing Santa texture ' + source)
        }
        const quiet = frame(0)
        const wraps = quiet === frame(8000)
        const moves = source === '123.png' || quiet !== frame(350)
        const reacts = quiet !== frame(0, 1)
        layer.react = false
        results.push({ source, wraps, moves, reacts, fixed: frame(0, 1) === quiet })
      }
      return results
    })
    for (const result of loops)
      assert(result.wraps && result.moves && result.reacts && result.fixed, JSON.stringify(result))
    const before = (await state()).project
    const arrow = page.locator('.steps button').last()
    for (const btn of [arrow, page.locator('.corners button').first()]) {
      const box = await btn.boundingBox()
      assert(box.width >= 52 && box.height >= 52)
      assert.equal(await btn.evaluate((el) => getComputedStyle(el).touchAction), 'manipulation')
    }
    await arrow.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const box = await arrow.boundingBox()
    for (let i = 0; i < 6; i++)
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await saved()
    assert.equal(await page.evaluate(() => visualViewport.scale), 1)
    const p = (await state()).project
    assert(
      Math.abs((p.surfaces[0].points[0][0] - before.surfaces[0].points[0][0]) * 1280 - 6) < 1e-6,
    )
    const red = require('node:child_process').execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=red:s=64x64:r=30:d=1',
      '-an',
      '-c:v',
      'libvpx',
      '-f',
      'webm',
      'pipe:1',
    ])
    const clip = await (await fetch(url + 'upload/webm', { method: 'POST', body: red })).json()
    p.assets = [
      {
        file: clip,
        name: 'Orbit loop',
        group: 'Studio',
        portrait: true,
        beats: 16,
        cast: '456.mp4',
      },
      { file: '111.mp4', name: 'Bayou \u00b7 Moon Dust', group: 'Other' },
      { file: '112.mp4', name: 'Bayou \u00b7 Heat Wave', group: 'Other' },
      { file: '113.mp4', name: 'Bayou \u00b7 Tidal', group: 'Other' },
      { file: '789.mp4', name: 'Glass', group: 'Other' },
    ]
    assert(
      (
        await fetch(url + 'state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(p),
        })
      ).ok,
    )
    await page.reload()
    await page.locator('#create').click()
    await page.getByText(/Browse library/).click()
    await page.getByLabel('Collection').selectOption('Christmas')
    assert.equal(await page.locator('.library canvas').count(), 3)
    await page.getByLabel('Collection').selectOption('Other')
    assert.equal(await page.locator('.library button:visible').count(), 2)
    await page.locator('.library summary').click()
    assert.equal(await page.locator('.library button:visible').count(), 4)
    await page.getByLabel('Collection').selectOption('Studio')
    await page.getByLabel('Search media').fill('orbit')
    assert.equal(await page.locator('.library button').count(), 1)
    await page.locator('.library button').click()
    await saved()
    const layer = (await state()).project.scenes[0].layers.first
    assert.equal(layer.cast, '456.mp4')
    assert.equal(layer.beats, 16)
    assert.equal(layer.react, true)
    assert.equal(layer.source, clip)
    await page.waitForFunction(() => {
      const gl = document.querySelector('#screen').getContext('webgl')
      const data = new Uint8Array(4)
      gl.readPixels(640, 360, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, data)
      return data[0] > 100 && data[1] < 20 && data[2] < 20
    })
    await page.getByText(/Browse library/).click()
    await page.locator('.library button').getByText('Pulse', { exact: true }).click()
    await saved()
    assert.equal((await state()).project.scenes[0].layers.first.cast, undefined)
    await page.evaluate(() => {
      const track = {
        stop() {
          window.stopped = true
        },
      }
      const ctx = {
        resume: async () => {},
        close: async () => {},
        sampleRate: 48000,
        createMediaStreamSource: () => ({ connect() {} }),
        createAnalyser: () => ({
          frequencyBinCount: 1024,
          getByteFrequencyData(a) {
            a.fill(performance.now() % 500 < 115 ? 225 : 8)
          },
        }),
      }
      window.AudioContext = function () {
        return ctx
      }
      navigator.mediaDevices.getUserMedia = async () => ({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      })
    })
    await page.getByText('Start microphone').click()
    await page.locator('#match:enabled').waitFor()
    const s = await state()
    assert(s.tempo > 100 && s.tempo < 140)
    assert(s.beatAt > 0)
    assert(!('beatAt' in s.project))
    await page.locator('#match').click()
    await saved()
    assert(Math.abs((await state()).project.bpm - 120) < 8)
    await page.getByText('Stop microphone').click()
    assert(await page.evaluate(() => window.stopped))
    await page.waitForTimeout(900)
    assert.equal((await state()).tempo, 0)
    await page.locator('#perform').click()
    await page.getByText(/Arm New Year/).click()
    await saved()
    const armed = (await state()).project
    assert(armed.newYearAt > Date.now())
    assert.equal(new Date(armed.newYearAt).toISOString().slice(4), '-01-01T04:00:00.000Z')
    await page.getByText('Preview countdown on this device').click()
    await page.locator('dialog canvas').waitFor()
    await page.keyboard.press('Escape')
    assert.equal((await state()).project.newYearAt, armed.newYearAt)
    await page.getByText('Disarm and return to scenes').click()
    await saved()
    assert.equal((await state()).project.newYearAt, undefined)
    assert.deepEqual(errors, [])
    console.log('Mobile nudges, library, synthetic beat detection, tempo and mic expiry passed')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
