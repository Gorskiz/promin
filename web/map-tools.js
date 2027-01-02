import { columns, rows, frames, decoder } from './depth.js'
import { warp, valid, full, W, H } from './engine.js'
import {
  mappedWarp,
  unfolded,
  edges,
  markers,
  colors,
  detectMarkers,
  calibrate,
} from './geometry.js'

const clone = structuredClone
const clamp = (x) => Math.max(0, Math.min(1, x))
const dimensions = ['points', 'mesh', 'curves', 'bendX', 'bendY']
const picture = ['correction', 'edgeGamma', 'left', 'top', 'right', 'bottom']
const mapping = [...dimensions, ...picture, 'mask', 'cut', 'round', 'shape', 'proportional', 'output', 'roomPlane']
function replace(target, source, keys) {
  for (const key of keys) {
    if (source[key] === undefined) delete target[key]
    else target[key] = clone(source[key])
  }
}

export function mapTools(api) {
  const { side, row, button, surface } = api
  const group = row(side)
  const s = surface()
  if (!s.locked) {
    button(group, 'Warp mesh', () => edit(api))
    button(group, 'Color & blend', () => color(api))
    button(group, 'Calibrate', () => camera(api))
    button(group, 'Depth wave', () => depthWave(api))
  }
  button(group, '3D room', () => room(api))
  button(group, 'Profiles', () => profiles(api))
  for (const b of group.children) b.style.cssText = 'min-height:44px;flex:auto;padding-inline:6px'
}

function open(api, title) {
  const { dialog, panel, content } = api
  dialog(title)
  panel.style.width = 'min(720px,96vw)'
  panel.addEventListener(
    'close',
    () => {
      panel.style.width = ''
      content.style.overflowWrap = ''
      api.previewMapping?.(null)
    },
    { once: true },
  )
  content.style.overflowWrap = 'anywhere'
}
function commit(api, fn) {
  if (!current(api)) return
  api.change(fn, true)
  api.panel.close()
}
function current(api) {
  if (api.p.surfaces.includes(api.surface())) return true
  api.previewMapping?.(null)
  api.say('Room changed. Reopen this tool.')
  return false
}
function preview(api, draft) {
  if (!current(api)) return
  api.previewMapping?.({
    ...api.p,
    surfaces: api.p.surfaces.map((s) => (s === api.surface() ? draft : s)),
  })
}

function pad(api) {
  const canvas = api.el('canvas', api.content)
  canvas.width = W
  canvas.height = H
  canvas.style.cssText =
    'display:block;width:100%;touch-action:none;background:#0b1018;margin:12px 0'
  return canvas
}

function stroke(ctx, points, color, width = 3) {
  ctx.beginPath()
  for (const [x, y] of points) ctx.lineTo(x * ctx.canvas.width, y * ctx.canvas.height)
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}

// Keep touch targets in CSS pixels, even for portrait photos and small phones.
function handles(canvas, points, move, paint, label, palette = []) {
  let active = 0,
    drag
  const ctx = canvas.getContext('2d')
  function draw() {
    paint(ctx)
    const scale = canvas.width / canvas.getBoundingClientRect().width
    points().forEach(([x, y], i) => {
      ctx.beginPath()
      ctx.arc(x * canvas.width, y * canvas.height, (i === active ? 10 : 7) * scale, 0, 7)
      ctx.fillStyle = palette[i] || (i === active ? '#ffcd76' : 'white')
      ctx.fill()
      ctx.lineWidth = 2 * scale
      ctx.strokeStyle = i === active ? '#4e9cff' : '#102035'
      ctx.stroke()
    })
    label.textContent = 'Point ' + (active + 1) + ' of ' + points().length
  }
  const pos = (e) => {
    const r = canvas.getBoundingClientRect()
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
  }
  canvas.onpointerdown = (e) => {
    if (drag) return
    const [x, y] = pos(e)
    const distances = points().map(([a, b]) =>
      Math.hypot((a - x) * canvas.clientWidth, (b - y) * canvas.clientHeight),
    )
    active = distances.indexOf(Math.min(...distances))
    const [a, b] = points()[active]
    drag = { id: e.pointerId, x: a - x, y: b - y }
    canvas.setPointerCapture(e.pointerId)
    draw()
  }
  canvas.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return
    const [x, y] = pos(e)
    move(active, [clamp(x + drag.x), clamp(y + drag.y)])
    draw()
  }
  canvas.onlostpointercapture = () => (drag = null)
  return {
    draw,
    select(i) {
      active = (i + points().length) % points().length
      draw()
    },
    get active() {
      return active
    },
  }
}

