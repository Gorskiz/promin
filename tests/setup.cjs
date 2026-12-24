// Exercise the standalone phone page without a radio or internet connection.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN })
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 650 }, isMobile: true })
    page.setDefaultTimeout(5000)
    const origin = 'http://192.168.77.1'
    const requests = []
    let permanent = false
    await page.route('**/*', async (route) => {
      const req = route.request()
      if (req.url() === origin + '/') {
        return route.fulfill({ path: path.resolve(__dirname, '../deploy/setup.html') })
      }
      if (req.url() !== origin + '/network') return route.abort()
      const data = req.postDataJSON()
      requests.push(data)
      if (data.action === 'scan') {
        return route.fulfill({
          json: {
            permanent,
            nearby: [{ ssid: 'Studio <b>guest</b>', kind: 'Personal', band: '2.4 GHz' }],
          },
        })
      }
      return route.fulfill({
        json:
          data.password === 'test-success'
            ? { address: '192.0.2.8', permanent }
            : { error: 'Connection failed.' },
      })
    })
    await page.goto(origin + '/')
    await page.locator('#list').selectOption('Studio <b>guest</b>')
    assert.equal(await page.locator('#manual').isVisible(), false)
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    const join = page.getByRole('button', { name: 'Connect board' })
    await page.locator('#pass').fill('test-failure')
    await join.click()
    await page.getByText(/Connection failed/).waitFor()
    assert.equal(await page.locator('#pass').inputValue(), '')
    await page.locator('#list').selectOption('')
    await page.locator('#ssid').fill('Hidden')
    await page.locator('#kind').selectOption('Open')
    assert.equal(await page.locator('#pass').isVisible(), false)
    await page.locator('#kind').selectOption('Personal')
    await page.locator('#pass').fill('test-success')
    await join.click()
    await page.getByText(/Connected to Hidden at 192.0.2.8/).waitFor()
    assert.deepEqual(
      requests.map((r) => r.action),
      ['scan', 'join', 'join'],
    )
    assert.equal(requests[1].ssid, 'Studio <b>guest</b>')
    assert.equal(await join.isVisible(), false)
    permanent = true
    await page.reload()
    await page.getByText(/Keep your phone and Chromecast/).waitFor()
    await page.locator('#list').selectOption('Studio <b>guest</b>')
    await page.locator('#pass').fill('test-success')
    await join.click()
    await page.getByText(/Stay on this hotspot and open your local Promin bookmark/).waitFor()
    console.log('Offline phone setup passed')
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
