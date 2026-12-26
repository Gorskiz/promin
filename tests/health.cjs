// Run after cargo build. Starts an isolated loopback server with throwaway keys.
const { chromium } = require('playwright')
const { spawn, execFileSync } = require('node:child_process')
const { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { once } = require('node:events')
const assert = require('node:assert/strict')

async function test() {
  const port = require('node:net').createServer().listen(0, '127.0.0.1')
  await once(port, 'listening')
  const number = String(port.address().port)
  port.close()
  const dir = mkdtempSync(join(tmpdir(), 'promin-health-'))
  const binary = process.env.PROMIN_TEST_BIN || resolve('target/debug/promin')
  const url = 'http://127.0.0.1:' + number + '/dummy-controller/'
  writeFileSync(join(dir, 'keys'), 'dummy-controller dummy-media')
  const server = spawn(binary, ['127.0.0.1'], {
    env: { ...process.env, PROMIN_DATA: dir, PROMIN_PORT: number, PROMIN_OSC: undefined,
      PROMIN_CONTROL_OSC: undefined, PROMIN_LINK_PORT: undefined, PROMIN_ARTNET_OUT: undefined },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let browser
  try {
    await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => {
      throw Error('Disposable Promin server exited before startup')
    })])
    const get = async path => (await fetch(url + path)).json()
    const state = async () => (await get('state')).project
    const post = (path, body) => fetch(url + path, { method: 'POST', body })
    const save = async p => {
      const response = await fetch(url + 'state', { method: 'POST', body: JSON.stringify(p),
        headers: { 'Content-Type': 'application/json' } })
      assert.equal(response.status, 200)
    }
    assert.equal((await fetch(url.replace('dummy-controller/', '') + 'preflight')).status, 404)
    browser = await chromium.launch({ executablePath: process.env.CHROME_BIN,
      args: ['--enable-unsafe-swiftshader'] })
    const page = await browser.newPage()
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    const click = name => page.getByRole('button', { name, exact: true }).first().click()
    const saved = () => page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    await page.goto(url)
    await saved()
    assert(await page.evaluate(async () => {
      const { loopStats, fallback, diagnose } = await import('./health.js')
      const { defaults } = await import('./engine.js')
      const room = defaults()
      if (diagnose(room, {}, Date.now(), 1).length) return false
      room.auto = room.grid = room.black = true
      room.timeline = { armed: true, takeover: 77 }
      room.newYearAt = room.scenes[0].at = 77
      room.mix = { index: 2, amount: .5 }
      fallback(room, 1, 40)
      const pixels = Uint8Array.of(50, 70, 80, 255)
      const smooth = loopStats(pixels, pixels, pixels, pixels)
      return room.active === 1 && room.black && !room.grid && !room.auto && !room.mix &&
        !room.newYearAt && !room.scenes[0].at && !room.timeline.armed && !room.timeline.takeover &&
        smooth.seam === 0 && !smooth.jump
    }))
    const clip = join(dir, 'cut.webm')
    execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i',
      'color=black:size=96x54:duration=1:rate=25', '-vf', 'negate=enable=gte(t\\,0.5)', '-c:v', 'libvpx', clip])
    await page.locator('#upload').setInputFiles(clip)
    await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('Review cut'))
    await saved()
    const p = await state()
    assert(p.assets[0].inspection.seam > 90)
    assert.equal(p.assets[0].inspection.motion, 0)
    const file = p.assets[0].file
    const cast = await (await post('upload/mp4', Buffer.alloc(300000, 42))).json()
    p.assets[0].cast = p.newYearCast = cast
    p.scenes[0].renders = p.grids = { 1: cast }
    p.secret = p.assets[0].password = 'dummy-password'
    await save(p)
    await page.reload()
    await click('Perform')
    await page.getByText('Show diagnostics', { exact: true }).click()
    await page.getByText(/Controller \d+ fps/).waitFor()
    await click('Pre-show check')
    await page.getByText(/cut.webm · Review cut/).waitFor()
    await click('Media and loop quality')
    await click('Check all media')
    await page.getByText('Check complete').waitFor()
    await click('Close')
    await page.getByLabel('Emergency scene').selectOption('1')
    await saved()
    await click('Blackout')
    await saved()
    await click('Take fallback')
    await saved()
    const current = await state()
    assert.equal(current.active, 1)
    assert(current.black)
    const downloading = page.waitForEvent('download')
    await click('Back up installation')
    const download = await downloading
    const bytes = readFileSync(await download.path())
    assert.equal(bytes.subarray(0,8).toString(), 'PROMIN1\n')
    assert(!bytes.includes('dummy-'))
    const restore = 'restore/' + current.rev
    assert.equal((await post('restore/0', bytes)).status, 409)
    const broken = Buffer.from(bytes)
    broken[broken.length - 6] ^= 255
    const malformed = Buffer.concat([bytes.subarray(0, 8), Buffer.of(0, 0, 0, 2), Buffer.from('[]')])
    for (const bad of [malformed, broken, bytes.subarray(0, -4), Buffer.concat([bytes, Buffer.of(0)])])
      assert.equal((await post(restore, bad)).status, 400)
    assert.equal((await state()).rev, current.rev)
    assert.equal(readdirSync(join(dir, 'media')).length, 2)
    page.once('dialog', dialog => dialog.accept())
    const reload = page.waitForEvent('load')
    await page.locator('input[accept=".promin"]').setInputFiles(await download.path())
    await reload
    const restored = await state()
    assert.equal(restored.rev, current.rev + 1)
    assert.notEqual(restored.assets[0].file, file)
    assert.equal(restored.scenes[0].layers.first.source, restored.assets[0].file)
    assert.equal(restored.grids[1], restored.newYearCast)
    assert.equal(restored.scenes[0].renders[1], restored.assets[0].cast)
    assert.deepEqual(readFileSync(join(dir, 'media', restored.assets[0].file)), readFileSync(clip))
    assert.equal(readFileSync(join(dir, 'keys'), 'utf8'), 'dummy-controller dummy-media')
    restored.assets[0].poster = '123.jpg'
    await save(restored)
    assert.equal((await get('preflight')).files['123.jpg'], 0)
    assert.equal((await fetch(url + 'backup/' + (restored.rev + 1))).status, 400)
    restored.rev++
    restored.assets[0].poster = '../keys'
    await save(restored)
    assert.equal((await fetch(url + 'backup/' + (restored.rev + 1))).status, 400)
    assert.deepEqual(errors, [])
    console.log('Health, loop measurement, fallback and installation round trip passed')
  } finally {
    await browser?.close()
    server.kill()
    if (server.exitCode == null && !server.signalCode) await once(server, 'exit')
    rmSync(dir, { recursive: true, force: true })
  }
}
test().catch(error => { console.error(error); process.exitCode = 1 })