function edit(api) {
  const { content, el, surface, row, button, stage } = api
  const s = surface(),
    draft = clone(s)
  open(api, 'Warp mesh')
  const tabs = row(content)
  const hint = el('p', content)
  const canvas = pad(api)
  const nav = row(content)
  const label = el('b', nav)
  const warning = el('small', nav)
  let curves = false
  const anchors = [0, 4, 24, 20]
  function points() {
    if (!curves) {
      const project = mappedWarp(draft, warp)
      return Array.from({ length: 25 }, (_, i) => project((i % 5) / 4, Math.floor(i / 5) / 4))
    }
    return Array.from({ length: 8 }, (_, i) => {
      const [a, b] = edges[i >> 1],
        t = (1 + (i % 2)) / 3
      return draft.points[a].map(
        (v, j) => v * (1 - t) + draft.points[b][j] * t + (draft.curves?.[i]?.[j] || 0),
      )
    })
  }
  function move(i, xy) {
    const corner = curves ? -1 : anchors.indexOf(i)
    const key = corner >= 0 ? 'points' : curves ? 'curves' : 'mesh'
    const before = draft[key]
    const next = before?.slice() || Array.from({ length: curves ? 8 : 25 }, () => [0, 0])
    const current = points()[i]
    if (corner >= 0) next[corner] = xy
    else next[i] = xy.map((v, j) => v - current[j] + next[i][j])
    draft[key] = next
    if (!valid(draft.points) || !unfolded(mappedWarp(draft, warp))) {
      draft[key] = before
      warning.textContent = 'Move would fold the mesh'
      return
    }
    warning.textContent = ''
    preview(api, draft)
  }
  function paint(ctx) {
    ctx.clearRect(0, 0, W, H)
    ctx.globalAlpha = 0.38
    ctx.drawImage(stage, 0, 0, W, H)
    ctx.globalAlpha = 1
    const project = mappedWarp(draft, warp)
    for (let i = 0; i <= 4; i++)
      for (const vertical of [false, true]) {
        const line = Array.from({ length: 17 }, (_, j) =>
          vertical ? project(i / 4, j / 16) : project(j / 16, i / 4),
        )
        stroke(ctx, line, i % 4 ? '#7badcf' : '#b6ecff', i % 4 ? 3 : 5)
      }
    if (curves) {
      const pts = points()
      edges.forEach(([a, b], i) => {
        stroke(ctx, [draft.points[a], pts[2 * i]], '#ffd079')
        stroke(ctx, [draft.points[b], pts[2 * i + 1]], '#ffd079')
      })
    }
  }
  const ctrl = handles(canvas, points, move, paint, label)
  function select(on) {
    curves = on
    mesh.classList.toggle('on', !on)
    bezier.classList.toggle('on', on)
    hint.textContent = on
      ? 'Drag a white handle to curve its edge.'
      : 'Drag a point or use the arrows to move one output pixel.'
    warning.textContent = ''
    ctrl.select(on ? 0 : 12)
  }
  const mesh = button(tabs, '5 × 5 mesh', () => select(false))
  const bezier = button(tabs, 'Bézier edges', () => select(true))
  button(nav, 'Previous point', () => ctrl.select(ctrl.active - 1))
  button(nav, 'Next point', () => ctrl.select(ctrl.active + 1))
  const arrows = row(content)
  arrows.classList.add('steps')
  for (const [name, dx, dy] of [
    ['←', -1, 0],
    ['↑', 0, -1],
    ['↓', 0, 1],
    ['→', 1, 0],
  ]) {
    button(arrows, name, () => {
      const [x, y] = points()[ctrl.active]
      move(ctrl.active, [clamp(x + dx / W), clamp(y + dy / H)])
      ctrl.draw()
    })
  }
  const actions = row(content)
  button(actions, 'Reset mesh', () => {
    delete draft.mesh
    preview(api, draft)
    ctrl.draw()
  })
  button(actions, 'Straighten edges', () => {
    delete draft.curves
    preview(api, draft)
    ctrl.draw()
  })
  button(actions, 'Apply warp', () => commit(api, () => replace(s, draft, dimensions))).className =
    'primary'
  select(false)
}

