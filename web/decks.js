import { renderer, effects, festive } from './engine.js'
import { nyeNames } from './nye.js'
import { effectNames } from './fx.js'

// Preferences travel with the room. Only the controller that pressed Start
// owns the transport, so a second controller cannot double-trigger the show.
const defaults = {
  preset: 'Custom', genre: 'Any', palette: 'Any', aesthetic: 'Any',
  collection: 'All scenes', energy: 60, duration: 24, motion: 'Balanced',
}
const presets = {
  'Underground Techno': ['Techno', 'Cool', 'Geometric', 84, 16, 'Bold'],
  'Psychedelic Forest': ['Trance', 'Green', 'Organic', 72, 24, 'Bold'],
  'Disco Inferno': ['Disco', 'Warm', 'Neon', 90, 12, 'Bold'],
  Afterhours: ['Ambient', 'Cool', 'Organic', 24, 48, 'Soft'],
  'Christmas Rave': ['House', 'Warm', 'Festive', 80, 16, 'Balanced'],
  "New Year's Eve": ['House', 'Any', 'Neon', 78, 20, 'Balanced'],
}
const transitions = ['crossfade', 'liquid', 'particle', 'tunnel', 'kaleidoscope', 'zoom']
const genres = {
  Techno: /industrial|techno|grid|engine|laser|chrome|contour/i,
  Trance: /trance|acid|prism|orbit|fractal|spiral/i,
  Disco: /disco|dance|glitter|spark|pulse|mirror/i,
  House: /house|club|bloom|pulse|laser|shuffle/i,
  Ambient: /ambient|aurora|cloud|water|frost|slow/i,
}
const looks = {
  Geometric: /geometric|prism|contour|grid|engine|tunnel|line/i,
  Organic: /organic|forest|liquid|bloom|aurora|wave|water/i,
  Neon: /neon|laser|acid|pulse|voltage|midnight/i,
  Festive: /festive|christmas|new year|candy|santa|frost/i,
}
const clamp = x => Math.max(0, Math.min(1, x))
const indexAfter = p => (p.active + 1) % p.scenes.length
const takeover = (p, now) => p.newYearAt > 0 && now >= p.newYearAt - 300000

function sources(p) {
  return new Map([
    ...effects.filter(file => !['Solid', 'Grid', 'Countdown'].includes(file)).map(file =>
      [file, { file, name: file, group: nyeNames.includes(file) ? 'New Year' :
        festive.includes(file) ? 'Christmas' : 'Patterns' }]),
    ...p.assets.map(a => [a.file, { ...a, group: a.group || 'Imports' }]),
  ])
}

