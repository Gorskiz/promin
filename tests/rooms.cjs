// Requires two fresh loopback servers with separate data directories.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { PROMIN_TEST_URL: a, PROMIN_SECOND_TEST_URL: b } = process.env
const state = async url => (await (await fetch(url + 'state')).json()).project
;(async () => {
  for (const url of [a, b]) {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/\d+\/$/)
    assert.equal((await state(url)).rev, 0)
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(a)
    await page.getByText('Saved', { exact: true }).waitFor()
    await page.locator('#room').click()
    await page.getByText('Control two rooms').click()
    await page.locator('input').fill(a)
    await page.getByText('Open room').click()
    await page.getByRole('alert').waitFor()
    await page.locator('input').fill(b)
    await page.getByText('Open room').click()
    const left = page.frameLocator('[title="Room 1"]')
    const right = page.frameLocator('[title="Room 2"]')
    await left.locator('#room').waitFor()
    await right.getByText('Saved', { exact: true }).waitFor()
    assert.equal(await right.locator('body').evaluate(() => document.referrer), '')
    await right.getByText('Circle', { exact: true }).click()
    await right.getByText('Saved', { exact: true }).waitFor()
    assert.equal((await state(b)).surfaces.length, 2)
    assert.equal((await state(a)).surfaces.length, 1)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('#second').click()
    assert((await page.locator('[title="Room 2"]').boundingBox()).height > 700)
    await page.locator('#first').click()
    await left.getByText('Hexagon', { exact: true }).click()
    await left.getByText('Saved', { exact: true }).waitFor()
    assert.equal((await state(a)).surfaces.at(-1).mask.length, 6)
    assert.equal((await state(b)).surfaces.at(-1).shape, 'Ellipse')
    assert.deepEqual(errors, [])
    console.log('Two-room desktop, mobile switching and independent saves passed')
  } finally {
    await browser.close()
  }
})().catch(e => { console.error(e); process.exitCode = 1 })