function slider(api, label, value, min, max, step, fn) {
  const l = api.el('label', api.content)
  const title = api.el('span', l, label + ' · ' + value)
  const input = api.el('input', l)
  Object.assign(input, { type: 'range', min, max, step, value })
  input.style.height = '28px'
  input.oninput = () => {
    title.textContent = label + ' · ' + input.value
    fn(+input.value)
  }
  return input
}

function color(api) {
  const { surface, button, content, el, row } = api
  const s = surface(),
    draft = clone(s)
  open(api, 'Color & blend')
  function controls() {
    content.replaceChildren()
    const save = row(content)
    button(save, 'Apply correction', () =>
      commit(api, () => replace(s, draft, picture)),
    ).className = 'primary'
    button(save, 'Reset', () => {
      replace(draft, {}, picture)
      preview(api, draft)
      controls()
    })
    const monitor = pad(api)
    monitor.width = 480
    monitor.height = 270
    monitor.style.cssText += ';max-width:300px;margin-inline:auto'
    const ctx = monitor.getContext('2d')
    function refresh() {
      if (!monitor.isConnected || !api.panel.open) return
      ctx.drawImage(api.stage, 0, 0, monitor.width, monitor.height)
      setTimeout(refresh, 100)
    }
    refresh()
    draft.correction ??= [1, 1, 1, 1]
    el('h3', content, 'Surface color')
    ;['Red', 'Green', 'Blue', 'Gamma'].forEach((name, i) => {
      slider(api, name, draft.correction[i], i === 3 ? 0.2 : 0, i === 3 ? 3 : 2, 0.01, (v) => {
        draft.correction[i] = v
        preview(api, draft)
      })
    })
    el('h3', content, 'Edge blending')
    el(
      'p',
      content,
      'Match the overlap width on the opposite edge of the neighboring projector. Tune gamma to even out the seam.',
    )
    for (const key of ['left', 'right', 'top', 'bottom']) {
      slider(api, key + ' (%)', 100 * (draft[key] || 0), 0, 25, 0.5, (v) => {
        draft[key] = v / 100
        preview(api, draft)
      })
    }
    slider(api, 'Blend gamma', draft.edgeGamma ?? 1, 0.2, 4, 0.05, (v) => {
      draft.edgeGamma = v
      preview(api, draft)
    })
  }
  controls()
}

