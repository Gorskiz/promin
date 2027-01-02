import { audioTools, layerAudioTools, updateAudio } from './audio-tools.js'
import { mapTools as advancedMapping } from './map-tools.js'
import { mappedWarp, shapeSurface, scalePoints } from './geometry.js'
import { paintLayer, sprayTools } from './spray.js'
import { cameraTools, partyTools, readMotion, stopPhoneCamera } from './camera.js'
import { drawInteraction, partyModes, cols, rows } from './interaction.js'
import { deckTools, deckFrame, stopAutoVJ } from './decks.js'
import { fxTools } from './fx-tools.js'
import { timelineTools } from './timeline.js'
import { controlTools, controlFrame } from './control.js'
import { healthTools, healthFrame, inspectImport } from './health.js'
import { nyeNames } from './nye.js'
import { prismWall, softwarePrism } from './prism.js'
import { nextHalifaxMidnight } from './countdown.js'
import { flowPreview, renderer, defaults, valid, warp, effects, festive, pattern, W, H, full } from './engine.js'
import { acidNames, acidModes } from './acid.js'
import { flowNames } from './flow.js'
import { microphone, projectionClock } from './beat.js'
import { setupWifi, secureController } from './wifi.js'
const $ = (id) => document.getElementById(id),
  el = (tag, parent, text) => {
    const n = document.createElement(tag)
    if (text != null) n.textContent = text
    parent.append(n)
    return n
  }
const button = (p, label, fn, on = false) => {
  const b = el('button', p, label)
  b.classList.toggle('on', on)
  b.onclick = fn
  return b
}
const row = (p) => {
  const d = el('div', p)
  d.className = 'row'
  return d
}
const copy = structuredClone,
  clamp = (x) => Math.min(1, Math.max(0, x))
const stage = $('screen'),
  svg = $('handles'),
  side = $('inspector'),
  list = $('list'),
  content = $('content'),
  panel = $('panel')
const output = Number(new URLSearchParams(location.search).get('output')) || 0
if (window !== window.top) document.documentElement.classList.add('embedded')
let view = output || 1,
  mode = 'map',
  sel = 0,
  corner = 0,
  masking = false,
  snap = true,
  all = false,
  zoom = 1,
  drag,
  offset = 0,
  cast,
  media,
  p
let recording = false,
  tuning = false,
  dirty = false,
  saving = false,
  conflict = false,
  level = 0,
  audio,
  history = [],
  future = [],
  timer,
  noticeTimer
const scene = () => p.scenes[p.active],
  surface = () => p.surfaces[sel],
  layer = () => scene().layers[surface().id],
  now = () => Math.round(Date.now() + offset)
function tools() {
  return {
    p, side, el, button, row, field, toggle, change, scene, layer, surface, now, say,
    usbCamera, boardCamera, acidModes,
    dialog, content, panel, request, invalidate, ui, queue, go, stage, media, view, cast,
    stopAutoVJ, getClock: () => ({ ...clock, level, motion: motion ?? clock.motion }),
    previewLive: () => { pendingPreview = true },
    previewMapping: project => {
      realignment = project
      pendingPreview = true
    },
  }
}

function toolGroup(title, build) {
  const box = el('details', side)
  box.className = 'toolGroup'
  const summary = el('summary', box, title)
  const key = 'promin.' + mode + '.' + title
  box.open = openGroups.has(key)
  box.ontoggle = () => {
    if (box.isConnected) box.open ? openGroups.add(key) : openGroups.delete(key)
  }
  summary.onclick = () => box.open ? openGroups.delete(key) : openGroups.add(key)
  const body = el('div', box)
  build({ ...tools(), side: body })
}

const openGroups = new Set()
function say(msg) {
  const n = $('notice')
  ;(panel.open ? content : document.body).append(n)
  n.textContent = msg
  n.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    n.hidden = true
    document.body.append(n)
  }, 5000)
}
async function request(path, data) {
  const response = await fetch(
    path,
    data === undefined
      ? { cache: 'no-store' }
      : data instanceof Blob
        ? { method: 'POST', body: data }
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
          },
  )
  if (!response.ok) {
    if (response.status === 409) conflict = true
    throw Error(await response.text())
  }
  return response.json()
}
window.addEventListener('unhandledrejection', (e) => say(e.reason.message))
function queue() {
  dirty = true
  $('saved').textContent = 'Saving…'
  clearTimeout(timer)
  timer = setTimeout(save, 90)
}
async function save() {
  if (saving || !dirty || conflict) return
  if (drag || tuning) {
    timer = setTimeout(save, 90)
    return
  }
  saving = true
  dirty = false
  try {
    const { pad, ...saved } = p
    p.rev = await request('state', saved)
    if (!dirty) $('saved').textContent = 'Saved'
  } catch (e) {
    dirty = true
    $('saved').textContent = conflict ? 'Conflict' : 'Offline'
    say(e.message)
  } finally {
    saving = false
    if (dirty && !conflict) timer = setTimeout(save, 1500)
  }
}
function remember() {
  history.push(copy(p))
  future = []
}
function change(fn, geometry = false) {
  if (recording) return
  remember()
  fn()
  if (geometry) invalidate(true)
  ui()
  queue()
}
function invalidate(every = false) {
  for (const c of every ? p.scenes : [scene()]) delete c.renders
  if (every) delete p.grids
}
function restore(from, to) {
  if (!from.length || recording) return
  to.push(copy(p))
  p = { ...from.pop(), rev: p.rev }
  sel = Math.min(sel, p.surfaces.length - 1)
  masking = false
  ui()
  queue()
}
let linkClock
let usbMic, usbStream, usbCamera, boardMotion
async function boardCamera(enabled) {
  try {
    updateUsb(usbMic, await request('usb-camera', enabled))
  } catch (e) { say(e.message) }
}
function updateUsb(next, camera) {
  if (usbMic?.state === next?.state && usbMic?.device === next?.device && usbCamera === camera) return
  usbMic = next
  usbCamera = camera
  if (camera && camera !== 'off') stopPhoneCamera()
  if (camera !== 'tracking') boardMotion = []
  if (next?.state === 'listening' && audio) stopMic()
  if (next?.state === 'listening' || (camera && camera !== 'off')) {
    if (!usbStream) {
      usbStream = new EventSource('monitor?output=' + view)
      usbStream.onmessage = event => {
        if (usbStream !== event.target) return
        const data = JSON.parse(event.data)
        signalsAt = performance.now()
        boardMotion = data.motion
        if (audio) return
        clock = { tempo: data.tempo, beatAt: data.beatAt, bands: data.bands, motion: data.motion }
        level = data.level
      }
    }
  } else if (usbStream) {
    usbStream.close()
    usbStream = null
    signalsAt = -Infinity
  }
  if (p) ui()
}
let polling = false,
  clock = {},
  starting = false
let displays = [], frameWidth = W, frameHeight = H
function matchDisplay() {
  if (output || drag) return
  const [width, height] = displays[view - 1] ?? [W, H]
  if (width === frameWidth && height === frameHeight) return
  frameWidth = width
  frameHeight = height
  $('frame').style.setProperty('--output-ratio', String(width / height))
  $('resolution').textContent = width + ' × ' + height
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height)
  if (p) overlay()
}

async function poll() {
  if (polling) return
  polling = true
  try {
    const start = Date.now(),
      s = await request('state')
    // A stalled animation timer can leave the monitor and network alive.
    if (frameAt && !document.hidden && performance.now()-frameAt > 5000) recoverDisplay()
    // Reload only a failed kiosk and only once its server is reachable.
    // A fresh page also recreates the video planes and all GPU resources.
    if (lostDisplay) {
      if (performance.now() >= retryDisplayAt) {
        retryDisplayAt = Infinity
        location.reload()
      }
      return
    }
    offset = s.now - (Date.now() + start) / 2
    displays = s.displays ?? []
    matchDisplay()
    cast = s.cast
    if (!output) {
      const live = cast?.devices?.find((d) => d.active && d.live && d.output === view)
      $('deploy').textContent = live
        ? now() - cast.updated > 18000 ||
          live.state === 'Renderer stalled' ||
          live.state.startsWith('No live frames')
          ? 'Check output'
          : live.fps
            ? 'Live · ' + live.fps + ' fps'
            : 'Connecting…'
        : 'Output ↗'
      $('deploy').title = live ? live.name + ' · ' + live.state : 'Projection output'
    }
    media = s.media
    if (!output) updateUsb(s.usbMic, s.usbCamera)
    linkClock = s.linked ? {tempo:s.tempo, beatAt:s.beatAt, seen:performance.now()} : null
    if (!audio && ((!output && !usbStream) || performance.now() - signalsAt > 600)) {
      level = s.level || 0
      clock = { tempo: s.tempo, beatAt: s.beatAt, bands: s.bands, motion: s.motion }
    }
    if (!p) {
      p = s.project.version ? s.project : defaults()
      if (!s.project.version && !output) queue()
    } else if (!dirty && !saving && !drag && !tuning && !recording && s.project.rev > p.rev) {
      p = s.project
      sel = Math.min(sel, p.surfaces.length - 1)
      history = []
      future = []
      ui()
    }
    if (!dirty && !saving && !conflict && $('saved').textContent === 'Offline')
      $('saved').textContent = 'Saved'
    if (panel.open && $('devices')) devices()
  } catch (e) {
    $('saved').textContent = 'Offline'
    if (!p) throw e
  } finally {
    polling = false
  }
}
let motion = null, lastMotion = 0, hdmiDraft = null, signalsAt = -Infinity
let lostDisplay = false, retryDisplayAt, frameAt
await poll()
const kiosk = !!output && new URLSearchParams(location.search).has('kiosk')
const recoveryKey = 'promin.displayLoss.' + output
const sceneKey = room => [room.active, room.start].join('/')
function failures() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(recoveryKey))
    if (saved?.scene === sceneKey(p) && Date.now()-saved.time < 3600000) return saved.count
  } catch {}
  return 0
}
const canUseSoftware = room => prismWall(room,output) &&
  !(room.newYearAt && now() >= room.newYearAt-300000)
