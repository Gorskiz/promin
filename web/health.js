import { effects, valid } from './engine.js'

const videoFile = /^\d+\.(mp4|webm)$/
const mediaFile = /^\d+\.(mp4|webm|png|jpe?g|webp)$/

function waitFor(element, event, start) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish('Timed out'), 12000)
    function finish(error) {
      clearTimeout(timer)
      element['on' + event] = element.onerror = null
      if (error) reject(Error(error))
      else resolve()
    }
    element['on' + event] = () => finish()
    element.onerror = () => finish('Unable to decode')
    start()
  })
}

// Mean absolute RGB change in percent of full scale, ignoring opaque alpha.
function delta(a, b) {
  let sum = 0
  for (let i = 0; i < a.length; i++) if (i % 4 !== 3) sum += Math.abs(a[i] - b[i])
  return 100 * sum / (a.length * .75 * 255)
}

export function loopStats(first, second, penultimate, last) {
  const seam = delta(first, last)
  const motion = (delta(first, second) + delta(penultimate, last)) / 2
  return { seam, motion, jump: seam > Math.max(3, motion * 2) }
}

async function measure(media, file) {
  if (!mediaFile.test(file)) throw Error('Invalid filename')
  const url = media + '/' + file
  if (!videoFile.test(file)) {
    const image = new Image()
    await waitFor(image, 'load', () => { image.src = url })
    return { width: image.naturalWidth, height: image.naturalHeight }
  }
  const video = document.createElement('video')
  video.muted = video.playsInline = true
  video.preload = 'auto'
  try {
    await waitFor(video, 'loadeddata', () => { video.src = url })
    const duration = video.duration
    if (!Number.isFinite(duration) || duration < .1) throw Error('No measurable duration')
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 54
    const c = canvas.getContext('2d', { willReadFrequently: true })
    async function sample(time) {
      if (time) await waitFor(video, 'seeked', () => { video.currentTime = time })
      c.drawImage(video, 0, 0, 96, 54)
      return c.getImageData(0, 0, 96, 54).data
    }
    const edge = duration - .001
    const stats = loopStats(await sample(0), await sample(.04), await sample(edge - .04), await sample(edge))
    return { ...stats, duration, width: video.videoWidth, height: video.videoHeight }
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

function describe(result) {
  if (!result) return 'Unchecked'
  if (result.error) return result.error
  const size = result.width + ' × ' + result.height
  if (!Number.isFinite(result.seam) || !Number.isFinite(result.motion)) return size
  return (result.jump ? 'Review cut' : 'Smooth join') + ' · ' + result.seam.toFixed(1) +
    '% seam · ' + result.motion.toFixed(1) + '% motion · ' + result.duration.toFixed(2) + ' s · ' + size
}

// Serialize decoders so importing a folder does not compete for every video slot.
let decoder = Promise.resolve()
function check(api, asset) {
  decoder = decoder.then(async () => {
    let result
    try { result = await measure(api.media, asset.file) }
    catch (e) { result = { error: e.message } }
    const target = api.p.assets.find(a => a.file === asset.file)
    if (target && JSON.stringify(target.inspection) !== JSON.stringify(result)) {
      target.inspection = result
      api.queue()
    }
    return result
  })
  return decoder
}

export async function inspectImport(api, asset) {
  const result = await check(api, asset)
  api.say(asset.name + ' · ' + describe(result))
}

function loopPanel(api) {
  const { p, dialog, content, button, el, panel, row } = api
  dialog('Media and loop quality')
  el('p', content, 'Compares the last and first frames with motion near the cut. Review jumps above 3% and twice the nearby motion.')
  const list = p.assets.slice()
  if (!list.length) return el('p', content, 'Import a clip or image to check playback.')
  const controls = row(content)
  const status = el('p', content)
  const results = new Map()
  const actions = []
  async function run(assets) {
    for (const b of actions) b.disabled = true
    for (const [i, asset] of assets.entries()) {
      if (!panel.open || !status.isConnected) break
      status.textContent = 'Checking ' + (i + 1) + ' of ' + assets.length + ' · ' + asset.name
      const result = await check(api, asset)
      results.get(asset).textContent = describe(result)
    }
    status.textContent = 'Check complete'
    for (const b of actions) b.disabled = false
  }
  actions.push(button(controls, 'Check all media', () => run(list)))
  for (const asset of list) {
    const line = row(content)
    el('strong', line, asset.name).style.overflowWrap = 'anywhere'
    actions.push(button(line, 'Check', () => run([asset])))
    results.set(asset, el('p', content, describe(asset.inspection)))
  }
}

export function diagnose(p, files, now, view) {
  const issues = []
  const missing = new Set(Object.keys(files).filter(name => !files[name]))
  const verify = (file, label) => {
    if (!mediaFile.test(file) || !files[file]) {
      issues.push(label + ' · missing or invalid media ' + file)
      missing.delete(file)
    }
  }
  if (p.black) issues.push('Blackout is on')
  if (p.grid) issues.push('Calibration grid is on')
  if (p.solo) issues.push('Only the solo surface is visible')
  if (p.intensity === 0) issues.push('Master brightness is zero')
  if (p.timeline?.error) issues.push(p.timeline.error)
  const visible = p.surfaces.filter(s => !s.hidden && (!s.output || s.output === view) &&
    (!p.solo || p.solo === s.id))
  if (!visible.length) issues.push('No visible surfaces on output ' + view)
  for (const s of p.surfaces) {
    if (!valid(s.points)) issues.push(s.name + ' · invalid corners')
    if (s.mask?.length && s.mask.length < 3) issues.push(s.name + ' · incomplete mask')
  }
  for (const scene of p.scenes) {
    const label = scene.name || 'Unnamed scene'
    if (visible.length && visible.every(s => scene.layers[s.id]?.opacity === 0))
      issues.push(label + ' · all visible layers are transparent')
    for (const s of p.surfaces) {
      const b = scene.layers[s.id], location = label + ' / ' + s.name
      if (!b?.source) issues.push(location + ' · no source')
      else if (b.source === 'Countdown' && !(b.until > now)) issues.push(location + ' · countdown expired')
      else if (b.source === 'Studio feed') issues.push(location + ' · confirm the desktop feed on HDMI')
      else if (!effects.includes(b.source)) verify(b.source, location)
      if (b?.cast) verify(b.cast, location + ' Cast')
      if (b?.contour?.file) verify(b.contour.file, location + ' contour')
      if (b?.contour?.motion) verify(b.contour.motion, location + ' motion')
      if (b?.contour?.details?.file) verify(b.contour.details.file, location + ' animation')
    }
    for (const [output, file] of Object.entries(scene.renders || {}))
      verify(file, label + ' · recording ' + output)
  }
  for (const asset of p.assets) {
    verify(asset.file, asset.name)
    if (asset.poster) verify(asset.poster, asset.name + ' poster')
    if (asset.contour?.file) verify(asset.contour.file, asset.name + ' contour')
    if (asset.contour?.motion) verify(asset.contour.motion, asset.name + ' motion')
    if (asset.contour?.details?.file) verify(asset.contour.details.file, asset.name + ' animation')
    if (asset.cast) verify(asset.cast, asset.name + ' Cast')
    if (asset.inspection?.error || asset.inspection?.jump)
      issues.push(asset.name + ' · ' + describe(asset.inspection))
  }
  for (const name of missing) issues.push('Missing media · ' + name)
  return issues
}

async function preShow(api) {
  const { p, el, content, dialog, request, now, view, cast, button } = api
  dialog('Pre-show check')
  const status = el('h3', content, 'Checking saved room…')
  try {
    const { rev, files } = await request('preflight')
    if (!status.isConnected) return
    if (p.rev !== rev || !saved()) throw Error('Room changed or still saving. Check again.')
    const issues = diagnose(p, files, now(), view)
    if (fps != null && fps < 15) issues.push('Controller · low frame rate (' + fps + ' fps)')
    for (const d of cast?.devices || []) {
      if (!d.active || !d.live) continue
      if (now() - cast.updated > 18000 || !d.fps || /^No live frames/.test(d.state))
        issues.push(d.name + ' · check live output')
      else if (d.fps < 15) issues.push(d.name + ' · low frame rate (' + d.fps + ' fps)')
    }
    status.textContent = issues.length ? issues.length + ' items to review' : 'No issues found in saved room'
    el('p', content, p.scenes.length + ' scenes · ' + p.surfaces.length + ' surfaces · ' +
      Object.keys(files).length + ' files · output ' + view)
    const list = el('ul', content)
    for (const issue of issues) el('li', list, issue).style.overflowWrap = 'anywhere'
    const unchecked = p.assets.filter(a => !a.inspection).length
    el('p', content, 'File presence checked. ' + unchecked + ' library items have no playback test.')
    button(content, 'Media and loop quality', () => loopPanel(api))
  } catch (e) { status.textContent = e.message }
}

let frames = 0, start = 0, fps, monitor
function renderRates(api) {
  if (!monitor?.isConnected) return
  const readings = ['Controller ' + (fps == null ? '…' : fps + ' fps')]
  for (const d of api.cast?.devices || []) {
    if (!d.active || !d.live) continue
    const stale = api.now() - api.cast.updated > 18000 || /^No live frames/.test(d.state)
    readings.push(d.name + ' ' + (stale ? 'offline' : d.fps == null ? 'connecting' : d.fps + ' fps'))
  }
  monitor.textContent = readings.join(' · ')
}

export function healthFrame(api) {
  const time = performance.now()
  if (!start || document.hidden) {
    start = time
    frames = 0
    return
  }
  frames++
  if (time - start < 1000) return
  fps = Math.round(frames * 1000 / (time - start))
  start = time
  frames = 0
  renderRates(api)
}

function saved() {
  // The status is initially blank when loading an existing room.
  return ['', 'Saved'].includes(document.getElementById('saved')?.textContent)
}

async function backup(api) {
  if (!saved()) return api.say('Wait for the room to save before backing up.')
  try {
    const { files, rev } = await api.request('preflight')
    if (Object.values(files).includes(0)) throw Error('Missing media. Run the pre-show check.')
    if (api.p.rev !== rev || !saved()) throw Error('Room changed. Try again.')
    const link = document.createElement('a')
    link.href = 'backup/' + rev
    link.download = 'promin-' + rev + '.promin'
    link.click()
  } catch (e) { api.say(e.message) }
}

async function restore(api, file) {
  if (!file) return
  if (!saved()) return api.say('Wait for the room to save before restoring.')
  if (!confirm('Replace this room and its library with ' + file.name +
    '? Saved cues may start immediately. Keep a current backup before restoring.')) return
  const { content, dialog, panel, request, p, el } = api
  dialog('Restore installation')
  const status = el('p', content, 'Uploading and checking backup. Keep this tab open.')
  const prevent = event => event.preventDefault()
  panel.addEventListener('cancel', prevent)
  const close = panel.querySelector('button')
  if (close) close.disabled = true
  try {
    await request('restore/' + p.rev, file)
    location.reload()
  } catch (e) {
    status.textContent = 'Restore failed. ' + e.message
  } finally {
    panel.removeEventListener('cancel', prevent)
    if (close) close.disabled = false
  }
}

export function fallback(p, index, now) {
  p.active = index
  p.start = now
  p.auto = p.grid = false
  p.solo = null
  p.transition = { type: 'cut', ms: 0 }
  for (const key of ['newYearAt', 'mix', 'nextScene', 'pad']) delete p[key]
  if (p.timeline) {
    p.timeline.armed = false
    delete p.timeline.takeover
  }
  for (const scene of p.scenes) delete scene.at
}

export function healthTools(api) {
  const { el, button, row, side, p, change, now } = api
  el('h2', side, 'Show health')
  monitor = el('p', side)
  renderRates(api)
  const checks = row(side)
  button(checks, 'Pre-show check', () => preShow(api))
  button(checks, 'Loop quality', () => loopPanel(api))
  const picker = el('select', el('label', side, 'Emergency scene'))
  picker.add(new Option('Choose a fallback', ''))
  p.scenes.forEach((scene, i) => picker.add(new Option((i + 1) + ' · ' + scene.name, i)))
  // Scene copies can inherit the marker. Never silently take an ambiguous cue.
  const index = p.scenes.filter(s => s.emergency).length === 1
    ? p.scenes.findIndex(s => s.emergency) : -1
  picker.value = index < 0 ? '' : String(index)
  picker.onchange = () => change(() => {
    for (const s of p.scenes) delete s.emergency
    if (picker.value) p.scenes[+picker.value].emergency = true
  })
  button(side, 'Take fallback', () => change(() => {
    api.stopAutoVJ?.()
    fallback(p, index, now())
    api.previewLive()
  })).disabled = index < 0
  el('p', side, 'Cuts immediately, stops playlists and clears one-time cues. Blackout stays on if set.')
  const files = row(side)
  button(files, 'Back up installation', () => backup(api))
  const input = el('input', side)
  input.type = 'file'
  input.accept = '.promin'
  input.hidden = true
  input.onchange = () => {
    const file = input.files[0]
    input.value = ''
    restore(api, file)
  }
  button(files, 'Restore installation', () => input.click())
  el('small', side, 'Includes the saved room and its media. Pairing and Wi-Fi stay on this device.')
  el('hr', side)
}