function camera(api) {
  const { p, content, surface, el, row, button, say } = api
  const s = surface()
  const output = s.output || api.view || 1
  open(api, 'Camera calibration')
  el(
    'p',
    content,
    'Project a full-frame grid on output ' +
      output +
      '. Photograph all four dots and the wall from one position. The photo stays on this device.',
  )
  const actions = row(content)
  button(actions, 'Project markers', () => {
    if (!current(api)) return
    if (p.black) return say('Restore output before projecting markers.')
    if (p.solo) return say('Turn off Solo before calibration.')
    if (!p.grid && (p.fx?.length || p.pad || p.mix))
      return say('Stop effects and mixing for a clear grid.')
    // Keep other outputs playing. The last opaque layer covers this output
    // only. If the selected surface is dedicated to it, reuse its slot.
    const others = p.surfaces.filter((item) => item !== s || !s.output)
    if (others.length >= 64) return say('Assign the surface to a single projector first.')
    let id = s.output ? s.id : 'calibration'
    while (others.some((item) => item.id === id)) id += '-'
    api.previewMapping({
      ...p,
      surfaces: [...others, { id, name: 'Calibration', points: full, output }],
      scenes: p.scenes.map((scene) => ({
        ...scene,
        layers: { ...scene.layers, [id]: { source: 'Grid' } },
      })),
    })
  })
  button(actions, 'Stop grid', () => api.previewMapping(null))
  const input = el('input', el('label', content, 'Take or choose a photo'))
  input.type = 'file'
  input.accept = 'image/*'
  const editor = el('div', content)
  input.onchange = async () => {
    const file = input.files[0]
    if (!file) return
    const image = new Image()
    image.src = URL.createObjectURL(file)
    try {
      await image.decode()
      if (!editor.isConnected || input.files[0] !== file) return
      editor.replaceChildren()
      const hint = el('p', editor)
      const canvas = pad({ ...api, content: editor })
      const scale = Math.min(1, 1440 / Math.max(image.width, image.height))
      canvas.width = Math.round(image.width * scale)
      canvas.height = Math.round(image.height * scale)
      const ctx = canvas.getContext('2d')
      const background = () => ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      background()
      const found = detectMarkers(ctx.getImageData(0, 0, canvas.width, canvas.height))
      const dots = found.map((v, i) => v || markers[i])
      const status = el('small', editor)
      const nav = row(editor)
      const label = el('b', nav)
      const footer = row(editor)
      let target
      function paint() {
        background()
        const pts = target || dots
        stroke(ctx, [...pts, pts[0]], valid(pts) ? '#97d6ff' : '#ff8b7d', canvas.width / 220)
      }
      const palette = colors.slice()
      const ctrl = handles(
        canvas,
        () => target || dots,
        (i, xy) => {
          ;(target || dots)[i] = xy
        },
        paint,
        label,
        palette,
      )
      function identify() {
        target = null
        palette.splice(0, 4, ...colors)
        hint.textContent =
          'Drag each colored handle to the center of the matching dot. Check all four before continuing.'
        status.textContent = found.filter(Boolean).length + ' of 4 dots detected'
        footer.replaceChildren()
        button(footer, 'Set wall corners', () => {
          if (!valid(dots))
            return say('Arrange dots clockwise from red, then green, magenta and yellow.')
          const transform = warp(dots)
          target = s.points.map(([x, y]) =>
            transform((x - 0.1) / 0.8, (y - 0.15) / 0.7)
              .slice(0, 2)
              .map(clamp),
          )
          if (!valid(target)) target = clone(dots)
          palette.length = 0
          hint.textContent =
            'Drag the four handles to the desired wall corners within the projected frame.'
          status.textContent =
            'Apply replaces the selected surface’s corners and clears its bends, curves and mesh.'
          footer.replaceChildren()
          button(footer, 'Edit dots', identify)
          button(footer, 'Apply calibration', () => {
            const points = calibrate(dots, target)
            if (!valid(target) || !valid(points))
              return say('Keep the corners clockwise and inside the projector frame.')
            commit(api, () => replace(s, { points }, dimensions))
          }).className = 'primary'
          ctrl.select(0)
        }).className = 'primary'
        ctrl.select(0)
      }
      button(nav, 'Next point', () => ctrl.select(ctrl.active + 1))
      identify()
    } catch {
      say('Could not read this photo. Try a JPEG or PNG.')
    } finally {
      URL.revokeObjectURL(image.src)
    }
  }
}