const software = kiosk && failures() >= 2 && canUseSoftware(p)
const softwareScene = software && sceneKey(p)
function recoverDisplay() {
  if (lostDisplay) return
  lostDisplay = true
  try {
    sessionStorage.setItem(recoveryKey, JSON.stringify({
      scene:sceneKey(p), time:Date.now(), count:failures()+1,
    }))
  } catch {}
  // Back off if the GPU process is still coming back up.
  retryDisplayAt = Math.max(performance.now()+350, 3000)
}
if (kiosk && !software) {
  stage.addEventListener('webglcontextlost', recoverDisplay)
  stage.addEventListener('webglcontextcreationerror', recoverDisplay)
}
let draw
try {
  draw = software ? softwarePrism(stage) :
    renderer(stage, (file) => file === 'studio-feed' ? file : media + '/' + file, null, null, kiosk)
} catch (error) {
  if (!lostDisplay) throw error
}
if (output) {
  document.body.className = 'output'
  if (kiosk) {
    frameAt = performance.now()
    document.addEventListener('visibilitychange', () => { frameAt = performance.now() })
  }
  const desktopGPU = new URLSearchParams(location.search).has('gpu')
  const reportSize = () => {
    if (lostDisplay) return
    const { clientWidth, clientHeight } = stage
    if (kiosk && !desktopGPU && clientWidth && clientHeight) {
      // Match the actual HDMI pixels on XGA projectors. A 16:9 buffer
      // resampled to 4:3 loses vertical detail and adds a compositor pass.
      const w = Math.round(clientWidth * devicePixelRatio)
      const h = Math.round(clientHeight * devicePixelRatio)
      const native = w*h <= W*H
      const width = native ? w : W, height = native ? h : H
      if (stage.width !== width) stage.width = width
      if (stage.height !== height) stage.height = height
    }
    if (clientWidth && clientHeight)
      request('display', [output, clientWidth, clientHeight]).catch(() => {})
  }
  new ResizeObserver(reportSize).observe(stage)
  setInterval(reportSize, 5000)
  if (desktopGPU) {
    stage.width = 1920
    stage.height = 1080
  }
  const paint = paintLayer(stage)
  const signals = new EventSource('monitor?output=' + output)
  signals.onmessage = event => {
    const update = JSON.parse(event.data)
    paint.update(update.spray)
    signalsAt = performance.now()
    // The monitor sends only active scene data. Keep the saved library for
    // Tides playback and HDMI texture selection during a mapping preview.
    if (update.project)
      hdmiDraft = update.preview ? { ...update.project, rev: p.rev, assets: p.assets } : null
    clock = { tempo: update.tempo, beatAt: update.beatAt, bands: update.bands, motion: update.motion }
    level = update.level
  }
  stage.onclick = () => document.documentElement.requestFullscreen()
}
let last = 0,
  captureProject
let pendingPreview = false,
  previewing = false,
  lastPreview = 0,
  lastGeometry = 0,
  realignment = null
