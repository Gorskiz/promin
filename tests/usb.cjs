// Run after cargo build. Simulate a USB connection in an isolated test room.
// No microphone, projector or private controller credentials are needed.
const { chromium } = require('playwright')
const { spawn } = require('node:child_process')
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { once } = require('node:events')
const assert = require('node:assert/strict')

async function test() {
  const port = require('node:net').createServer().listen(0, '127.0.0.1')
  await once(port, 'listening')
  const number = String(port.address().port)
  port.close()
  const dir = mkdtempSync(join(tmpdir(), 'promin-usb-'))
  writeFileSync(join(dir,'keys'), 'test test-media')
  const url = 'http://127.0.0.1:' + number + '/test/'
  const server = spawn(process.env.PROMIN_TEST_BIN || resolve('target/debug/promin'), ['127.0.0.1'], {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      PROMIN_DATA: dir, PROMIN_PORT: number },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let browser
  try {
    await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => {
      throw Error('Test server exited before startup')
    })])
    browser = await chromium.launch({executablePath:process.env.CHROME_BIN, args:['--enable-unsafe-swiftshader']})
    const page = await browser.newPage({viewport:{width:390,height:844}})
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(8000)
    let attached = false
    await page.route(url+'state', async route => {
      if (route.request().method() !== 'GET') return route.continue()
      const response = await route.fetch()
      const json = await response.json()
      json.usbCamera = 'off'
      json.usbMic = json.project.audio?.usbMic === false ? {state:'off'} :
        attached ? {state:'listening',device:'MockMic'} : {state:'waiting'}
      await route.fulfill({response, json})
    })
    await page.addInitScript(() => {
      window.requests = 0
      navigator.mediaDevices.getUserMedia = async () => { window.requests++; throw Error('No phone mic') }
    })
    const click = name => page.getByRole('button',{name,exact:true}).first().click()
    const state = async () => (await (await fetch(url+'state')).json()).project
    const label = status => page.getByText('USB mic · '+status, {exact:true}).waitFor()
    await page.goto(url)
    await page.locator('#perform').click()
    await label('Waiting for device')
    await click('Add bass scenes')
    await page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    const room = await state()
    assert.equal(room.active, 0)
    assert.equal(room.scenes.length, 9)
    assert.ok(room.scenes.slice(-6).every(s => s.layers.first.react && s.layers.first.source === s.name))
    assert.equal(await page.getByText('Add bass scenes',{exact:true}).count(), 0)
    await click('Add acid techno scenes')
    await page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    const acid = await state()
    assert.equal(acid.active, 0)
    assert.equal(acid.scenes.length, 19)
    assert.ok(acid.scenes.slice(-10).every(s => s.layers.first.react))
    assert.ok(acid.scenes.slice(-5).every(s => s.layers.first.cameraMode === s.name))
    assert.equal(await page.getByText('Add acid techno scenes',{exact:true}).count(), 0)
    await click('Disable USB mic')
    await label('Off')
    assert.equal((await state()).audio.usbMic,false)
    await click('Enable USB mic')
    await label('Waiting for device')
    assert.equal((await state()).audio.usbMic,true)
    attached = true
    await label('Listening · MockMic')
    assert.equal(await page.getByText('Start phone microphone').count(),0)
    await fetch(url+'preview',{method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({level:.78,bands:{kick:.6}})})
    await page.waitForFunction(() => document.getElementById('bass')?.value > .7)
    attached = false
    await label('Waiting for device')
    assert.equal(await page.locator('#bass').count(),0)
    await page.locator('#create').click()
    await label('Waiting for device')
    const saved = () => page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    for (const mode of ['Signal weave', 'Phase echo', 'Aqua prism', 'Velvet eclipse', 'Acid stencil', 'Chrome ghost', 'Dream relay']) {
      await page.locator('.sourcePicker').click()
      await page.getByLabel('Collection').selectOption('Imports')
      assert.equal(await page.locator('.library canvas[data-camera-mode]').count(), 7)
      await page.getByLabel('Search media').fill(mode)
      await page.locator('.library button').click()
      await saved()
      const layer = (await state()).scenes[0].layers.first
      assert.equal(layer.source, 'Interactive')
      assert.equal(layer.cameraMode, mode)
      assert.equal(layer.react, true)
      assert.ok((await page.locator('.sourcePicker').textContent()).includes(mode))
      await page.getByText('Start board camera', {exact:true}).waitFor()
    }
    await page.locator('.sourcePicker').click()
    await page.getByLabel('Collection').selectOption('Acid techno')
    assert.equal(await page.locator('.library canvas').count(), 10)
    assert.equal(await page.locator('.library canvas[data-camera-mode]').count(), 5)
    await page.locator('.library button').getByText('Afterburn', {exact:true}).click()
    await saved()
    assert.equal((await state()).scenes[0].layers.first.cameraMode, 'Afterburn')
    await click('Low light')
    await saved()
    assert.equal((await state()).interaction.lowLight,true)
    await page.locator('.sourcePicker').click()
    await page.getByLabel('Collection').selectOption('Imports')
    await page.getByLabel('Search media').fill('usb mic')
    assert.equal(await page.locator('.library canvas').count(), 6)
    await page.locator('.library button').getByText('Mercury pool', {exact:true}).click()
    await saved()
    const flow = (await state()).scenes[0].layers.first
    assert.equal(flow.source, 'Mercury pool')
    assert.equal(flow.react, true)
    assert.equal(flow.cameraMode, undefined)
    await page.locator('.sourcePicker').click()
    await page.locator('.library button').getByText('Pulse', {exact:true}).click()
    await saved()
    assert.equal((await state()).scenes[0].layers.first.cameraMode, undefined)
    assert.equal(await page.evaluate(() => window.requests),0)
    assert.deepEqual(errors,[])
    console.log('USB controls, saved preference, live meter, disconnect and phone isolation passed')
  } finally {
    await browser?.close()
    server.kill()
    if (server.exitCode == null && !server.signalCode) await once(server, 'exit')
    rmSync(dir,{recursive:true,force:true})
  }
}
test().catch(error => { console.error(error); process.exitCode=1 })