function describe(p) {
  const library = sources(p)
  return p.scenes.map((scene, index) => {
    const layers = Object.values(scene.layers)
    const files = [...new Set(layers.map(b => b.source))]
    const assets = files.map(file => library.get(file)).filter(Boolean)
    const groups = assets.map(a => a.group)
    const words = [scene.name, ...files, ...groups, ...assets.map(a => a.name)].join(' ')
    const colors = layers.map(b => {
      if (!/^#[\da-f]{6}$/i.test(b.color)) return ''
      const [r, g, blue] = b.color.slice(1).match(/../g).map(n => parseInt(n, 16))
      if (Math.max(r, g, blue) - Math.min(r, g, blue) < 30) return 'Neutral'
      return g > Math.max(r, blue) ? 'Green' : r > blue ? 'Warm' : 'Cool'
    })
    const speed = layers.reduce((sum, b) => sum + (b.speed ?? 1), 0) / layers.length
    const energy = clamp(.45 * speed + (layers.some(b => b.react) ? .13 : 0) +
      (/pulse|laser|rave|voltage|acid|spark/i.test(words) ? .28 : 0) -
      (/aurora|ambient|slow|frost/i.test(words) ? .24 : 0))
    return { index, words, groups, colors, files, energy }
  })
}

function choose(pool, active, prefs, history, level, drop) {
  const candidates = pool.filter(s => s.index !== active &&
    (prefs.collection === 'All scenes' || s.groups.includes(prefs.collection)))
  // Leave at least one choice in small collections. Penalize the same source
  // under a different scene name even after its scene leaves the exclusion set.
  const recent = history.slice(0, Math.min(4, Math.max(0, candidates.length - 1)))
  const target = drop ? 1 : clamp(prefs.energy / 100 * .65 + level * .35)
  const score = s => Number(!!genres[prefs.genre]?.test(s.words)) +
    Number(!!looks[prefs.aesthetic]?.test(s.words)) +
    Number(s.colors.includes(prefs.palette)) -
    Math.abs(s.energy - target) * (drop ? 8 : 3) -
    (recent.some(h => h.index === s.index) ? 20 : 0) -
    history.reduce((n, h, i) => n + (s.files.some(f => h.files.includes(f)) ? 3 / (i + 1) : 0), 0)
  return candidates.map(s => ({ index: s.index, score: score(s) }))
    .sort((a, b) => b.score - a.score)[0]?.index
}

// Maintain a bar origin while the tracker reports a new beatAt on every hit.
function grid(p, clock, s) {
  const sync = p.audio?.sync !== false && clock.tempo > 0 && clock.beatAt > 0
  const period = 60000 / (sync ? clock.tempo : p.bpm || 120)
  if (sync && s.hit !== clock.beatAt) {
    s.hit = clock.beatAt
    const beat = Math.round((s.hit - (s.origin ?? s.hit)) / period)
    s.origin = s.hit - ((beat % 4 + 4) % 4) * period
  }
  return { period, origin: (sync ? s.origin : s.tapAt) ?? s.start, sync }
}
function boundary(time, { period, origin }, beats) {
  if (!beats) return time
  const step = beats * period
  return origin + (Math.floor((time - origin) / step) + 1) * step
}

let session, monitor, drawPreview, mediaBase, ui
export function stopAutoVJ() {
  if (!session) return
  session.running = false
  session.pending = session.release = session.due = null
  if (ui?.start) {
    ui.start.textContent = 'Start Auto VJ'
    ui.start.setAttribute('aria-pressed', 'false')
    ui.start.classList.remove('on')
    ui.status.textContent = session.p.autoVJ?.preset || defaults.preset
  }
}
function state({ p, now }) {
  if (session?.p !== p) {
    session = { p, start: p.start ?? now(), history: [], taps: [], snap: 0, cueAt: now() }
  }
  return session
}

function cue(api, s, index) {
  if (api.p.nextScene === index) return
  api.p.nextScene = index
  s.cueAt = api.now()
  api.previewLive()
  api.queue()
}
function take(api, s, index) {
  const { p } = api
  s.pending = null
  if (!p.scenes[index] || index === p.active) return
  s.history.unshift(describe(p)[p.active])
  s.history.length = Math.min(s.history.length, 8)
  s.since = s.cueAt = api.now()
  s.due = s.release = null
  delete p.mix
  delete p.nextScene
  api.go(index)
}
function automatic(api, s, time, timing, clock) {
  const { p } = api
  if (p.auto || p.mix?.amount || p.timeline?.armed || p.black || takeover(p, time)) {
    s.due = null
    s.since = time
    s.status = 'Paused'
    return
  }
  const prefs = { ...defaults, ...p.autoVJ }
  const { energy = clock.level ?? .5, build = 0, drop = 0 } = clock.bands || {}
  const elapsed = time - s.since
  const duration = prefs.duration * 1000
  const hit = drop >= .55 && elapsed >= Math.min(8000, duration / 2)
  const building = build >= .5 && elapsed < duration + Math.min(8000, timing.period * 8)
  if (s.due == null || !p.scenes[p.nextScene] || p.nextScene === p.active || hit && !s.drop) {
    s.drop = hit
    s.due = hit ? boundary(time, timing, 1) : boundary(s.since + duration - 1, timing, 4)
    const index = choose(describe(p), p.active, prefs, s.history, energy, hit)
    if (index == null) {
      s.running = false
      api.say('Add another scene from this collection to run Auto VJ.')
      api.ui()
      return
    }
    cue(api, s, index)
  }
  if (time >= s.due && building && !s.drop) s.due = boundary(time, timing, 4)
  s.status = s.drop ? 'Drop' : building ? 'Build' : 'Playing'
  if (time < s.due || s.held) return
  const choices = prefs.motion === 'Soft' ? ['crossfade'] :
    prefs.motion === 'Balanced' ? ['crossfade', 'liquid', 'zoom'] : transitions.slice(1)
  const type = choices[(s.count++ + (s.drop ? 2 : 0)) % choices.length]
  const beats = s.drop ? 1 : prefs.motion === 'Soft' ? 4 : 2
  p.transition = { type, beats, ms: Math.round(timing.period * beats) }
  take(api, s, p.nextScene)
}

function clearHold(api, s) {
  if (!s?.held) return
  s.held.pad.classList.remove('held')
  s.held = null
  delete s.p.pad
  api.previewLive()
  api.queue()
}
function holdPad(api, s, pad, effect) {
  const press = id => {
    clearHold(api, s)
    s.held = { pad, effect, id, at: boundary(api.now(), grid(api.p, api.getClock(), s), s.snap) }
    pad.classList.add('held')
    if (!s.snap) {
      api.p.pad = effect
      api.previewLive()
    }
  }
  const end = id => {
    if (s.held?.pad === pad && s.held.id === id) clearHold(api, s)
  }
  pad.onpointerdown = e => {
    if (e.button !== 0) return
    pad.setPointerCapture(e.pointerId)
    press(e.pointerId)
  }
  pad.onpointerup = pad.onpointercancel = pad.onlostpointercapture = e => end(e.pointerId)
  pad.onkeydown = e => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat) press(e.key)
    }
  }
  pad.onkeyup = e => end(e.key)
  pad.onblur = () => { if (s.held?.pad === pad) clearHold(api, s) }
  pad.oncontextmenu = e => e.preventDefault()
}

