/* node tests/geometry.cjs [--mobile] (mobile also needs Playwright + Chrome) */
const assert = require('node:assert/strict')
const path = require('node:path')
const check = (a, b, epsilon = 1e-8) => assert.ok(Math.abs(a - b) < epsilon, a + ' != ' + b)
const compare = (a, b) => a.forEach((v, i) => check(v, b[i]))

async function geometry() {
  const { shapeSurface, scalePoints } = await import('../web/geometry.js')
  for (const [w, h] of [[1280, 720], [1024, 768], [720, 1280]]) {
    for (const name of ['Circle', 'Square', 'Triangle', 'Pentagon', 'Hexagon', 'Octagon']) {
      const { points, mask } = shapeSurface(name, w, h)
      const [[x, y], , [a, b]] = scalePoints(points, .8)
      compare([x + a, y + b], [1, 1])
      const dx = (a - x) * w, dy = (b - y) * h
      if (name === 'Triangle') check(dy, dx * Math.sqrt(3) / 2)
      else if (!mask) check(dx, dy)
      else {
        const lengths = mask.map(([u, v], i) => {
          const [r, t] = mask[(i + 1) % mask.length]
          return Math.hypot((u - r) * dx, (v - t) * dy)
        })
        lengths.forEach(length => check(length, lengths[0]))
      }
    }
  }
  const { mapPoint, mappedWarp, calibrate, markers, detectMarkers, unfolded } =
    await import('../web/geometry.js')
  const { warp, full, clipAreas, contourBounds } = await import('../web/engine.js')
  // Live contours need no video sheets. Masked layers and replaced sources
  // must still participate in the Cast video budget.
  const layer = { source: '1.mp4', cast: '2.mp4', contour: { source: '1.mp4', file: '3.png' } }
  const quad = { id: 'canvas', points: full }
  const room = { active: 0, surfaces: [quad], scenes: [{ layers: { canvas: layer } }] }
  assert.equal(clipAreas(room, 1).size, 0)
  assert.deepEqual(contourBounds(room, 1), [0, 0, 1, 1])
  room.surfaces.push({ id: 'other', points: full })
  const background = { source: 'Solid', color: '#000000' }
  room.scenes[0].layers.other = background
  quad.points = [[.2, .1], [.5, .08], [.51, .7], [.21, .72]]
  assert.deepEqual(contourBounds(room, 1), [.2, .08, .51, .72])
  background.color = '#ff0011'
  assert.equal(contourBounds(room, 1), undefined)
  background.color = '#000000'
  quad.mask = [[0, 0], [1, 0], [0, 1]]
  assert.equal(contourBounds(room, 1), undefined)
  assert(clipAreas(room, 1).has('2.mp4'))
  delete quad.mask
  layer.source = '4.mp4'
  delete layer.cast
  assert(clipAreas(room, 1).has('4.mp4'))
  const wall = [
    [0.2, 0.07],
    [0.89, 0.12],
    [0.68, 0.78],
    [0.11, 0.89],
  ]
  const project = warp(wall)
  assert.deepEqual(mapPoint({}, 0.2, 0.7, [0.4, 0.5, 3]), [0.4, 0.5])
  compare(mappedWarp({ points: wall, bendX: 0.1 }, warp)(0.5, 0.5), project(0.6, 0.5))
  const mesh = Array.from({ length: 25 }, () => [0, 0])
  mesh[12] = [0.08, -0.04]
  const model = { points: full, mesh }
  const f = mappedWarp(model, warp)
  compare(f(0.5, 0.5), [0.58, 0.46])
  compare(f(0.375, 0.375), [0.395, 0.365])
  assert(unfolded(f))
  mesh[12] = [0.4, 0]
  assert(!unfolded(f))
  mesh[12] = [0.08, -0.04]
  model.curves = [
    [0, 0.1],
    [0, 0.1],
  ]
  compare(f(0.5, 0), [0.5, 0.075])
  compare(f(0.5, 0.5), [0.58, 0.4975])
  for (const pt of full) compare(f(...pt), pt)
  model.points = wall
  const [x, y] = project(0.5, 0)
  const t = (x - wall[0][0]) / (wall[1][0] - wall[0][0])
  compare(mappedWarp(model, warp)(0.5, 0), [x, y + 0.3 * t * (1 - t)])
  const camera = markers.map((pt) => project(...pt))
  for (const corners of [full, wall, markers]) {
    calibrate(
      camera,
      corners.map((pt) => project(...pt)),
    ).forEach((pt, i) => compare(pt, corners[i]))
  }
  const width = 200,
    height = 100,
    data = new Uint8ClampedArray(width * height * 4)
  const photo = { width, height, data }
  assert.deepEqual(detectMarkers(photo), [null, null, null, null])
  const rgb = [
    [197, 52, 51],
    [65, 234, 33],
    [222, 46, 174],
    [251, 184, 47],
  ]
  markers.forEach(([x, y], i) => {
    for (let u = -3; u < 3; u++)
      for (let v = -3; v < 3; v++) data.set(rgb[i], 4 * ((y * height + v) * width + x * width + u))
  })
  data.set(rgb[0], 0)
  assert.deepEqual(detectMarkers(photo), markers)
  console.log('Mesh, curves, fold rejection and camera calibration passed')
}

