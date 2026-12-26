import { audioDefaults } from './beat.js'

const sources = [
  ['sub', 'Sub', '25–65 Hz'],
  ['bass', 'Bass', '65–185 Hz'],
  ['lowMid', 'Low mid', '185–500 Hz'],
  ['mid', 'Mid', '500 Hz–2 kHz'],
  ['presence', 'Presence', '2–5.5 kHz'],
  ['high', 'High', '5.5–16 kHz'],
  ['energy', 'Energy'],
  ['kick', 'Kick'],
  ['snare', 'Snare'],
  ['hat', 'Hi-hat'],
  ['vocal', 'Vocal'],
  ['build', 'Build'],
  ['drop', 'Drop'],
  ['silence', 'Silence'],
]

// The inspector is rebuilt on edits. Keep only the current meter elements.
let meters = []
export function updateAudio(clock) {
  if (!meters.length) return
  if (!meters[0][1].isConnected) {
    meters = []
    return
  }
  for (const [key, meter] of meters) {
    const value = clock?.bands?.[key] ?? 0
    if (value !== meter.value) meter.value = value
  }
}

function slider(api, parent, text, obj, key, limits) {
  const input = api.field(text, obj, key, 'range', limits, false, parent)
  input.parentElement.firstChild.textContent = text + ' · ' + input.value
}

export function audioTools(api) {
  const { p, side, el, row, toggle, button, change, getClock } = api
  const grid = el('div', side)
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 14px'
  meters = sources.map(([key, name, range]) => {
    const label = el('label', grid, name)
    label.style.cssText = 'margin:0;gap:0'
    if (range) label.title = range
    const meter = el('meter', label)
    meter.style.width = '100%'
    meter.setAttribute('aria-label', range ? name + ' · ' + range : name)
    return [key, meter]
  })
  updateAudio(getClock())
  if (!p.audio || typeof p.audio !== 'object' || Array.isArray(p.audio)) p.audio = {}
  const settings = p.audio
  for (const [key, value] of Object.entries(audioDefaults)) settings[key] ??= value
  slider(api, side, 'Sensitivity ×', settings, 'sensitivity', [0, 4, 0.05])
  slider(api, side, 'Smoothing (ms)', settings, 'smoothing', [0, 500, 5])
  slider(api, side, 'Attack (ms)', settings, 'attack', [0, 500, 5])
  slider(api, side, 'Decay (ms)', settings, 'decay', [0, 3000, 10])
  const controls = row(side)
  const sync = toggle(controls, 'Tempo sync', settings, 'sync')
  sync.setAttribute('aria-pressed', String(settings.sync))
  button(controls, 'Reset audio', () => change(() => Object.assign(settings, audioDefaults)))
  el('p', side, 'Sync follows the beat for reactive loops and Pulse. Turn it off to keep the project tempo.')
}

export function layerAudioTools(api) {
  const { layer, side, el, button, field, change, invalidate } = api
  const b = layer()
  if (!b?.react) {
    el('p', side, 'Turn on Audio reactive above to assign a sound to this layer.')
    return
  }
  const routes = Array.isArray(b.routes)
    ? b.routes.filter(route => route && typeof route === 'object')
    : []
  const media = b.source === 'Studio feed' || /\.[a-z0-9]+$/i.test(b.source)
  const targets = [['pulse', 'Pulse'], ['opacity', 'Opacity']]
  if (media) {
    targets.push(['zoom', 'Zoom'], ['panX', 'Pan horizontally'], ['panY', 'Pan vertically'])
  } else {
    targets.push(['hue', 'Ink hue'])
  }
  if (!routes.length)
    el('p', side, 'This layer follows the bass beat. Add a route to choose what drives it.')
  const setRoutes = next => change(() => {
    if (next.length) b.routes = next
    else delete b.routes
    invalidate()
  })
  for (const [i, route] of routes.entries()) {
    const group = el('div', side)
    el('hr', group)
    field('Audio source', route, 'source', 'select', sources, false, group)
    const target = field('Visual target', route, 'target', 'select', targets, false, group)
    target.onchange = () => change(() => {
      route.target = target.value
      if (route.target === 'pulse') route.amount = Math.abs(route.amount ?? 1)
      if (route.target === 'opacity' && (b.opacity ?? 1) === 1)
        route.amount = -Math.abs(route.amount ?? 1)
      invalidate()
    })
    slider(api, group, 'Amount', route, 'amount', [route.target === 'pulse' ? 0 : -1, 1, 0.05])
    if (route.target === 'opacity')
      el('p', group, 'Use a negative amount to dim, or lower the base opacity to leave room to brighten.')
    if (route.target === 'zoom' && b.fit === 'Stretch')
      el('p', group, 'Choose Contain or Cover to enable zoom.')
    if (!targets.some(([key]) => key === route.target))
      el('p', group, 'Select a target supported by this source.')
    button(group, 'Remove route ' + (i + 1), () => setRoutes(routes.filter((_, index) => i !== index)))
  }
  if (routes.length < 6) {
    const next = !routes.length
      ? { source: 'kick', target: 'pulse', amount: 1 }
      : { source: 'mid', target: media ? 'zoom' : 'hue', amount: 0.35 }
    button(side, 'Add audio route', () => setRoutes([...routes, next]))
  }
}
