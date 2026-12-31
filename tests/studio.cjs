// Run against a disposable, empty Promin server. This modifies its room.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.PROMIN_TEST_URL
const errors = []
;(async () => {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/\d+\/$/)
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const output = await browser.newPage()
    for (const tab of [page, output]) tab.on('pageerror', (e) => errors.push(e.message))
    const click = (name) =>
      page.getByRole('button', { name, exact: true }).first().click({ timeout: 4000 })
    const state = async () => (await (await fetch(url + 'state')).json()).project
    const check = async (fn) => {
      for (let n = 0; n < 60; n++) {
        if (fn(await state())) return
        await page.waitForTimeout(150)
      }
      assert.fail(String(fn))
    }
    const initial = await state()
    assert.equal(initial.rev, 0, 'Use a fresh data directory')
    await page.goto(url)
    await check((s) => s.rev === 1)
    await output.goto(url + '?output=1')
    await output.waitForFunction(() => document.body.className === 'output')
    const canvas = output.locator('#screen')
    for (const [width, height] of [[1024, 768], [1440, 900], [1280, 720]]) {
      await output.setViewportSize({ width, height })
      await page.waitForFunction(([w, h]) =>
        document.querySelector('#resolution').textContent === w + ' × ' + h, [width, height])
      assert.deepEqual(await canvas.boundingBox(), { x: 0, y: 0, width, height })
      assert.equal(await canvas.evaluate(c => getComputedStyle(c).objectFit), 'fill')
      const frame = await page.locator('#frame').boundingBox()
      assert(Math.abs(frame.width / frame.height - width / height) < 0.001)
      const handles = await page.locator('#handles').evaluate(el => el.getAttribute('viewBox'))
      assert.equal(handles, '0 0 ' + width + ' ' + height)
    }
    assert.equal((await state()).rev, 1, 'Resizing HDMI must not edit the room')
    const lit = () =>
      canvas.evaluate((c) => {
        const gl = c.getContext('webgl'),
          pixels = new Uint8Array(1280 * 720 * 4)
        gl.readPixels(0, 0, 1280, 720, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        return pixels.some((v, i) => i % 4 !== 3 && v > 20)
      })
    await page.waitForTimeout(800)
    assert(await lit())
    await click('Blackout')
    await check((s) => s.black)
    await page.waitForTimeout(700)
    assert(!(await lit()))
    await click('Restore')
    await click('＋ Surface')
    await check((s) => s.surfaces.length === 2)
    await page.locator('#undo').click()
    await check((s) => s.surfaces.length === 1)
    await page.locator('#redo').click()
    await check((s) => s.surfaces.length === 2)
    await click('Realign room')
    await click('Apply to all scenes')
    await click('Create')
    await page.getByText(/Browse library/).click()
    await page.locator('.library button').getByText('Prism', { exact: true }).click()
    await check((s) => Object.values(s.scenes[0].layers).some((b) => b.source === 'Prism'))
    const stale = await state()
    await click('Go ▷')
    await check((s) => s.active === 1)
    const conflict = await fetch(url + 'state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stale),
    })
    assert.equal(conflict.status, 409)
    await page.reload()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForSelector('#list .item')
    assert.equal(await page.locator('#list .item').count(), 2)
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    // Simulate a phone switching from the LAN controller to its private URL.
    let trusted = false
    let permanent = false
    const actions = []
    await page.route('**/network', async (route) => {
      if (route.request().method() === 'GET') {
        return route.fulfill({ json: { enabled: true, private: trusted, tail: '100.64.0.2' } })
      }
      const body = route.request().postDataJSON()
      actions.push(body.action)
      const oldState = permanent ? 'permanent' : 'standby'
      if (body.action === 'mode') {
        if (body.mode) permanent = body.mode === 'travel'
        return route.fulfill({ json: { mode: permanent ? 'travel' : 'home', state: oldState } })
      }
      if (body.action === 'card' || body.action.endsWith('-hotspot')) {
        return route.fulfill({
          json: {
            ssid: 'Promin Setup TEST',
            password: 'dummy-secret',
            url: 'http://192.168.77.1/',
            permanent,
            mode: permanent ? 'travel' : 'home',
            state: permanent ? 'permanent' : 'standby',
          },
        })
      }
      return route.fulfill({
        json: {
          hotspot: true,
          mode: permanent ? 'travel' : 'home',
          state: oldState,
          nearby: [{ ssid: 'Studio guest', signal: -55, kind: 'Personal', band: '5 GHz' }],
          saved: body.action === 'save' ? [body.ssid] : [],
        },
      })
    })
    await page.reload()
    await click('Wi-Fi')
    await page.getByText('Open private controller', { exact: false }).waitFor()
    assert.deepEqual(actions, [])
    assert.equal(await page.getByRole('button', { name: 'Travel' }).count(), 0)
    assert.equal(await page.locator('input[type=password]').count(), 0)
    trusted = true
    await click('Close')
    await click('Wi-Fi')
    await page.getByRole('button', { name: 'Home', pressed: true }).waitFor()
    await click('Rescan')
    await page.getByText('Studio guest').click()
    await page.getByLabel('Wi-Fi password').fill('dummy-passphrase')
    await click('Save for later')
    await page.getByText('Saved for automatic connection.').waitFor()
    assert.deepEqual(actions, ['status', 'scan', 'save'])
    assert(!JSON.stringify(await state()).includes('dummy-passphrase'))
    await click('Hotspot details')
    await page.getByText('dummy-secret').waitFor()
    await click('Test for 5 min')
    await page.getByText(/Requested a five-minute test/).waitFor()
    await click('End test')
    await page.getByText(/Test ended/).waitFor()
    await click('Hide card')
    await click('Travel')
    await page.getByRole('button', { name: 'Travel', pressed: true }).waitFor()
    await page.getByText('Hotspot on', { exact: true }).waitFor()
    assert.equal(await page.getByText('dummy-secret').count(), 0)
    await click('Close')
    await click('Wi-Fi')
    await page.getByRole('button', { name: 'Travel', pressed: true }).waitFor()
    await click('Hotspot details')
    await page.getByText('Travel hotspot').waitFor()
    assert.equal(
      new URL(await page.locator('.wifi a').getAttribute('href')).hostname,
      '192.168.77.1',
    )
    await click('Hide card')
    assert.equal(await page.getByText('dummy-secret').count(), 0)
    page.once('dialog', (d) => d.dismiss())
    await click('Home')
    await page.getByRole('button', { name: 'Travel', pressed: true }).waitFor()
    page.once('dialog', (d) => d.accept())
    await click('Home')
    await page.getByRole('button', { name: 'Home', pressed: true }).waitFor()
    assert.deepEqual(actions.slice(3), [
      'card',
      'start-hotspot',
      'stop-hotspot',
      'mode',
      'mode',
      'status',
      'card',
      'mode',
      'mode',
    ])
    await click('Close')
    await click('Output ↗')
    await page.getByText('Recorded clips', { exact: true }).click()
    await click('Prepare clip')
    await page.waitForFunction(
      () => document.querySelector('#scenes').textContent.includes('\u2713'),
      null,
      { timeout: 50000 },
    )
    await check((s) => s.scenes[1].renders?.[1])
    const data = await (await fetch(url + 'state')).json()
    const range = await fetch(new URL(data.media + '/' + data.project.scenes[1].renders[1], url), {
      headers: { Range: 'bytes=0-99' },
    })
    assert.equal(range.status, 206)
    assert.equal((await range.arrayBuffer()).byteLength, 100)
    await click('Close')
    await click('Perform')
    await page.locator('input[type=number]').last().fill('2')
    await page.locator('input[type=number]').last().press('Tab')
    await click('Start playlist')
    await check((s) => s.active === 2)
    await page.waitForTimeout(1000)
    await click('Stop playlist')
    await check((s) => s.auto === false)
    assert.deepEqual(errors, [])
    console.log('Studio and clean output passed')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