async function mobile() {
  const { chromium } = require('playwright')
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    // In-memory test page only. Never contact a controller.
    await page.route('**/*', (route) => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (!file)
        return route.fulfill({
          contentType: 'text/html',
          body: '<link rel="stylesheet" href="/style.css"><aside></aside><dialog><form method="dialog"><button>Close</button></form><div></div></dialog><canvas hidden></canvas>',
        })
      if (!/^[a-z0-9.-]+\.(js|css)$/i.test(file)) return route.abort()
      return route.fulfill({ path: path.join(__dirname, '../web', file) })
    })
    await page.goto('http://mapping.test/')
    // Both compositors should show the same pixels through angled windows
    // as through a single full-wall quad, until a blank covers the seam.
    for (const receiver of [false, true]) {
      const frames = await page.evaluate(async receiver => {
        const { defaults, renderer } = await import('./engine.js')
        const { patterns } = await import('./patterns.js')
        const canvas = document.createElement('canvas')
        const draw = renderer(canvas, () => {}, receiver ? patterns : undefined)
        const gl = canvas.getContext('webgl')
        const p = defaults(), layers = p.scenes[0].layers
        const box = (id, a, b) => ({ id, points: [[a, 0], [b, 0], [b, 1], [a, 1]] })
        function frame(...surfaces) {
          p.surfaces = surfaces
          draw(p, p.start + 2000, 1)
          return [200, 500, 640, 800, 1010].map(x => {
            const pixel = new Uint8Array(4)
            gl.readPixels(x, 360, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
            return [...pixel].slice(0, 3)
          })
        }
        layers.first.span = true
        layers.right = { ...layers.first }
        layers.gap = { source: 'Aurora', color: '#ff0000' }
        const left = box('first', 0, .6), right = box('right', .6, 1)
        left.points[2][0] = right.points[3][0] = .4
        const gap = { ...box('gap', .45, .55), blank: true }
        return [
          frame(box('first', 0, 1)), frame(left, right),
          frame(left, right, gap), frame(gap, left, right),
        ]
      }, receiver)
      const [wall, split, covered, lowered] = frames
      assert.ok(wall[2].some(Boolean))
      assert.deepEqual(split, wall)
      assert.deepEqual(lowered, wall)
      assert.deepEqual(covered, wall.map((pixel, i) => i === 2 ? [0, 0, 0] : pixel))
    }
    await page.evaluate(async () => {
      const { mapTools } = await import('./map-tools.js')
      const { defaults, renderer } = await import('./engine.js')
      const p = (window.room = defaults())
      const panel = document.querySelector('dialog'),
        content = panel.querySelector('div'),
        stage = document.querySelector('canvas')
      const draw = renderer(stage, () => {
        throw Error('Unexpected media request')
      })
      draw(p, Date.now(), 1)
      const el = (tag, parent, title = '') => {
        const item = document.createElement(tag)
        item.textContent = title
        parent.append(item)
        return item
      }
      mapTools({
        p,
        side: document.querySelector('aside'),
        panel,
        content,
        stage,
        surface: () => p.surfaces[0],
        el,
        row: (parent) => {
          const group = el('div', parent)
          group.className = 'row'
          return group
        },
        button: (parent, title, fn) => {
          const item = el('button', parent, title)
          item.onclick = fn
          return item
        },
        change: (fn) => fn(),
        previewMapping: (project) => {
          window.preview = project
          draw(project || p, Date.now(), 1)
        },
        dialog: () => {
          content.replaceChildren()
          panel.showModal()
        },
        say: (text) => {
          throw Error(text)
        },
      })
    })
    const click = (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 3000 })
    const state = () => page.evaluate(() => window.room.surfaces[0])
    await click('Warp mesh')
    await click('→')
    await click('Close')
    assert(!(await state()).mesh)
    await click('Warp mesh')
    const box = await page.locator('dialog canvas').boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2 + 5)
    await page.mouse.up()
    await click('Bézier edges')
    await click('↓')
    await click('Apply warp')
    assert((await state()).mesh[12][0] > 0.02)
    check((await state()).curves[0][1], 1 / 720)
    await click('Color & blend')
    await page.getByLabel(/^Red/).fill('1.2')
    await page.getByLabel(/^Blend gamma/).fill('1.5')
    await click('Apply correction')
    assert.deepEqual((await state()).correction, [1.2, 1, 1, 1])
    assert.equal((await state()).edgeGamma, 1.5)
    await click('3D room')
    await page.locator('dialog select').selectOption('Left wall')
    await click('Save placement')
    assert.equal((await state()).roomPlane, 'Left wall')
    await click('Profiles')
    await page.getByLabel('Profile name').fill('Venue')
    await click('Save profile')
    await click('Calibrate')
    await click('Project markers')
    assert(
      await page.evaluate(() => {
        const grid = window.preview.surfaces.at(-1)
        return (
          grid.output === 1 &&
          window.preview.scenes[0].layers[grid.id].source === 'Grid' &&
          window.room.surfaces.length === 1 &&
          window.preview.surfaces.length === 2
        )
      }),
    )
    const image = await page.evaluate(() => document.querySelector('body > canvas').toDataURL())
    await page.locator('input[type=file]').setInputFiles({
      name: 'wall.png',
      mimeType: 'image/png',
      buffer: Buffer.from(image.split(',')[1], 'base64'),
    })
    await page.getByText('4 of 4 dots detected').waitFor({ timeout: 3000 })
    await click('Set wall corners')
    await click('Apply calibration')
    assert(!(await state()).mesh)
    await click('Profiles')
    await click('Restore 1 of 1')
    assert((await state()).mesh)
    assert.deepEqual(errors, [])
    console.log('Mobile dialogs, draft cancel, drag, nudges, photo, profile restore passed')
  } finally {
    await browser.close()
  }
}
geometry()
  .then(() => process.argv.includes('--mobile') && mobile())
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
