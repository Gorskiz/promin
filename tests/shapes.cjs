// Run against a fresh, disposable local room.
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
    page.setDefaultTimeout(5000)
    const state = async () => (await (await fetch(url + 'state')).json()).project
    assert.equal((await state()).rev, 0)
    await page.goto(url)
    const tap = (name) => page.getByRole('button', { name, exact: true }).tap()
    const saved = () =>
      page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    await tap('Circle')
    await saved()
    const circle = (await state()).surfaces.at(-1)
    assert.equal(circle.shape, 'Ellipse')
    const width = (s) => s.points[1][0] - s.points[0][0]
    const height = (s) => s.points[2][1] - s.points[0][1]
    assert(Math.abs(width(circle) * 1280 - height(circle) * 720) < 0.001)
    await tap('Stack copy')
    await saved()
    const room = await state()
    const top = room.surfaces.at(-1)
    assert.deepEqual(top.points, circle.points)
    for (const scene of room.scenes) assert.deepEqual(scene.layers[top.id], scene.layers[circle.id])
    await tap('−10%')
    await saved()
    const smaller = (await state()).surfaces.at(-1)
    assert(Math.abs(width(smaller) / width(circle) - 0.9) < 0.001)
    const session = await page.context().newCDPSession(page)
    async function drag(selector, dx, dy) {
      const box = await page.locator(selector).last().boundingBox()
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2
      for (const [type, touchPoints] of [
        ['touchStart', [{ x, y }]],
        ['touchMove', [{ x: x + dx, y: y + dy }]],
        ['touchEnd', []],
      ])
        await session.send('Input.dispatchTouchEvent', { type, touchPoints })
      await saved()
    }
    await drag('#handles [data-corner="2"]', 14, 14)
    const resized = (await state()).surfaces.at(-1)
    assert(width(resized) > width(smaller))
    assert(Math.abs(width(resized) * 1280 - height(resized) * 720) < 0.001)
    await page.locator('#undo').click()
    await page.waitForSelector('#redo:enabled')
    await saved()
    assert.deepEqual((await state()).surfaces.at(-1).points, smaller.points)
    for (const [name, count] of [
      ['Square', 4],
      ['Triangle', 3],
      ['Pentagon', 5],
      ['Hexagon', 6],
      ['Octagon', 8],
    ]) {
      await page.getByRole('button', { name, exact: true }).click()
      assert.equal(
        await page
          .locator('#handles polygon')
          .last()
          .evaluate((p) => p.points.length),
        count,
      )
    }
    await saved()
    const before = (await state()).surfaces.at(-1).mask
    await page.getByRole('button', { name: 'Draw mask' }).click()
    await drag('#handles [data-vertex="0"]', 0, 15)
    const after = (await state()).surfaces.at(-1).mask
    assert(after[0][1] > before[0][1])
    assert.deepEqual(after.slice(1), before.slice(1))
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await page.reload()
    await page.waitForSelector('#handles polygon[data-index="7"]')
    assert.equal((await state()).surfaces.at(-1).mask.length, 8)
    assert.deepEqual(errors, [])
    console.log('Mobile shape creation, stacking, scale and reload passed')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