// Coalesce pointer events and never queue a backlog behind a slow connection.
function preview(time, mic) {
  if (output || previewing || conflict || recording || time - lastPreview < 32) return
  const geometry = pendingPreview || ((drag || tuning || realignment) && time - lastGeometry > 500)
  const sendMotion = motion != null && time - lastMotion >= 55
  if (!geometry && !audio && !sendMotion) return
  if (sendMotion) lastMotion = time
  lastPreview = time
  if (geometry) lastGeometry = time
  previewing = true
  pendingPreview = false
  request('preview', {
    project: geometry ? realignment || p : undefined,
    ...mic,
    ...(sendMotion ? { motion } : {}),
  })
    .catch(() => {
      pendingPreview = !!drag || tuning
    })
    .finally(() => {
      previewing = false
    })
}
const projectFrame = projectionClock()
function frame(time) {
  if (lostDisplay) return
  requestAnimationFrame(frame)
  if (!output && time - last < 30) return
  if (kiosk && !projectFrame(time, now(), clock.beatAt)) return
  last = time
  const mic = audio?.read(now(), p.audio)
  if (mic) {
    clock = { ...mic }
    if (linkClock && time - linkClock.seen < 1200) {
      clock.tempo = linkClock.tempo
      clock.beatAt = linkClock.beatAt
    }
    level = clock.level
  }
  if (mic || usbMic?.state === 'listening') {
    if ($('bass')) {
      $('bass').value = level
      const label = clock.tempo ? 'Use ' + clock.tempo + ' BPM' : 'Listening\u2026'
      if ($('match').textContent !== label) $('match').textContent = label
      $('match').disabled = !clock.tempo
    }
  }
  if (!mic && (output || usbStream) && time - signalsAt > 600) {
    clock = {}
    level = 0
  }
  if (!output) {
    motion = usbCamera && usbCamera !== 'off' ? null : readMotion()
    if (usbCamera && usbCamera !== 'off') clock.motion = time - signalsAt < 600 ? boardMotion : []
    const api = tools()
    updateAudio(clock)
    controlFrame(api)
    if (!recording && !conflict) deckFrame(api)
    healthFrame(api)
    preview(time, mic)
  }
  const live = hdmiDraft && time - signalsAt < 1600 && hdmiDraft.rev === p.rev ? hdmiDraft : p
  const source = captureProject || realignment || live
  if (software && (!canUseSoftware(p) || softwareScene !== sceneKey(p))) {
    // A canvas cannot switch from 2D back to WebGL. Reload once on cue.
    lostDisplay = true
    retryDisplayAt = 0
    return
  }
  if (output) document.body.classList.toggle('hidePaint', !!(source.black || source.grid))
  draw(software ? p : source, now(), view, level, false, {
    ...clock, motion: motion ?? clock.motion,
    tempo: source.audio?.sync === false ? 0 : clock.tempo,
  })
  if (kiosk) frameAt = performance.now()
}
requestAnimationFrame(frame)
setInterval(poll, output ? 180 : 850)
function field(label, obj, key, type = 'text', options = [], geometry = false, parent = side) {
  const l = el('label', parent, label),
    input = el(type === 'select' ? 'select' : 'input', l)
  if (type === 'select')
    for (const item of options) {
      const [v, name] = Array.isArray(item) ? item : [item, item]
      input.add(new Option(name, v))
    }
  else input.type = type
  if (type === 'range' || type === 'number') {
    ;[input.min, input.max, input.step] = options
  }
  input.value = obj[key] ?? (type === 'select' ? input.options[0].value : key === 'output' ? 0 : '')
  const initial = obj[key]
  if (type === 'range') {
    // Returning to the starting value can end a drag without a change event.
    input.onlostpointercapture = input.onblur = () => {
      tuning = false
    }
    const picture = obj === p && (key === 'intensity' || key === 'saturation')
    const updateLabel = () => {
      const text = picture ? Math.round(100 * input.value) + '%' : input.value
      l.firstChild.textContent = label + ' · ' + text
      if (picture) input.setAttribute('aria-valuetext', text)
    }
    if (picture) updateLabel()
    input.oninput = () => {
      updateLabel()
      obj[key] = +input.value
      tuning = pendingPreview = true
    }
  }
  input.onchange = () => {
    if (type === 'range') {
      obj[key] = initial
      tuning = false
    }
    const value = ['range', 'number'].includes(type)
      ? Math.min(+input.max, Math.max(+input.min, +input.value))
      : input.value
    change(() => {
      obj[key] = value
      if (key !== 'name' && obj !== p) invalidate(geometry)
    }, geometry)
  }
  return input
}
function toggle(box, title, obj, key, geo = false) {
  return button(
    box,
    title,
    () =>
      change(() => {
        obj[key] = !obj[key]
        if (obj !== p) invalidate(geo)
      }, geo),
    obj[key],
  )
}
function go(i) {
  change(() => {
    delete p.mix
    delete p.nextScene
    p.active = (i + p.scenes.length) % p.scenes.length
    p.start = now()
    p.grid = false
    p.solo = null
  })
}
function addSurface(duplicate, blank = false, preset, stack = false) {
  change(() => {
    const id = 's' + Date.now(),
      s = duplicate
        ? copy(surface())
        : { points: copy(full).map(([x, y]) => [0.25 + x * 0.5, 0.25 + y * 0.5]) }
    if (preset) {
      const center = mappedWarp(surface(), warp)(.5, .5)
      Object.assign(s, shapeSurface(preset, frameWidth, frameHeight, center))
    }
    s.id = id
    if (blank) s.blank = true
    s.name = (preset || (s.blank ? 'Blank' : 'Surface')) + ' ' + (p.surfaces.length + 1)
    s.locked = false
    if (duplicate && !stack) s.points = s.points.map(([x, y]) => [x * 0.94 + 0.055, y * 0.94 + 0.05])
    for (const c of p.scenes)
      c.layers[id] = duplicate
        ? copy(c.layers[surface().id])
        : { source: 'Contour', color: '#f79b76' }
    if (blank || preset || stack) p.solo = null
    if (preset || stack) all = false
    sel = p.surfaces.push(s) - 1
    mode = 'map'
    masking = false
  }, true)
}
function move(dx, dy, whole = false) {
  const targets = all
    ? p.surfaces.filter((s) => !s.locked && (!surface().group || surface().group === s.group))
    : [surface()]
  const next = targets.map((s) =>
    s.points.map(([x, y], i) => (whole || all || corner === i ? [x + dx, y + dy] : [x, y])),
  )
  if (!surface().locked && next.every(valid)) {
    targets.forEach((s, i) => (s.points = next[i]))
    return true
  }
  return false
}
function shapeTools(s) {
  el('h2', side, 'Add shape')
  const grid = el('div', side)
  grid.className = 'shape-grid'
  for (const name of ['Circle', 'Square', 'Triangle', 'Pentagon', 'Hexagon', 'Octagon']) {
    const b = button(grid, '', () => addSurface(false, false, name))
    const icon = el('i', b)
    const vertices = localOutline(shapeSurface(name, 1, 1))
    icon.style.clipPath = 'polygon(' + vertices.map(([x, y]) => x * 100 + '% ' + y * 100 + '%').join(',') + ')'
    el('span', b, name)
  }
  if (s.locked || s.hidden) return
  const actions = row(side)
  button(actions, 'Stack copy', () => addSurface(true, false, null, true))
  for (const [label, factor] of [['−10%', .9], ['+10%', 1.1]]) {
    button(actions, label, () => {
      const points = scalePoints(s.points, factor)
      if (valid(points)) change(() => (s.points = points), true)
    }).disabled = !valid(scalePoints(s.points, factor))
  }
  toggle(row(side), 'Keep proportions', s, 'proportional')
}
function mapTools(s) {
  shapeTools(s)
  field('Surface name', s, 'name')
  const line = row(side)
  toggle(line, 'Lock', s, 'locked')
  toggle(line, 'Hide', s, 'hidden', true)
  button(
    line,
    'Solo',
    () => change(() => (p.solo = p.solo === s.id ? null : s.id)),
    p.solo === s.id,
  )
  advancedMapping(tools())
  if (s.locked) return
  toggle(line, 'Blank', s, 'blank', true)
  button(side, 'Realign room', realign)
  const arrows = row(side)
  arrows.classList.add('corners')
  for (const [i, label] of ['1', '2', '3', '4'].entries())
    button(
      arrows,
      label,
      () => {
        corner = i
        Array.from(arrows.children).forEach((btn, j) => {
          btn.classList.toggle('on', i === j)
          btn.setAttribute('aria-pressed', i === j)
        })
        overlay()
      },
      corner === i,
    ).setAttribute('aria-pressed', corner === i)
  const steps = row(side)
  steps.classList.add('steps')
  for (const [label, x, y] of [
    ['←', -1, 0],
    ['↑', 0, -1],
    ['↓', 0, 1],
    ['→', 1, 0],
  ])
    button(steps, label, () => {
      if (recording) return
      // Keep the tapped element in place through a burst of nudges.
      const before = copy(p)
      if (!move(x / frameWidth, y / frameHeight, s.proportional)) return
      history.push(before)
      future = []
      $('undo').disabled = false
      $('redo').disabled = true
      invalidate(true)
      pendingPreview = true
      overlay()
      queue()
    })
  field('Shape', s, 'shape', 'select', ['Quad', 'Triangle', 'Ellipse'], true)
  const controls = row(side)
  button(
    controls,
    masking ? 'Done' : 'Draw mask',
    () => {
      masking = !masking
      ui()
    },
    masking,
  )
  if (s.mask?.length) {
    toggle(controls, 'Cut out', s, 'cut', true)
    toggle(controls, 'Curve', s, 'round', true)
    button(controls, 'Clear', () => change(() => (s.mask = []), true))
  }
  field('Group · move together', s, 'group')
  field('Projector · 0 for all', s, 'output', 'number', [0, 8, 1], true)
  for (const k of ['bendX', 'bendY', 'left', 'right', 'top', 'bottom']) {
    s[k] ??= 0
    field(
      k.startsWith('bend') ? 'Mesh ' + k.at(-1) : 'Blend ' + k,
      s,
      k,
      'range',
      [k.startsWith('bend') ? -0.25 : 0, 0.25, 0.005],
      true,
    )
  }
  const r = row(side)
  button(r, 'Duplicate', () => addSurface(true))
  button(r, 'Remove', () =>
    change(() => {
      p.surfaces.splice(sel, 1)
      for (const c of p.scenes) delete c.layers[s.id]
      p.solo = null
      sel = 0
    }, true),
  ).disabled = p.surfaces.length === 1
}
function dateField(label, obj, key) {
  const l = el('label', side, label),
    i = el('input', l)
  i.type = 'datetime-local'
  if (obj[key])
    i.value = new Date(obj[key] - new Date(obj[key]).getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16)
  i.onchange = () =>
    change(() => {
      obj[key] = i.value ? +new Date(i.value) : null
      if (key === 'until') invalidate()
    })
}
function assignSource(b, file, cameraMode) {
  const asset = p.assets.find((a) => a.file === file)
  b.react = !!cameraMode || flowNames.includes(file) || (!!asset && !asset.contour) || festive.includes(file) || nyeNames.includes(file)
  b.source = file
  delete b.depthWave
  if (asset?.depthWave) {
    b.depthWave = true
    b.react = b.span = false
  }
  if (cameraMode) {
    b.cameraMode = cameraMode
    b.span = false
    openGroups.add('promin.create.Interactive camera')
  } else delete b.cameraMode
  delete b.cast
  delete b.contour
  if (asset?.contour) b.contour = {...asset.contour, source: file}
  delete b.beats
  if (asset?.cast) b.cast = asset.cast
  if (asset?.beats) {
    b.beats = asset.beats
    b.react = true
    b.speed = 1
  }
  if (asset) {
    if (asset.tides) {
      b.speed = 1
      if (p.surfaces.length === 1) b.span = false
    }
    b.fit = asset.portrait || asset.depthWave ? 'Stretch' : 'Contain'
    b.zoom = 1
    b.panX = b.panY = 0
  }
  invalidate()
}
// Library thumbnails can preview the filters without opening a camera.
function cameraSample(t) {
  const packet = new Array(8 + cols * rows / 8).fill(0)
  packet[0] = 1
  packet[1] = Math.floor(t * 10) & 65535
  for (let y = 4; y < rows - 4; ++y) {
    const x = Math.round(cols / 2 + 14 * Math.sin(3 * t + y * .08))
    for (let i = y * cols + x - 8; i < y * cols + x + 8; ++i)
      packet[8 + (i >> 3)] |= 3 << (2 * (i % 8))
  }
  return packet
}
function browse() {
  dialog('Choose a source')
  const sources = effects.map((file) => ({
    file, name: file, group: acidNames.includes(file) ? 'Acid techno' :
      flowNames.includes(file) ? 'Imports' : nyeNames.includes(file) ? 'New Year' : festive.includes(file) ? 'Christmas' :
      ['Solid', 'Grid', 'Countdown'].includes(file) ? 'Tools' : 'Patterns',
  })).concat(p.assets)
  const search = el('input', content)
  search.type = 'search'
  search.placeholder = 'Search patterns and media'
  search.setAttribute('aria-label', 'Search media')
  const group = el('select', content)
  group.setAttribute('aria-label', 'Collection')
  group.add(new Option('All collections', ''))
  const collection = (a) => a.group || 'Imports'
  const groups = [...new Set([...sources.map(collection), 'Imports'])]
  // Keep wall-ready loops together before the source footage and utility tools.
  const featured = ['Acid techno', 'TouchDesigner', 'Polar Voltage', 'New Year', 'New Year Cast', 'Christmas']
  if (usbCamera) featured.unshift('Imports')
  const rank = name => featured.includes(name) ? featured.indexOf(name) : featured.length
  groups.sort((a, b) => rank(a) - rank(b))
  for (const name of groups) group.add(new Option(name, name))
  const results = el('div', content)
  const visible = new Set()
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!target.isConnected) continue
      if (target.tagName === 'VIDEO') {
        if (isIntersecting && !target.src) target.src = target.dataset.url
        else if (!isIntersecting && target.src) {
          target.removeAttribute('src')
          target.load()
        }
      } else if (isIntersecting) visible.add(target)
      else visible.delete(target)
    }
  })
  function animate() {
    if (!panel.open || !results.isConnected) return
    const t = performance.now() / 1000
    for (const canvas of visible) {
      const c = canvas.getContext('2d')
      c.save()
      c.scale(canvas.width / W, canvas.height / H)
      if (canvas.dataset.cameraMode) {
        const live = motion ?? clock.motion
        const sample = live?.length ? live : cameraSample(t)
        const pulse = live?.length ? level : .5 + .5 * Math.sin(t * 6)
        const mode = canvas.dataset.cameraMode
        if (!flowPreview(c, mode, t, [pulse,pulse*.6,.35], t * 1000, sample))
          drawInteraction(c, p, t * 1000, {motion: sample, bands: clock.bands}, pulse, true, mode)
      } else {
        pattern(c, { source: canvas.dataset.source, color: layer().color, until: 83000 },
          t, (t * 2) % 1, 0, 'Grid', true, flowNames.includes(canvas.dataset.source) ? .5+.45*Math.sin(t*6) : 0)
      }
      c.restore()
    }
    setTimeout(animate, 100)
  }
  panel.addEventListener('close', () => {
    observer.disconnect()
    results.replaceChildren()
  }, { once: true })
  function card(grid, a, cameraMode) {
    const item = button(grid, '', () => {
      if (!effects.includes(a.file) && !p.assets.some((asset) => asset.file === a.file))
        return say('Media has changed. Reopen the library.')
      panel.close()
      change(() => assignSource(layer(), a.file, cameraMode))
    }, layer().source === a.file && (a.file !== 'Interactive' || layer().cameraMode === cameraMode))
    if (effects.includes(a.file)) {
      const canvas = el('canvas', item)
      canvas.width = 320
      canvas.height = 180
      canvas.dataset.source = a.file
      if (cameraMode) canvas.dataset.cameraMode = cameraMode
      observer.observe(canvas)
    } else if (/^\d+\.jpg$/.test(a.poster) || !/\.(mp4|webm)$/i.test(a.file)) {
      const img = el('img', item)
      img.alt = ''
      img.loading = 'lazy'
      img.src = media + '/' + (/^\d+\.jpg$/.test(a.poster) ? a.poster : a.file)
    } else {
      const video = el('video', item)
      video.muted = video.playsInline = true
      video.preload = 'metadata'
      video.dataset.url = media + '/' + a.file + '#t=0.1'
      observer.observe(video)
    }
    el('span', item, a.name)
    if (cameraMode) el('small', item, acidModes.includes(cameraMode) ? 'Live camera + audio' : 'Live camera')
    if (flowNames.includes(a.file) || a.tides) el('small', item, 'Audio reactive')
  }
  function refresh() {
    observer.disconnect()
    visible.clear()
    results.replaceChildren()
    const query = search.value.trim().toLowerCase()
    for (const name of groups) {
      if (group.value && name !== group.value) continue
      const matches = sources.filter(a => collection(a) === name &&
        (a.name + ' ' + name + (flowNames.includes(a.file) || a.tides ? ' audio reactive bass usb mic party' : '')).toLowerCase().includes(query))
      const cameras = name === 'Acid techno' ? acidModes.filter(mode =>
        (mode.toLowerCase() + ' acid techno live webcam camera audio reactive bass usb mic').includes(query))
        : name === 'Imports' ? partyModes.filter(mode =>
        (mode.toLowerCase() + ' live webcam camera party interactive imports audio reactive').includes(query)) : []
      if (!matches.length && !cameras.length) continue
      el('h3', results, name)
      const grid = el('div', results)
      grid.className = 'library'
      for (const mode of cameras) card(grid, {file: 'Interactive', name: mode}, mode)
      // The wall catalog labels variants with a middle dot even without a base clip.
      const title = a => a.name.toLowerCase().replace(/\.(mp4|webm|png|jpe?g|webp)$/, '').trim()
      const families = new Map()
      for (const a of matches.slice().sort((a,b) => title(a).length - title(b).length)) {
        const key = title(a).split(/\s+\u00b7\s+/)[0]
        const base = [...families.keys()].find(k => key === k ||
          (k.length >= 3 && key.startsWith(k) && /^[ _-]/.test(key.slice(k.length))))
        if (base === undefined) families.set(key, [a])
        else families.get(base).push(a)
      }
      const ordered = [...families.values()].sort(([a], [b]) => matches.indexOf(a) - matches.indexOf(b))
      for (const [first, ...variants] of ordered) {
        const box = el('div', grid)
        card(box, first)
        if (variants.length) {
          const more = el('details', box)
          el('summary', more, variants.length + ' more versions')
          more.open = variants.some(a => a.file === layer().source)
          for (const a of variants) card(more, a)
        }
      }
    }
    if (!results.childElementCount) el('p', results, 'No matching sources')
  }
  search.oninput = group.onchange = refresh
  refresh()
  animate()
}