function select(api, parent, label, items, current, set) {
  const box = api.el('label', parent, label)
  const input = api.el('select', box)
  for (const item of items) {
    const [key, text] = Array.isArray(item) ? item : [item, item]
    input.add(new Option(text, key))
  }
  input.value = current
  input.onchange = () => set(input.value)
  return input
}
function range(api, parent, name, max, value, update) {
  const box = api.el('label', parent, name)
  const readout = api.el('span', box)
  const input = api.el('input', box)
  input.type = 'range'
  input.min = 0
  input.max = max
  input.setAttribute('aria-label', name)
  box.className = 'deck-range'
  const show = n => {
    input.value = Math.round(n * 100)
    readout.textContent = input.value + '%'
    input.setAttribute('aria-valuetext', readout.textContent)
  }
  show(value)
  input.oninput = () => {
    show(input.value / 100)
    update(input.value / 100)
  }
  return show
}

function automation(api, s, root) {
  const { p, el, button, change } = api
  const prefs = { ...defaults, ...p.autoVJ }
  const bar = el('div', root)
  bar.className = 'deck-bar'
  const start = ui.start = button(bar, s.running ? 'Stop Auto VJ' : 'Start Auto VJ', () => {
    if (s.running) {
      s.running = false
      api.ui()
      return
    }
    change(() => {
      s.running = true
      s.since = api.now()
      s.due = s.pending = s.release = null
      s.count = 0
      delete p.mix
      p.auto = false
      p.autoVJ = prefs
    })
  }, s.running)
  start.setAttribute('aria-pressed', !!s.running)
  ui.status = el('small', bar, s.running ? 'Listening' : prefs.preset)
  const details = el('details', root)
  details.open = !!s.open
  details.ontoggle = () => { if (details.isConnected) s.open = details.open }
  el('summary', details, 'Auto VJ settings')
  const form = el('div', details)
  form.className = 'deck-pair'
  const save = values => change(() => {
    p.autoVJ = { ...prefs, preset: 'Custom', ...values }
    s.due = null
  })
  select(api, form, 'Preset', ['Custom', ...Object.keys(presets)], prefs.preset, preset => {
    if (preset === 'Custom') return save({})
    const [genre, palette, aesthetic, energy, duration, motion] = presets[preset]
    save({ preset, genre, palette, aesthetic, energy, duration, motion })
  })
  const library = [...sources(p).values()]
  const groups = [...new Set(library.map(a => a.group))]
  for (const [key, title, options] of [
    ['collection', 'Collection', ['All scenes', ...groups]],
    ['genre', 'Genre', ['Any', ...Object.keys(genres)]],
    ['aesthetic', 'Aesthetic', ['Any', ...Object.keys(looks)]],
    ['palette', 'Palette', ['Any', 'Cool', 'Warm', 'Green', 'Neutral']],
    ['motion', 'Transition intensity', ['Soft', 'Balanced', 'Bold']],
    ['duration', 'Scene duration', [8, 12, 16, 20, 24, 32, 48, 60, 90, 120].map(n => [n, n + ' s'])],
    ['energy', 'Target energy', [10, 24, 40, 60, 72, 78, 80, 84, 90, 100].map(n => [n, n + '%'])],
  ]) select(api, form, title, options, prefs[key], value =>
    save({ [key]: typeof prefs[key] === 'number' ? +value : value }))
  const used = new Set(describe(p).flatMap(scene => scene.files))
  const missing = library.filter(a => a.group === prefs.collection && !used.has(a.file))
    .slice(0, 128 - p.scenes.length)
  if (missing.length) button(details, 'Add ' + missing.length + ' unused sources as scenes', () =>
    change(() => {
      for (const a of missing) {
        const layers = Object.fromEntries(p.surfaces.map(({ id }) => [id, {
          source: a.file, react: true, color: p.scenes[p.active].layers[id].color || '#a3c9ff',
          cast: a.cast, beats: a.beats, fit: a.portrait ? 'Stretch' : 'Contain',
        }]))
        p.scenes.push({ name: a.name, layers })
      }
      s.due = null
    }))
  el('small', details, 'Uses matching scenes. Keep this controller open. Builds extend a scene and drops can bring the next one in early.')
}

