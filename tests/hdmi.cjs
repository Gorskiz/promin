// Run with ffmpeg and a disposable empty local Promin server.
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const url = process.env.PROMIN_TEST_URL
;(async () => {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/\d+\/$/)
  assert.equal((await (await fetch(url + 'state')).json()).project.rev, 0)
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 } })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.addInitScript(() => {
      // Simulate a slow display so the adaptive cache engages on fast hosts.
      const request = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = fn => setTimeout(() => request(fn), 50)
      const close = ImageBitmap.prototype.close
      const capture = window.createImageBitmap
      window.capturedFrames = window.closedFrames = 0
      window.createImageBitmap = async (...args) => {
        const frame = await capture(...args)
        window.capturedFrames++
        return frame
      }
      ImageBitmap.prototype.close = function () {
        window.closedFrames++
        close.call(this)
      }
    })
    const points = [[.1,.1],[.9,.2],[.8,.9],[.2,.8]]
    const layer = { source: 'Laser Horizon', fit: 'Stretch', opacity: 1 }
    const p = { rev: 0, version: 1, assets: [], active: 0, bpm: 120, start: Date.now(),
      surfaces: [{ id: 's', name: 'screen', points }],
      scenes: [{ name: 'test', layers: { s: layer } }] }
    const save = async () => {
      const r = await fetch(url + 'state', { method: 'POST', body: JSON.stringify(p),
        headers: { 'Content-Type': 'application/json' } })
      assert.ok(r.ok)
      p.rev = await r.json()
    }
    const upload = async (ext, args) => {
      const body = execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
        'testsrc2=size=1280x720:rate=30', ...args, 'pipe:1'], { maxBuffer: 8*1024*1024 })
      const r = await fetch(url + 'upload/' + ext, { method:'POST', body })
      assert.ok(r.ok)
      layer.source = await r.json()
      p.assets.push({ file: layer.source, name: 'test.' + ext })
      await save()
    }
    await save()
    await page.goto(url + '?output=1&kiosk=1')
    await page.waitForSelector('#screen + div canvas')
    await page.waitForFunction(() => {
      const gl = document.querySelector('#screen').getContext('webgl')
      return gl.drawingBufferWidth === 1024 && gl.drawingBufferHeight === 768
    })
    await page.waitForFunction(() => window.capturedFrames >= 3)
    await upload('png', ['-frames:v','1','-c:v','png','-f','image2pipe'])
    await page.waitForFunction(() => document.querySelector('#screen + div img')?.naturalWidth === 1280)
    const corners = await page.locator('#screen + div').evaluate(el => {
      const m = new DOMMatrix(getComputedStyle(el).transform)
      return [[0,0],[1280,0],[1280,720],[0,720]].map(([x,y]) => {
        const q = m.transformPoint(new DOMPoint(x,y))
        return [q.x/q.w/innerWidth, q.y/q.w/innerHeight]
      })
    })
    corners.flat().forEach((v,i) => assert.ok(Math.abs(v-points.flat()[i]) < .001))
    await page.waitForFunction(() => window.closedFrames === window.capturedFrames)
    await upload('mp4', ['-t','2','-c:v','libx264','-preset','ultrafast','-f','mp4','-movflags','frag_keyframe+empty_moov'])
    await page.waitForFunction(() => {
      const v = document.querySelector('#screen + div video')
      return v?.videoWidth === 1280 && v.getVideoPlaybackQuality().totalVideoFrames > 5 && !v.paused
    })
    // A loud room must not kick a Tides loop out of the video compositor.
    p.assets.at(-1).tides = true
    layer.react = true
    await save()
    const video = page.locator('#screen + div video')
    await video.waitFor()
    const transform = await video.evaluate(el => el.style.transform)
    const signal = await fetch(url + 'preview', { method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({project:p, level:.94, bands:{bass:.94,kick:.68,hat:.4}}) })
    assert.ok(signal.ok)
    await page.waitForFunction(before => {
      const v = document.querySelector('#screen + div video')
      return v && !v.paused && v.style.transform !== before &&
        new DOMMatrix(v.style.transform).a > 1.04
    }, transform)
    p.black = true
    await save()
    await page.waitForSelector('#screen', { state: 'visible' })
    assert.equal(await page.locator('#screen + div video').count(), 0)
    // Laser Horizon rotates into the first small panel on turn 16.
    await page.evaluate(() => {
      const gl = document.querySelector('#screen').getContext('webgl')
      const upload = gl.texImage2D.bind(gl)
      window.accentFrames = 0
      gl.texImage2D = (...args) => {
        if (args[8] instanceof Uint8ClampedArray && args[8].length > 80*45*4)
          window.accentFrames++
        upload(...args)
      }
    })
    p.black = false
    p.start = Date.now()-133000
    p.surfaces[0].points = [[0,0],[.2,0],[.2,.2],[0,.2]]
    p.scenes[0].relay = true
    p.scenes[0].layers.s = {source:'Solid'}
    await save()
    await page.waitForFunction(() => window.accentFrames >= 3)
    // Feed a synthetic silhouette into the Avoidance slot on turn six.
    p.start = Date.now()-53000
    await save()
    await page.waitForFunction(start => Date.now()-start > 53350, p.start)
    await page.evaluate(() => { window.accentFrames = 0 })
    for (let i=0; i<6; i++) {
      await fetch(url+'preview', {method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({motion:[1,i,40,20,30,20,50,20,...Array(450).fill(257)]})})
      await page.waitForTimeout(75)
    }
    await page.waitForFunction(() => window.accentFrames >= 2)
    assert.equal(await page.evaluate(() => document.querySelector('#screen').getContext('webgl').getError()),0)
    // With the server and display still alive, simulate a Chromium GPU reset.
    // Check actual output pixels after recovery, not just the display heartbeat.
    p.scenes[0].relay = false
    p.surfaces[0].points = [[0,0],[1,0],[1,1],[0,1]]
    p.scenes[0].layers.s = {source:'Prism descent',span:true,react:true}
    await page.addInitScript(() => {
      const draw = WebGLRenderingContext.prototype.drawArrays
      WebGLRenderingContext.prototype.drawArrays = function(mode,start,count) {
        draw.call(this,mode,start,count)
        if (count > 1000 && this.canvas.id === 'screen' && !window.prismVisible) {
          const pixels = new Uint8Array(1024*4)
          this.readPixels(0,300,1024,1,this.RGBA,this.UNSIGNED_BYTE,pixels)
          window.prismVisible = pixels.some((v,i) => i%4 !== 3 && v>80)
        }
      }
    })
    await save()
    await page.reload()
    await page.waitForFunction(() => window.prismVisible)
    const reloaded = page.waitForEvent('load')
    await page.evaluate(() => document.querySelector('#screen').getContext('webgl')
      .getExtension('WEBGL_lose_context').loseContext())
    await reloaded
    await page.waitForFunction(() => window.prismVisible)
    // A freeze can stop all further frame callbacks without emitting a
    // context loss. A second failure of this cue must break the restart loop.
    const recovered = page.waitForEvent('load', { timeout: 12000 })
    await page.evaluate(() => { window.requestAnimationFrame = () => 0 })
    await recovered
    const softwareFrame = () => {
      const canvas = document.querySelector('#screen')
      const ctx = canvas.getContext('2d')
      if (!ctx) return ''
      const pixels = ctx.getImageData(0,300,canvas.width,1).data
      return pixels.some((v,i) => i%4!==3 && v>50) ? pixels.join() : ''
    }
    await page.waitForFunction(softwareFrame)
    const first = await page.evaluate(softwareFrame)
    await page.waitForTimeout(250)
    const second = await page.evaluate(softwareFrame)
    assert.ok(second && second !== first)
    p.black = true
    await save()
    await page.waitForFunction(() => {
      const ctx = document.querySelector('#screen').getContext('2d')
      return !ctx.getImageData(0,300,1024,1).data.some((v,i) => i%4!==3 && v)
    })
    p.black = false
    p.start = Date.now()
    const resumed = page.waitForEvent('load')
    await save()
    await resumed
    await page.waitForFunction(() => window.prismVisible)
    assert.deepEqual((await (await fetch(url+'state')).json()).project, p)
    assert.deepEqual(errors, [])
    console.log('HDMI mapping, video, blackout, GPU recovery and frozen-frame fallback passed')
  } finally {
    await browser.close()
  }
})()