function room(api) {
  const { content, el, surface, button, p } = api
  const s = surface()
  open(api, '3D room')
  const canvas = pad(api),
    ctx = canvas.getContext('2d')
  const planes = {
    'Back wall': (x, y) => [3.2 * x - 1.6, 1.8 * y - 0.9, 0],
    'Left wall': (x, y) => [-1.6, 1.8 * y - 0.9, 2 * (1 - x)],
    'Right wall': (x, y) => [1.6, 1.8 * y - 0.9, 2 * x],
    Floor: (x, y) => [3.2 * x - 1.6, 0.9, 2 * y],
  }
  let yaw = 15,
    pitch = 12
  const location = el('select', el('label', content, 'Place ' + s.name + ' on'))
  for (const name of Object.keys(planes)) location.add(new Option(name, name))
  location.value = s.roomPlane || 'Back wall'
  location.disabled = !!s.locked
  location.onchange = draw
  function draw() {
    const a = (yaw * Math.PI) / 180,
      b = (pitch * Math.PI) / 180
    function projectRoom([x, y, z]) {
      z -= 1
      const d = x * Math.sin(a) + z * Math.cos(a)
      const k = 1 / (5.8 - d * Math.cos(b) + y * Math.sin(b))
      return [
        (x * Math.cos(a) - z * Math.sin(a)) * k,
        ((y * Math.cos(b) + d * Math.sin(b)) * k * W) / H,
      ]
    }
    const corners = Object.values(planes).flatMap((plane) =>
      full.map((pt) => projectRoom(plane(...pt))),
    )
    const span = (i) => corners.map((pt) => pt[i])
    const left = Math.min(...span(0)),
      right = Math.max(...span(0))
    const top = Math.min(...span(1)),
      bottom = Math.max(...span(1))
    const zoom = 0.92 / Math.max(right - left, bottom - top)
    function perspective(point) {
      const [x, y] = projectRoom(point)
      return [0.5 + (x - (left + right) / 2) * zoom, 0.5 + (y - (top + bottom) / 2) * zoom]
    }
    ctx.clearRect(0, 0, W, H)
    for (const plane of Object.values(planes)) {
      for (let i = 0; i <= 8; i++)
        for (const v of [true, false]) {
          const pts = [0, 1].map((t) => perspective(v ? plane(i / 8, t) : plane(t, i / 8)))
          stroke(ctx, pts, i % 8 ? '#202f40' : '#516581', i % 8 ? 1 : 3)
        }
    }
    for (const item of p.surfaces) {
      if (item.hidden) continue
      const plane = planes[item === s ? location.value : item.roomPlane] || planes['Back wall']
      const project = mappedWarp(item, warp)
      const point = (u, v) => perspective(plane(...project(u, v)))
      const pts = []
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 16; j++) {
          const t = j / 16
          pts.push(
            point(
              ...[
                [t, 0],
                [1, t],
                [1 - t, 1],
                [0, 1 - t],
              ][i],
            ),
          )
        }
      stroke(ctx, [...pts, pts[0]], item === s ? '#ffe1a2' : '#9bddff', 4)
      ctx.fillStyle = item === s ? '#ffc36938' : '#559ff932'
      ctx.fill()
      const [x, y] = point(0.5, 0.5)
      ctx.fillStyle = 'white'
      ctx.textAlign = 'center'
      ctx.font = 'bold 29px system-ui'
      ctx.fillText(item.name, x * W, y * H, 280)
    }
  }
  slider(api, 'Orbit (°)', yaw, -55, 55, 1, (v) => {
    yaw = v
    draw()
  })
  slider(api, 'Elevation (°)', pitch, -20, 45, 1, (v) => {
    pitch = v
    draw()
  })
  el('p', content, 'Schematic of visible surface frames. Wall placement only affects this preview.')
  if (!s.locked)
    button(content, 'Save placement', () =>
      commit(api, () => (s.roomPlane = location.value)),
    ).className = 'primary'
  draw()
}

function profiles(api) {
  const { p, content, el, row, button, change, panel, say } = api
  open(api, 'Mapping profiles')
  el(
    'p',
    content,
    'Save placement, masks, output routing, warp, blend and color for this room. Restoring updates matching unlocked surfaces across all scenes.',
  )
  const input = el('input', el('label', content, 'Profile name'))
  input.maxLength = 64
  const profiles = p.mappingProfiles || []
  button(content, 'Save profile', () => {
    if (!current(api)) return
    const name = input.value.trim()
    if (!name) return say('Name this mapping first.')
    if (profiles.some((item) => item.name === name)) return say('Choose a different name.')
    const surfaces = p.surfaces.map((s) => {
      const result = { id: s.id }
      replace(result, s, mapping)
      return result
    })
    change(() => (p.mappingProfiles = [...profiles, { name, surfaces }]))
    panel.close()
  }).className = 'primary'
  for (const profile of profiles) {
    el('hr', content)
    el('h3', content, profile.name)
    const targets = p.surfaces
      .filter((s) => !s.locked)
      .map((s) => [s, profile.surfaces.find((v) => v.id === s.id)])
      .filter(([, v]) => v)
    const actions = row(content)
    button(actions, 'Restore ' + targets.length + ' of ' + p.surfaces.length, () => {
      if (!targets.every(([, v]) => valid(v.points))) return say('Invalid profile corners.')
      commit(api, () => targets.forEach(([s, v]) => replace(s, v, mapping)))
    }).disabled = !targets.length
    button(actions, 'Delete', () => {
      if (!current(api)) return
      change(() => (p.mappingProfiles = profiles.filter((item) => item !== profile)))
      panel.close()
    })
  }
}