export function deckTools(api) {
  const { p, side, el, button, now } = api
  const s = state(api)
  clearHold(api, s)
  ui?.events.abort()
  const root = el('section', side)
  side.prepend(root)
  root.id = 'decks'
  ui = { root, events: new AbortController(), last: -Infinity }
  const { signal } = ui.events
  const cancel = () => clearHold(api, s)
  window.addEventListener('blur', cancel, { signal })
  window.addEventListener('pagehide', cancel, { signal })
  document.addEventListener('visibilitychange', cancel, { signal })
  function group(cls = 'deck-pair') {
    const node = el('div', root)
    node.className = cls
    return node
  }
  const screens = group('deck-pair deck-monitors')
  const live = el('div', screens)
  const preview = el('div', screens)
  ui.liveName = el('b', live)
  ui.cueName = el('b', preview)
  ui.live = el('canvas', live)
  ui.live.width = 320
  ui.live.height = 180
  monitor ??= document.createElement('canvas')
  preview.append(monitor)
  ui.live.setAttribute('aria-label', 'Live monitor')
  monitor.setAttribute('aria-label', 'Preview monitor')
  const target = () => {
    const index = p.mix?.index ?? p.nextScene
    return p.scenes[index] && index !== p.active ? index : indexAfter(p)
  }
  const manual = stopAutoVJ
  const trigger = index => {
    manual()
    cue(api, s, index)
    if (s.snap) {
      s.pending = { index, at: boundary(now(), grid(p, api.getClock(), s), s.snap) }
      api.ui()
    } else take(api, s, index)
  }
  const bar = group('deck-transport')
  const black = button(bar, p.black ? 'Restore' : 'Blackout', () => {
    s.pending = null
    cancel()
    api.change(() => { p.black = !p.black })
    api.previewLive()
  }, p.black)
  black.className = p.black ? 'deck-black lit' : 'deck-black'
  button(bar, 'Release', () => {
    cancel()
    s.pending = null
    if (p.mix) s.release = { at: now(), amount: p.mix.amount }
    else api.ui()
  })
  ui.take = button(bar, 'Take', () => trigger(target()))
  ui.take.className = 'deck-take'
  ui.take.disabled = p.scenes.length < 2
  ui.mix = range(api, root, 'Crossfader', 100, p.mix?.amount || 0, amount => {
    manual()
    const index = target()
    if (amount && index !== p.active) p.mix = { index, amount }
    else delete p.mix
    api.previewLive()
    api.queue()
  })
  const timing = group('deck-transport')
  const tap = button(timing, 'Tap BPM', () => {
    const t = now()
    if (t - s.tapAt > 2050) s.taps = []
    if (t - s.tapAt < 250) return
    s.tapAt = t
    s.taps = [...s.taps.slice(-7), t]
    if (s.taps.length > 1) {
      p.bpm = Math.max(30, Math.round(60000 * (s.taps.length - 1) / (t - s.taps[0])))
      api.invalidate(true)
      api.queue()
    }
  })
  tap.title = 'Tap twice or more to set project tempo'
  ui.bpm = el('b', timing)
  select(api, timing, 'Trigger', [[0, 'Instant'], [1, 'Beat'], [4, 'Bar']], s.snap, v => {
    s.snap = +v
    s.pending = null
  })
  const padsHeader = group('deck-bar')
  el('h3', padsHeader, 'Scene pads')
  button(padsHeader, s.launch ? 'Launch mode' : 'Cue mode', () => {
    s.launch = !s.launch
    api.ui()
  }, s.launch).title = 'Switch between preview and one-tap launch'
  const pads = group('deck-pads')
  ui.pads = p.scenes.map((scene, i) => {
    const pad = button(pads, '', () => {
      if (i === p.active) return
      if (s.launch) return trigger(i)
      manual()
      if (p.mix && p.mix.index !== i) delete p.mix
      cue(api, s, i)
      api.ui()
    })
    el('small', pad, String(i + 1).padStart(2, '0'))
    el('span', pad, scene.name)
    pad.title = scene.name
    pad.disabled = i === p.active
    return pad
  })
  pads.scrollTop = s.scroll || 0
  pads.onscroll = () => { s.scroll = pads.scrollTop }
  const transitionsBox = group()
  const transition = !p.transition || p.transition.type === 'cut'
    ? { type: 'crossfade', ms: 0 } : p.transition
  select(api, transitionsBox, 'Transition', transitions.map(v => [v, v[0].toUpperCase() + v.slice(1)]),
    transition.type, type => api.change(() => { p.transition = { ...transition, type, ms: transition.ms || 1200 } }))
  select(api, transitionsBox, 'Fade duration', [
    [0, 'Cut'], [400, '0.4 s'], [1200, '1.2 s'], [2400, '2.4 s'],
    ...[1, 2, 4, 8, 16].map(n => ['b' + n, n + (n === 1 ? ' beat' : ' beats')]),
  ], transition.beats ? 'b' + transition.beats : transition.ms, value => api.change(() => {
    const beats = value.startsWith('b') ? +value.slice(1) : undefined
    const ms = beats ? Math.round(grid(p, api.getClock(), s).period * beats) : +value
    p.transition = { type: transition.type, ms, beats }
  }))
  range(api, root, 'Energy', 300, p.intensity ?? 1, value => {
    p.intensity = value
    api.previewLive()
    api.invalidate(true)
    api.queue()
  })
  const fxHeader = group('deck-bar')
  el('h3', fxHeader, 'Hold FX')
  ui.level = el('meter', fxHeader)
  ui.level.setAttribute('aria-label', 'Audio energy')
  const fx = group('deck-pads deck-fx')
  for (const name of effectNames) holdPad(api, s, button(fx, name, null), name)
  automation(api, s, root)
}