function stopMic() {
  audio?.stop()
  audio = null
  level = 0
  clock = {}
  ui()
}
window.addEventListener('pagehide', () => {
  if (audio) stopMic()
})
async function startMic() {
  if (starting) return
  if (!window.isSecureContext) {
    const target = secureController(await request('network'))
    if (!target) return say('Open the controller over HTTPS for microphone access.')
    dialog('Private microphone')
    el(
      'p',
      content,
      'Connect Tailscale on this phone, then open the secure controller in Safari and tap Start microphone.',
    )
    const link = el('a', content, 'Open HTTPS controller')
    link.href = target.href
    return
  }
  if (!navigator.mediaDevices?.getUserMedia)
    return say('Open this page in Safari or Chrome for microphone access.')
  starting = true
  try {
    audio = await microphone()
    if (usbMic?.state === 'listening') return stopMic()
    audio.stream.getAudioTracks()[0].onended = stopMic
    ui()
  } catch (e) {
    say(
      e.name === 'NotAllowedError'
        ? 'Allow microphone access for this site, then try again.'
        : e.message,
    )
  } finally {
    starting = false
  }
}
function micTools() {
  if (usbMic) {
    const enabled = p.audio?.usbMic !== false
    const state = {waiting: 'Waiting for device', listening: 'Listening', retrying: 'Retrying', off: 'Off'}
    el('small', side, ['USB mic', state[usbMic.state], usbMic.device].filter(Boolean).join(' · '))
    button(row(side), enabled ? 'Disable USB mic' : 'Enable USB mic', () => change(() => {
      p.audio ??= {}
      p.audio.usbMic = !enabled
    }), enabled)
  }
  const controls = row(side)
  controls.id = 'micControls'
  const listening = usbMic?.state === 'listening'
  if (!listening) button(
    controls,
    audio ? 'Stop microphone' : usbMic ? 'Start phone microphone' : 'Start microphone',
    audio ? stopMic : startMic,
    !!audio,
  )
  if (audio || listening) {
    const meter = el('meter', controls)
    meter.id = 'bass'
    meter.setAttribute('aria-label', 'Bass level')
    const match = button(controls, 'Listening…', () => {
      if (clock.tempo)
        change(() => {
          p.bpm = clock.tempo
        }, true)
    })
    match.id = 'match'
    match.disabled = true
  }
  el(
    'p',
    side,
    listening ? 'The board listens even when this page closes. Only audio levels and timing are shared.'
    : audio
      ? 'Keep this page open. Reactive layers follow the mic. Tap the tempo to save it for playback.'
      : 'Only numeric audio levels and timing are shared. No audio is sent or saved.',
  )
}
function createTools(b) {
  if (surface().blank) {
    el('p', side, 'This box blocks layers below it in every scene. Turn off Blank in Map to show its content.')
    return
  }
  const current = b.source === 'Interactive' && b.cameraMode
    ? b.cameraMode : p.assets.find(a => a.file === b.source)?.name || b.source
  button(side, 'Browse library \u00b7 ' + current, browse).className = 'sourcePicker'
  if (b.source === 'Santa Shuffle') el('small', side, 'Dancing Santa by FG-A.com')
  button(side, 'Import media', () => $('upload').click())
  if (b.source === 'Interactive') toolGroup('Interactive camera', cameraTools)
  if (effects.includes(b.source)) {
    field('Ink', b, 'color', 'color')
    if (b.source === 'Countdown') dateField('Countdown target', b, 'until')
  } else {
    field('Fit', b, 'fit', 'select', ['Contain', 'Cover', 'Stretch'])
    for (const key of ['zoom', 'panX', 'panY']) {
      b[key] ??= key === 'zoom' ? 1 : 0
      field(key, b, key, 'range', key === 'zoom' ? [1, 5, 0.05] : [-0.5, 0.5, 0.01])
    }
  }
  field('Blend mode', b, 'blend', 'select', ['Normal', 'Add', 'Multiply'])
  b.opacity ??= 1
  b.speed ??= 1
  field('Opacity', b, 'opacity', 'range', [0, 1, 0.01])
  field('Speed', b, 'speed', 'range', [0.25, 4, 0.05])
  const r = row(side)
  toggle(r, 'Span', b, 'span')
  const group = surface().group
  const targets = p.surfaces.filter(s => !s.blank && (!group || s.group === group))
  if (targets.length > 1) {
    button(side, group ? 'Span across group' : 'Span across surfaces', () =>
      change(() => {
        for (const s of targets) scene().layers[s.id] = { ...copy(b), span: true }
        invalidate()
      }),
    )
    el('small', side, 'Copy this layer to ' + targets.length + ' surfaces as one wall-wide image. Apply again after edits.')
  }
  if (b.contour) {
    toggle(r, 'Wall pulse', scene(), 'wallPulse')
    if (b.contour.details && scene().wallPulse) toggle(r, 'Object animation', scene(), 'objectMotion')
    else if (b.contour.motion) toggle(r, 'Living contours', scene(), 'livingContours')
    if (scene().wallPulse)
      el('small', side, scene().objectMotion
        ? 'Speed controls this painting. Beats send color across the entire wall.'
        : 'Outlines stay white between beats. Each beat sends color across all contour maps.')
  }
  if (!b.contour || !scene().wallPulse) toggle(r, 'Audio reactive', b, 'react')
  toolGroup('Audio routing', layerAudioTools)
  if (b.source !== 'Interactive') toolGroup('Interactive camera', cameraTools)
  toolGroup('Desktop studio', studioTools)
  micTools()
  button(side, 'Apply across surfaces', () =>
    change(() => {
      for (const s of p.surfaces) if (!s.blank) scene().layers[s.id] = copy(b)
      invalidate()
    }),
  )
}
let sharingWindow = null
function stopWindow() {
  const session = sharingWindow
  sharingWindow = null
  session?.abort.abort()
  session?.stream.getTracks().forEach(track => track.stop())
  if (session) ui()
}
window.addEventListener('pagehide', stopWindow)
async function startWindow() {
  if (!navigator.mediaDevices?.getDisplayMedia)
    return say('Open the HTTPS controller or localhost in a desktop browser.')
  let stream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'window', frameRate: { max: 30 } }, audio: false,
      selfBrowserSurface: 'exclude', monitorTypeSurfaces: 'exclude',
    })
    const session = sharingWindow = { stream, abort: new AbortController() }
    const video = document.createElement('video')
    video.muted = true
    video.srcObject = stream
    stream.getVideoTracks()[0].onended = stopWindow
    await video.play()
    if (sharingWindow !== session) return
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { alpha: false })
    change(() => assignSource(layer(), 'Studio feed'))
    while (sharingWindow === session) {
      const started = performance.now()
      const scale = Math.min(1, 1920 / video.videoWidth, 1080 / video.videoHeight)
      const width = Math.round(video.videoWidth * scale)
      const height = Math.round(video.videoHeight * scale)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      ctx.drawImage(video, 0, 0, width, height)
      const frame = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .85))
      if (!frame) throw Error('Capture failed')
      const res = await fetch('studio-feed', { method: 'POST', body: frame, signal: session.abort.signal })
      if (!res.ok) throw Error('Frame rejected')
      await res.text()
      await new Promise(resolve => setTimeout(resolve, Math.max(0, 33 - performance.now() + started)))
    }
  } catch (e) {
    if (sharingWindow?.stream === stream) stopWindow()
    if (!['AbortError','NotAllowedError'].includes(e.name)) say('Unable to stream the selected window.')
  }
}
function studioTools({side}) {
  el('p', side, 'Choose a TouchDesigner output window. Its image is sent to this Promin server and private HDMI controllers until you stop sharing. Cast shows a grid instead.')
  button(side, sharingWindow ? 'Stop window sharing' : 'Share a window', sharingWindow ? stopWindow : startWindow, !!sharingWindow)
  button(side, 'Use Studio feed', () => change(() => assignSource(layer(), 'Studio feed')), layer().source === 'Studio feed')
  button(side, 'Open GPU output', () => window.open('?output=' + view + '&gpu=1', '_blank', 'noopener'))
}