function depthWave(api) {
  const { p, panel, content, el, button, previewMapping, request } = api
  const s = api.surface(), scene = api.scene(), output = s.output || api.view || 1
  open(api, 'Depth wave')
  el('p', content, 'Use a live projector on output ' + output +
    '. Fix the camera beside the projector, facing the same way. Keep the entire surface in view. The scan flashes alternating stripes for about 26 seconds. Keep the scene still.')
  el('small', content, 'Camera frames stay here. Apply uploads a relative depth image and replaces this layer.')
  const status = el('p', content)
  if (!s.output && p.surfaces.length >= 64) {
    status.textContent = 'Assign this surface to one projector before scanning.'
    return
  }
  let id = 'depth-scan'
  while (p.surfaces.some(item => item.id === id)) id += '-'
  const surfaces = p.surfaces.filter(item => item !== s || !s.output)
  surfaces.push({ ...s, id, output })
  if (!navigator.mediaDevices?.getUserMedia) {
    status.textContent = 'Open the controller over HTTPS or localhost to use the camera.'
    return
  }
  if (p.black || p.grid || p.solo || p.auto || p.mix || p.pad || p.fx?.length || s.blank || s.hidden) {
    status.textContent = 'Show the surface and turn off blackout, grid, solo, playlist, mixing and effects first.'
    return
  }
  const video = el('video', content)
  video.muted = video.playsInline = true
  video.style.cssText = 'width:100%;max-height:32vh'
  const map = el('canvas', content)
  map.width = columns
  map.height = rows
  map.style.cssText = 'width:100%;max-height:32vh;display:none'
  let stream, closed = false
  function stop() {
    stream?.getTracks().forEach(track => track.stop())
    stream = null
    video.srcObject = null
    previewMapping(null)
  }
  panel.addEventListener('close', () => { closed = true; stop() }, { once: true })
  const validScan = () => !closed && panel.open && current(api) && api.scene() === scene && api.surface() === s
  const start = button(content, 'Start camera', async () => {
    start.disabled = true
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      if (!validScan()) return stop()
      video.srcObject = stream
      await video.play()
      start.hidden = true
      scan.hidden = false
      status.textContent = 'Check framing, then hold the camera still.'
    } catch {
      stop()
      status.textContent = 'Camera unavailable. Check camera permissions.'
    } finally {
      start.disabled = false
    }
  })
  const scan = button(content, 'Scan surface', async () => {
    scan.hidden = true
    const capture = document.createElement('canvas')
    const w = capture.width = Math.min(960, video.videoWidth)
    const h = capture.height = Math.round(w * video.videoHeight / video.videoWidth)
    const ctx = capture.getContext('2d', { willReadFrequently: true })
    const depth = decoder(w, h)
    let previous
    try {
      for (let frame = 0; frame < frames; frame++) {
        if (!validScan()) return
        status.textContent = 'Scanning ' + (frame + 1) + ' / ' + frames
        previewMapping({
          ...p,
          surfaces,
          scenes: p.scenes.map(item => ({
            ...item, renders: undefined,
            layers: { ...item.layers, [id]: { source: 'Grid', scan: frame } },
          })),
        })
        await new Promise(resolve => setTimeout(resolve, 1000))
        if (!validScan()) return
        if (document.hidden || !stream.active || video.readyState < 2) throw Error('Camera interrupted. Retry with this window active.')
        ctx.drawImage(video, 0, 0, w, h)
        const data = ctx.getImageData(0, 0, w, h).data
        const light = new Uint8Array(w * h)
        for (let i = 0; i < light.length; i++) light[i] = data[4 * i + 1]
        if (frame % 2) depth.pair(previous, light)
        else previous = light
      }
      const pixels = depth.result()
      const paint = map.getContext('2d'), image = paint.createImageData(columns, rows)
      pixels.forEach((v, i) => image.data.set([v, v, v, 255], i * 4))
      paint.putImageData(image, 0, 0)
      video.hidden = true
      map.style.display = 'block'
      apply.hidden = false
      status.textContent = 'Relative depth preview. Black areas had no reliable reading. Close to discard.'
    } catch (error) {
      status.textContent = error.message
      start.hidden = false
    } finally {
      stop()
    }
  })
  const apply = button(content, 'Apply depth wave', async () => {
    if (!validScan()) return
    apply.disabled = true
    try {
      const blob = await new Promise(resolve => map.toBlob(resolve))
      if (!blob) throw Error('Could not encode depth image.')
      const file = await request('upload/png', blob)
      if (!validScan()) return
      commit(api, () => {
        p.assets.push({ file, name: 'Depth wave - ' + s.name, depthWave: true })
        scene.layers[s.id] = { source: file, fit: 'Stretch', depthWave: true, speed: 1 }
      })
    } catch (error) {
      status.textContent = error.message
      apply.disabled = false
    }
  })
  scan.hidden = apply.hidden = true
}