export function deckFrame(api) {
  if (!api.p || !session) return
  const { p } = api, s = state(api), time = api.now()
  const clock = api.getClock(), timing = grid(p, clock, s)
  if (s.held && !s.held.pad.isConnected) clearHold(api, s)
  if (s.held && time >= s.held.at && p.pad !== s.held.effect) {
    p.pad = s.held.effect
    api.previewLive()
  }
  if (s.held && time - (s.sent || 0) > 400) {
    s.sent = time
    api.previewLive()
  }
  if (s.release && p.mix) {
    const k = clamp((time - s.release.at) / 420)
    p.mix.amount = s.release.amount * (1 - k) ** 2
    ui?.mix(p.mix.amount)
    if (k === 1) {
      delete p.mix
      s.release = null
      api.queue()
    }
    api.previewLive()
  }
  if (p.black || takeover(p, time) || p.timeline?.armed || s.pending?.index !== p.nextScene)
    s.pending = null
  if (s.pending && time >= s.pending.at) take(api, s, s.pending.index)
  if (s.running) automatic(api, s, time, timing, clock)
  if (!ui?.root.isConnected) {
    if (ui) {
      ui.events.abort()
      ui = null
      // One empty pass frees decoder handles when leaving Perform.
      drawPreview?.({ ...p, black: true }, time, api.view)
    }
    return
  }
  if (document.hidden || time - ui.last < 83 && time >= ui.last) return
  ui.last = time
  const index = p.mix?.index ?? p.nextScene
  const next = p.scenes[index] && index !== p.active ? index : indexAfter(p)
  ui.liveName.textContent = 'Live · ' + (p.black ? 'Blackout' : takeover(p, time) ? 'New Year' : p.scenes[p.active].name)
  ui.cueName.textContent = 'Preview · ' + p.scenes[next].name
  ui.pads.forEach((pad, i) => {
    pad.classList.toggle('current', i === p.active)
    pad.classList.toggle('cued', i === next && i !== p.active)
    pad.setAttribute('aria-pressed', i === next && i !== p.active)
  })
  ui.take.textContent = s.pending ? 'In ' + ((s.pending.at - time) / 1000).toFixed(1) + ' s' : 'Take'
  ui.bpm.textContent = Math.round(60000 / timing.period) + (timing.sync ? ' sync' : ' BPM')
  ui.level.value = clock.bands?.energy ?? clock.level ?? 0
  if (s.running) ui.status.textContent = s.status + (s.due ? ' · ' + Math.max(0, Math.ceil((s.due - time) / 1000)) + ' s' : '')
  ui.live.getContext('2d').drawImage(api.stage, 0, 0, 320, 180)
  mediaBase = api.media
  drawPreview ??= renderer(monitor, file => file === 'studio-feed' ? file : mediaBase + '/' + file)
  drawPreview({ ...p, active: next, start: s.cueAt, grid: false, solo: null, black: false,
    mix: null, nextScene: null, pad: null, transition: null, newYearAt: null },
    time, api.view, clock.level, false, p.audio?.sync === false ? { ...clock, tempo: 0 } : clock)
}