function sceneSet(label, names) {
  const missing = names.filter(name =>
    !p.scenes.some(scene => Object.values(scene.layers).some(b =>
      (b?.source === 'Interactive' ? b.cameraMode : b?.source) === name)))
  if (missing.length) button(side, 'Add ' + label + ' scenes', () => {
    if (p.scenes.length + missing.length > 128) return say('Not enough room for ' + label + ' scenes.')
    change(() => {
      for (const name of missing) {
        const source = acidModes.includes(name) ? {source: 'Interactive', cameraMode: name} : {source: name}
        const layers = Object.fromEntries(p.surfaces.map(s => [s.id, {
          ...source, color: '#ffffff', react: true, span: !source.cameraMode && p.surfaces.length > 1,
        }]))
        p.scenes.push({ name, layers })
      }
    })
  })
}

function performTools() {
  p.intensity ??= 1
  p.saturation ??= 1
  deckTools(tools())
  sceneSet('bass', flowNames.filter(name => !acidNames.includes(name)))
  sceneSet('acid techno', [...acidNames, ...acidModes])
  if (usbCamera) toolGroup('Party camera', partyTools)
  toolGroup('Spray can', sprayTools)
  toolGroup('Effects rack', fxTools)
  toolGroup('Audio analyzer', audioTools)
  toolGroup('Show timeline', timelineTools)
  toolGroup('MIDI and lighting', controlTools)
  toolGroup('Show diagnostics', api => {
    toggle(api.side, 'Reconnect stalled Cast sessions', p, 'recoverCast')
    healthTools(api)
  })
  const presets = row(side)
  for (const [name, brightness, saturation] of [
    ['Original', 1, 1],
    ['Vivid', 2, 1.25],
  ]) {
    const selected = p.intensity === brightness && p.saturation === saturation
    button(
      presets,
      name,
      () => {
        if (selected) return
        change(() => {
          p.intensity = brightness
          p.saturation = saturation
        }, true)
      },
      selected,
    )
  }
  field('Master brightness', p, 'intensity', 'range', [0, 3, 0.01], true)
  field('Saturation', p, 'saturation', 'range', [0, 2, 0.01], true)
  el('p', side, 'Applies to all scenes and outputs. Above 100%, brightness lifts midtones.')
  el('hr', side)
  el('h2', side, 'New Year in Halifax')
  const target = p.newYearAt || nextHalifaxMidnight(now())
  const year = new Date(target).getUTCFullYear()
  el('p', side, 'Dec 31, ' + (year - 1) + ' at 11:55 PM Atlantic. Each projector shows one full-screen countdown, fireworks and Midnight Bloom. Blackout stays available.')
  button(side, p.newYearAt ? 'Disarm and return to scenes' : 'Arm New Year ' + year, () =>
    change(() => {
      if (p.newYearAt) delete p.newYearAt
      else p.newYearAt = target
    }), !!p.newYearAt)
  button(side, 'Preview countdown on this device', () => {
    dialog('New Year preview')
    const screen = el('canvas', content)
    screen.width = 960
    screen.height = 540
    screen.style.width = '100%'
    const ctx = screen.getContext('2d')
    const start = performance.now()
    function previewFrame(stamp) {
      if (!panel.open || !screen.isConnected) return
      const elapsed = (stamp - start) / 1000
      const seconds = elapsed < 22 ? elapsed - 12 : elapsed + 35
      const b = { source: seconds < 60 ? 'Midnight' : nyeNames[0], target, color: '#ffbf52' }
      ctx.save()
      ctx.scale(.75, .75)
      pattern(ctx, b, seconds - 60, 0, target + seconds * 1000, '', false, level)
      ctx.restore()
      requestAnimationFrame(previewFrame)
    }
    el('p', content, 'Final 12 seconds, fireworks and finale. Skips ahead during the celebration. The wall keeps playing.')
    requestAnimationFrame(previewFrame)
  })
  el('hr', side)
  el('h2', side, 'Playback')
  el('p', side, 'Next · ' + p.scenes[(p.active + 1) % p.scenes.length].name)
  field('Scene name', scene(), 'name')
  toggle(side, 'Prism Relay', scene(), 'relay')
  if (scene().relay) el('small', side, 'Live filters travel between surfaces. Turn off to show the saved layers.')
  field('Beats per minute', p, 'bpm', 'number', [30, 240, 1], true)
  micTools()
  field('Seconds per scene', p, 'seconds', 'number', [2, 86400, 1])
  button(
    side,
    p.auto ? 'Stop playlist' : 'Start playlist',
    () =>
      change(() => {
        p.start = now()
        p.auto = !p.auto
      }),
    p.auto,
  )
  dateField('Schedule once · local time', scene(), 'at')
  button(side, 'Remove scene', () =>
    change(() => {
      p.scenes.splice(p.active, 1)
      p.active = 0
      p.start = now()
    }),
  ).disabled = p.scenes.length === 1
}
function ui() {
  if (output) return
  if (surface().locked || surface().hidden) masking = false
  $('boardCameraStop')?.remove()
  if (usbCamera && usbCamera !== 'off') {
    const foot = document.querySelector('#stage .foot')
    if (foot) button(foot, 'Board camera on · Stop', () => boardCamera(false), true).id = 'boardCameraStop'
  }
  side.replaceChildren()
  list.replaceChildren()
  $('room').textContent = p.name
  for (const k of ['map', 'create', 'perform']) $(k).classList.toggle('on', mode === k)
  for (const [id, v] of Object.entries({ all, grid: p.grid, black: p.black, snap }))
    $(id).classList.toggle('on', !!v)
  $('undo').disabled = !history.length
  $('redo').disabled = !future.length
  for (const id of ['grid', 'snap', 'all', 'zoom']) $(id).hidden = mode === 'perform'
  $('black').textContent = p.black ? 'Restore' : 'Blackout'
  $('hint').textContent = masking
    ? 'Tap to add a point · Drag a point to adjust'
    : mode === 'perform'
      ? 'Geometry protected · ' + scene().name
      : surface().locked
        ? 'Locked'
        : all
          ? 'Move unlocked surfaces together'
          : surface().proportional
            ? 'Drag to move · Drag a corner to resize'
            : 'Drag a corner or move the surface'
  el('h2', list, mode === 'perform' ? 'Running order' : 'Surfaces')
  if (mode === 'perform') {
    p.scenes.forEach((c, i) =>
      button(list, c.name, () => go(i), i === p.active).classList.add('item'),
    )
  } else {
    button(list, '＋ Surface', () => addSurface(false))
    button(list, '+ Blank box', () => addSurface(false, true))
    p.surfaces.forEach((s, i) => {
      const b = button(
        list,
        '',
        () => {
          sel = i
          masking = false
          ui()
        },
        sel === i,
      )
      b.classList.add('item')
      const dot = el('i', b)
      dot.className = 'swatch'
      dot.style.backgroundColor = s.blank ? '#000' : scene().layers[s.id].color
      el('span', b, s.name)
      el('small', b, s.hidden ? 'Hidden' : s.blank ? 'Blank' : s.locked ? 'Lock' : String(i + 1))
    })
    const r = row(list)
    for (const [label, d] of [
      ['Raise', 1],
      ['Lower', -1],
    ])
      button(r, label, () =>
        change(() => {
          const a = p.surfaces
          a.splice(sel + d, 0, a.splice(sel, 1)[0])
          sel += d
        }, true),
      ).disabled = !p.surfaces[sel + d]
    el('hr', list)
    el('p', list, 'Geometry is shared by every scene.')
  }
  el('h2', side, mode === 'perform' ? 'Picture' : mode === 'map' ? 'Geometry' : surface().name)
  if (mode === 'map') mapTools(surface())
  else if (mode === 'create') createTools(layer())
  else performTools()
  const strip = $('scenes'),
    scroll = strip.scrollLeft
  strip.replaceChildren()
  p.scenes.forEach((s, i) => {
    const b = button(strip, '', () => go(i), p.active === i),
      c = el('canvas', b)
    c.width = 112
    c.height = 63
    const ctx = c.getContext('2d')
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, 112, 63)
    for (const surf of p.surfaces) {
      if (surf.hidden) continue
      ctx.beginPath()
      outline(surf).forEach(([x, y]) => ctx.lineTo(x * 112, y * 63))
      ctx.closePath()
      ctx.strokeStyle = surf.blank ? '#000' : s.layers[surf.id].color || '#fff'
      ctx.stroke()
      ctx.globalAlpha = surf.blank ? 1 : 0.38
      ctx.fillStyle = ctx.strokeStyle
      ctx.fill()
      ctx.globalAlpha = 1
    }
    if (i === p.active)
      requestAnimationFrame(() => {
        if (!p.black) ctx.drawImage(stage, 0, 0, 112, 63)
      })
    el('span', b, s.name + (s.renders?.[view] ? ' ✓' : ''))
  })
  strip.scrollLeft = scroll
  overlay()
}
function localOutline(s) {
  if (s.shape === 'Ellipse')
    return Array.from({ length: 64 }, (_, i) => {
      const a = i * Math.PI / 32
      return [.5 + .5 * Math.cos(a), .5 + .5 * Math.sin(a)]
    })
  if (s.shape === 'Triangle') return [[.5, 0], [1, 1], [0, 1]]
  return s.mask?.length >= 3 && !s.cut && !s.round ? s.mask : full
}
function outline(s) {
  const project = mappedWarp(s, warp)
  return localOutline(s).map(([x, y]) => project(x, y))
}
function overlay() {
  svg.replaceChildren()
  if (mode === 'perform' || p.black || output) return
  const W = frameWidth, H = frameHeight
  const size = W / (svg.getBoundingClientRect().width || W)
  function node(kind, attrs) {
    const n = document.createElementNS(svg.namespaceURI, kind)
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v)
    svg.append(n)
    return n
  }
  p.surfaces.forEach((s, i) => {
    if (s.hidden || (s.output && s.output !== view)) return
    const a = node('polygon', {
      points: outline(s).map(([x, y]) => [x * W, y * H].join(',')).join(' '),
      stroke: i === sel ? '#a5caff' : '#ffffff88',
      'stroke-width': size * 1.5,
      fill: 'transparent',
    })
    a.dataset.index = i
  })
  const s = surface()
  if (s.hidden || (s.output && s.output !== view) || s.locked) return
  const project = mappedWarp(s, warp)
  if (masking && s.mask?.length) {
    node('polygon', {
      points: s.mask
        .map(([x, y]) => {
          const [u, v] = project(x, y)
          return [u * W, v * H].join(',')
        })
        .join(' '),
      stroke: '#ffab88',
      'stroke-width': 2 * size,
      fill: '#ffa07022',
    })
    s.mask.forEach(([u, v], i) => {
      const [x, y] = project(u, v)
      node('circle', {
        cx: x * W, cy: y * H, r: 6 * size, fill: '#ffab88',
        stroke: 'transparent', 'stroke-width': 24 * size,
      }).dataset.vertex = i
    })
  }
  if (masking) return
  s.points.forEach(([x, y], i) => {
    node('circle', {
      cx: x * W,
      cy: y * H,
      r: size * 22,
      fill: 'transparent',
    }).dataset.corner = i
    const circle = node('circle', {
      cx: x * W,
      cy: y * H,
      r: size * 10,
      fill: i === corner ? '#a3c9ff' : 'white',
      stroke: '#20324b',
      'stroke-width': size * 1.5,
    })
    circle.dataset.corner = i
    node('text', {
      x: x * W,
      y: y * H + size * 4,
      'font-size': 12 * size,
      'text-anchor': 'middle',
      'pointer-events': 'none',
      fill: '#091426',
    }).textContent = i + 1
  })
}
function point(e) {
  const r = svg.getBoundingClientRect()
  return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
}
function invert(s, x, y) {
  const f = mappedWarp(s, warp)
  let u = 0.5,
    v = 0.5
  for (let i = 0; i < 12; i++) {
    const [a, b] = f(u, v),
      [c, d] = f(u + 0.001, v),
      [e, g] = f(u, v + 0.001),
      det = (c - a) * (g - b) - (d - b) * (e - a)
    u += (0.001 * ((x - a) * (g - b) - (y - b) * (e - a))) / det
    v += (0.001 * ((y - b) * (c - a) - (x - a) * (d - b))) / det
  }
  return [u, v]
}
svg.onpointerdown = (e) => {
  if (mode === 'perform' || recording || drag || p.black) return
  const [x, y] = point(e)
  if (masking) {
    const s = surface(),
      pt = invert(s, x, y)
    if (s.locked || s.hidden) return
    if (e.target.dataset.vertex !== undefined) {
      const vertex = +e.target.dataset.vertex
      const [a, b] = mappedWarp(s, warp)(...s.mask[vertex])
      drag = { vertex, dx: x - a, dy: y - b, initial: copy(p), pointer: e.pointerId }
      svg.setPointerCapture(e.pointerId)
      return
    }
    if (pt.every((v) => v >= 0 && v <= 1))
      change(() => {
        s.mask ??= []
        s.mask.push(pt)
      }, true)
    return
  }
  const data = e.target.dataset
  if (data.index !== undefined) sel = +data.index
  else if (data.corner === undefined) return
  if (surface().locked) {
    ui()
    return
  }
  if (data.corner !== undefined) corner = +data.corner
  const [cx, cy] = surface().points[corner]
  drag = {
    x,
    y,
    dx: x - cx,
    dy: y - cy,
    whole: data.corner === undefined,
    initial: copy(p),
    pointer: e.pointerId,
  }
  svg.setPointerCapture(e.pointerId)
  overlay()
}
svg.onpointermove = (e) => {
  if (!drag || e.pointerId !== drag.pointer) return
  let [x, y] = point(e)
  if (drag.vertex !== undefined) {
    const pt = invert(surface(), x - drag.dx, y - drag.dy)
    if (pt.every(Number.isFinite)) surface().mask[drag.vertex] = pt.map(clamp)
  } else if (!drag.whole && !all && surface().proportional) {
    const start = drag.initial.surfaces[sel].points
    const [a, b] = start[corner], [c, d] = start[(corner + 2) % 4]
    const dx = (a - c) * frameWidth, dy = (b - d) * frameHeight
    const factor = 1 + 2 * ((x - drag.x) * frameWidth * dx + (y - drag.y) * frameHeight * dy) /
      (dx * dx + dy * dy)
    const points = scalePoints(start, factor)
    if (factor > 0 && valid(points)) surface().points = points
  } else if (!drag.whole && !all) {
    x -= drag.dx
    y -= drag.dy
    const targets = p.surfaces
      .filter((s) => s !== surface())
      .flatMap((s) => s.points)
      .concat(full, [[0.5, 0.5]])
    const bounds = svg.getBoundingClientRect()
    if (snap) {
      for (const [u, v] of targets) {
        if (Math.abs(x - u) < 7 / bounds.width) x = u
        if (Math.abs(y - v) < 7 / bounds.height) y = v
      }
    }
    const [a, b] = surface().points[corner]
    move(clamp(x) - a, clamp(y) - b)
    const lens = $('lens'),
      ctx = lens.getContext('2d')
    lens.hidden = false
    lens.style.left = x < 0.5 ? 'auto' : '8px'
    lens.style.right = x < 0.5 ? '8px' : 'auto'
    ctx.fillStyle = '#050608'
    ctx.fillRect(0, 0, 148, 108)
    ctx.drawImage(stage, x * W - 37, y * H - 27, 74, 54, 0, 0, 148, 108)
    ctx.fillStyle = 'white'
    ctx.fillRect(74, 0, 1, 108)
    ctx.fillRect(0, 54, 148, 1)
  } else if (move(x - drag.x, y - drag.y, true)) {
    drag.x = x
    drag.y = y
  }
  pendingPreview = true
  overlay()
}
svg.onlostpointercapture = (e) => {
  if (!drag || e.pointerId !== drag.pointer) return
  if (JSON.stringify(p.surfaces) !== JSON.stringify(drag.initial.surfaces)) {
    history.push(drag.initial)
    future = []
    invalidate(true)
    queue()
  }
  drag = null
  $('lens').hidden = true
  ui()
}
window.onresize = overlay
for (const k of ['map', 'create', 'perform'])
  $(k).onclick = () => {
    mode = k
    masking = false
    all = false
    ui()
  }
