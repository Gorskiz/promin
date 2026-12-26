// Disposable empty room only. Synthetic window, no hardware permissions.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.PROMIN_TEST_URL
;(async () => {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/\d+\/$/)
  const state = async () => (await fetch(url + 'state')).json()
  assert.equal((await state()).project.rev, 0)
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}})
    const output = await browser.newPage()
    const errors = []
    for (const tab of [page,output]) {
      tab.setDefaultTimeout(9000)
      tab.on('pageerror', e => errors.push(e.message))
    }
    await page.goto(url)
    await page.locator('#create').click()
    await page.getByText('Desktop studio',{exact:true}).click()
    await page.evaluate(() => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const frame = document.createElement('canvas')
        frame.width = 128
        frame.height = 72
        window.paint = color => {
          const c = frame.getContext('2d')
          c.fillStyle = color
          c.fillRect(0,0,128,72)
        }
        window.paint('red')
        const stream = frame.captureStream(30)
        setTimeout(() => window.paint('red'), 150)
        return stream
      }
    })
    await page.getByText('Share a window',{exact:true}).click()
    await page.getByText('Stop window sharing',{exact:true}).waitFor()
    await page.waitForFunction(() => document.getElementById('saved').textContent==='Saved')
    await output.goto(url+'?output=1&gpu=1')
    const color = channel => output.waitForFunction(i => {
      const screen = document.querySelector('#screen')
      const gl = screen.getContext('webgl')
      const pixel = new Uint8Array(4)
      gl.readPixels(960,540,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      return screen.width===1920 && pixel[i]>210 && pixel[(i+1)%3]<30 && pixel[(i+2)%3]<30
    }, channel)
    await color(0)
    await page.evaluate(()=>window.paint('blue'))
    await color(2)
    await page.getByText('Stop window sharing',{exact:true}).click()
    await page.locator('#perform').click()
    for (const label of ['Effects rack','Audio analyzer','Show timeline','MIDI and lighting','Show diagnostics'])
      await page.locator('.toolGroup > summary').filter({hasText:label}).click()
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const packet = {level:.5,bands:{bass:1.5,high:.25,kick:.2},motion:[65535,0,8]}
    const send = data => fetch(url+'preview',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
    assert.equal((await send(packet)).status,200)
    const live = await state()
    assert.deepEqual(live.motion,packet.motion)
    assert.equal(live.bands.bass,1)
    assert.equal(live.bands.high,.25)
    assert.equal((await send({motion:[65536]})).status,400)
    assert.equal((await send({motion:Array(601).fill(1)})).status,400)
    await page.waitForTimeout(720)
    const end = await state()
    assert.deepEqual(end.motion,[])
    assert.equal(end.bands,null)
    assert.equal(end.project.motion,undefined)
    assert.deepEqual(errors,[])
    console.log('HDMI window stream, studio controls and transient audio/motion passed')
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