$('undo').onclick = () => restore(history, future)
$('redo').onclick = () => restore(future, history)
$('snap').onclick = () => {
  snap = !snap
  ui()
}
$('all').onclick = () => {
  all = !all
  ui()
}
$('zoom').onclick = () => {
  zoom = zoom === 1 ? 2 : 1
  $('zoom').textContent = zoom + '×'
  const [x, y] = surface().points[corner]
  $('frame').style.transform =
    'scale(' +
    zoom +
    ') translate(' +
    (zoom === 1 ? 0 : (0.5 - x) * 50) +
    '%,' +
    (zoom === 1 ? 0 : (0.5 - y) * 50) +
    '%)'
  overlay()
}
$('grid').onclick = () => change(() => (p.grid = !p.grid))
$('full').onclick = () => stage.requestFullscreen()
$('black').onclick = () => change(() => (p.black = !p.black))
$('addScene').onclick = () =>
  change(() => {
    const c = copy(scene())
    c.name = 'Scene ' + (p.scenes.length + 1)
    delete c.timelineId
    delete c.at
    p.active = p.scenes.push(c) - 1
    p.start = now()
    mode = 'create'
  })
$('go').onclick = () => go(p.active + 1)
$('back').onclick = () => go(p.active - 1)
window.onkeydown = (e) => {
  if (output || panel.open || recording || ['INPUT', 'SELECT'].includes(e.target.tagName)) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    $(e.shiftKey ? 'redo' : 'undo').click()
  }
  if (mode === 'perform' && e.key === 'Enter' && e.target === document.body) $('go').click()
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
  if (mode !== 'perform' && dir) {
    e.preventDefault()
    const k = e.shiftKey ? 10 : 1
    change(() => move((dir[0] * k) / W, (dir[1] * k) / H), true)
  }
}
function dialog(title) {
  if ($('notice')?.parentNode === content) document.body.append($('notice'))
  $('dialogTitle').textContent = title
  content.replaceChildren()
  panel.showModal()
}
function realign() {
  dialog('Realign room')
  el(
    'p',
    content,
    'Drag the four corners to preview the whole room on live receivers. Apply adjusts every surface, including locked surfaces. Close to cancel.',
  )
  const photo = el('input', content)
  photo.type = 'file'
  photo.accept = 'image/*'
  el('p', content, 'Optional local reference photo. Crop it to the projector frame first.')
  const pad = el('canvas', content)
  pad.width = W
  pad.height = H
  pad.style = 'width:100%;touch-action:none;background:black'
  const ctx = pad.getContext('2d'),
    guide = new Image(),
    q = copy(full)
  let handle = -1
  function adjusted() {
    const f = warp(q)
    return p.surfaces.map((s) =>
      s.points.map((v) =>
        f(...v)
          .slice(0, 2)
          .map(clamp),
      ),
    )
  }
  panel.addEventListener(
    'close',
    () => {
      if (realignment) pendingPreview = true
      realignment = null
    },
    { once: true },
  )
  function paint() {
    ctx.drawImage(guide.naturalWidth ? guide : stage, 0, 0, W, H)
    const f = warp(q)
    for (const ring of [full, ...p.surfaces.map((s) => s.points)]) {
      ctx.beginPath()
      for (const point of ring) {
        const [x, y] = f(...point)
        ctx.lineTo(x * W, y * H)
      }
      ctx.closePath()
      ctx.strokeStyle = '#a3c9ff'
      ctx.lineWidth = 6
      ctx.stroke()
    }
    for (const [x, y] of q) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(x * W - 25, y * H - 25, 50, 50)
    }
  }
  guide.onload = () => {
    URL.revokeObjectURL(guide.src)
    paint()
  }
  photo.onchange = () => {
    if (photo.files[0]) guide.src = URL.createObjectURL(photo.files[0])
  }
  const pos = (e) => [clamp(e.offsetX / pad.clientWidth), clamp(e.offsetY / pad.clientHeight)]
  pad.onpointerdown = (e) => {
    const [x, y] = pos(e)
    handle = q.findIndex(([a, b]) => Math.hypot(a - x, b - y) < 0.15)
    pad.setPointerCapture(e.pointerId)
  }
  pad.onpointermove = (e) => {
    if (handle >= 0) {
      const old = q[handle]
      q[handle] = pos(e)
      if (!valid(q)) q[handle] = old
      const points = adjusted()
      if (points.every(valid)) {
        realignment = { ...p, surfaces: p.surfaces.map((s, i) => ({ ...s, points: points[i] })) }
        pendingPreview = true
      }
      paint()
    }
  }
  pad.onlostpointercapture = () => (handle = -1)
  paint()
  button(content, 'Apply to all scenes', () => {
    const points = adjusted()
    if (!points.every(valid)) return say('Correction too narrow for one or more surfaces.')
    change(() => p.surfaces.forEach((s, i) => (s.points = points[i])), true)
    panel.close()
  })
}
$('room').onclick = () => {
  dialog('Room project')
  if (window === window.top) {
    button(content, 'Control two rooms', async () => {
      await save()
      if (dirty || saving || conflict || recording) return say('Finish saving or recording first.')
      location.assign('rooms')
    })
  }
  field('Name', p, 'name', 'text', [], false, content)
  const r = row(content)
  button(r, 'Export layout', () => {
    const a = document.createElement('a')
    a.download = 'promin.json'
    a.href = URL.createObjectURL(new Blob([JSON.stringify(p, null, 2)]))
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  })
  button(r, 'Open layout', () => $('load').click())
  el(
    'p',
    content,
    'Layouts reference this server’s media library. Keep the media folder when moving a show.',
  )
  button(content, 'New room', () => {
    if (confirm('Start a new layout? Export this room first to keep a copy.')) {
      change(() => {
        p = { ...defaults(), rev: p.rev, assets: p.assets }
        sel = 0
      })
      panel.close()
    }
  })
  el('hr', content)
  el('h3', content, 'Pair a controller')
  el('img', content).src = 'pair.svg'
  el('p', content, 'Scan on a trusted network. Anyone with this link can edit the show.')
}
$('load').onchange = async (e) => {
  const doc = JSON.parse(await e.target.files[0].text())
  e.target.value = ''
  if (
    doc.version !== 1 ||
    !doc.surfaces?.length ||
    !doc.scenes?.[doc.active] ||
    !doc.surfaces.every(
      (s) => valid(s.points) && doc.scenes.every((c) => typeof c.layers[s.id]?.source === 'string'),
    ) ||
    !Array.isArray(doc.assets)
  )
    return say('Invalid room layout')
  for (const a of doc.assets)
    if (
      !/^\d+\.(mp4|webm|png|jpg|jpeg|webp)$/.test(a.file) ||
      !(await fetch(media + '/' + a.file, { method: 'HEAD' })).ok
    )
      return say('Missing media · ' + a.name)
  change(() => {
    p = { ...doc, rev: p.rev }
    sel = 0
  })
  panel.close()
}
$('upload').onchange = async (e) => {
  for (const f of e.target.files) {
    say('Uploading ' + f.name)
    const file = await request('upload/' + f.name.split('.').pop().toLowerCase(), f)
    const asset = { file, name: f.name }
    change(() => {
      p.assets.push(asset)
      assignSource(layer(), file)
    })
    await inspectImport(tools(), asset)
  }
  e.target.value = ''
}
async function bake(seconds, b, batch = false) {
  if (recording || p.black || p.auto || p.solo || (p.grid && batch))
    return say('Disable blackout, grid, solo and playlist before recording.')
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported('video/webm;codecs=vp8'))
    return say('Use Chrome or Edge to prepare clips.')
  const index = view,
    label = b.textContent
  recording = true
  for (const control of panel.querySelectorAll('select,button')) control.disabled = true
  try {
    for (const active of batch ? p.scenes.map((_, i) => i) : [p.active]) {
      const c = p.scenes[active]
      captureProject = { ...p, active, start: now() }
      b.textContent = 'Loading ' + c.name
      await new Promise((r) => setTimeout(r, 700))
      const file = await recordClip(p.grid ? 3 : seconds, b)
      if (p.grid) {
        p.grids ??= {}
        p.grids[index] = file
      } else {
        c.renders ??= {}
        c.renders[index] = file
      }
    }
    queue()
    ui()
    say('Prepared for output ' + index)
  } finally {
    captureProject = null
    recording = false
    b.textContent = label
    for (const control of panel.querySelectorAll('select,button')) control.disabled = false
  }
}
async function recordClip(seconds, b) {
  const stream = stage.captureStream(30),
    chunks = []
  try {
    const rec = new MediaRecorder(stream, {
      mimeType: 'video/webm;codecs=vp8',
      videoBitsPerSecond: 5500000,
    })
    const done = new Promise((ok, fail) => {
      rec.ondataavailable = (e) => chunks.push(e.data)
      rec.onstop = ok
      rec.onerror = fail
    })
    rec.start(500)
    for (let i = seconds; i > 0; i--) {
      b.textContent = 'Recording ' + i + 's'
      await new Promise((r) => setTimeout(r, 1000))
    }
    rec.stop()
    await done
    b.textContent = 'Encoding…'
    return await request('upload/bake', new Blob(chunks, { type: 'video/webm' }))
  } finally {
    stream.getTracks().forEach((t) => t.stop())
  }
}
const chosen = new Set()
function devices() {
  const box = $('devices')
  box.replaceChildren()
  if (!cast?.devices || now() - cast.updated > 18000)
    return el('p', box, 'Cast worker offline or discovering receivers.')
  if (!cast.devices.length) el('p', box, 'No receivers found. Check the network and rescan.')
  for (const d of cast.devices) {
    const l = el('label', box),
      check = el('input', l)
    check.type = 'checkbox'
    check.checked = chosen.has(d.id)
    check.onchange = () => (check.checked ? chosen.add(d.id) : chosen.delete(d.id))
    el(
      'span',
      l,
      d.name +
        (d.hotspot ? ' · Travel hotspot' : ' · Local network') +
        ' · ' +
        d.state +
        (d.fps ? ' · ' + d.fps + ' fps' : '') +
        (d.width ? ' · ' + d.width + ' × ' + (d.width * 9) / 16 : '') +
        (d.active ? ' · Output ' + d.output : ''),
    )
  }
}
$('deploy').onclick = () => {
  dialog('Projection output')
  const l = el('label', content, 'Projector'),
    input = el('select', l)
  for (let i = 1; i <= 8; i++) input.add(new Option('Output ' + i, i))
  input.value = view
  input.onchange = () => {
    view = +input.value
    matchDisplay()
    overlay()
  }
  el('h3', content, 'Chromecast')
  el('div', content).id = 'devices'
  devices()
  async function send(action) {
    if (!chosen.size && action !== 'scan') return say('Select a receiver first.')
    if (action === 'play' && !p.black && !(p.grid ? p.grids : scene().renders)?.[view])
      return say('Prepare a clip for this output first.')
    if (action === 'play' || action === 'live') {
      await save()
      if (dirty || saving || conflict) return say('Wait for the room to save.')
    }
    await request('cast', { action, devices: [...chosen], output: view })
    if (action === 'live') {
      panel.close()
      say('Connecting live output… Use Grid to align corners.')
    } else say('Command sent')
  }
  const controls = row(content)
  button(controls, 'Cast live', () => send('live')).className = 'primary'
  button(controls, 'Stop', () => send('release'))
  button(controls, 'Rescan', () => send('scan'))
  el(
    'p',
    content,
    'Cast live replaces playback on the selected screens. Drag corners in Map, switch scenes or adjust effects while projecting.',
  )
  button(content, 'Desktop GPU output (1080p)', () => window.open('?output=' + view + '&gpu=1', '_blank', 'noopener'))
  button(content, 'Open HDMI window ↗', () => window.open('?output=' + view, '_blank', 'noopener'))
  el('hr', content)
  const clips = el('details', content)
  el('summary', clips, 'Recorded clips')
  el(
    'p',
    clips,
    'Recorded loops cannot follow live edits. Chromecast may show playback controls between clips. Keep this tab visible while recording.',
  )
  const length = el('select', clips)
  for (const i of [5, 15, 30, 60, 120]) length.add(new Option(i + ' sec', i))
  const b = button(clips, 'Prepare clip', () => bake(+length.value, b))
  if (p.grid) b.textContent = 'Prepare grid'
  else {
    const batch = button(clips, 'Prepare all scenes', () => bake(+length.value, batch, true))
  }
  const r = row(clips)
  for (const [label, action] of [
    ['Cast clip', 'play'],
    ['Pause', 'pause'],
    ['Resume', 'resume'],
  ])
    button(r, label, () => send(action))
}
panel.oncancel = (e) => {
  if (recording) e.preventDefault()
}
if (!output) {
  ui()
  setupWifi(dialog, request)
}
