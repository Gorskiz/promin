import { effectNames } from './fx.js'

// Bindings stay on the controller. A room file can never request MIDI access.
const storageKey = 'promin.midi.v1'
let api, access, learning, held, refresh, connecting = false
const inputs = new Set(), down = new Set(), mappings = new Map()
try {
  for (const [id, target] of JSON.parse(localStorage.getItem(storageKey) || '[]'))
    if (typeof id === 'string' && typeof target === 'string' && Array.isArray(JSON.parse(id)))
      mappings.set(id, target)
} catch { /* Storage can be unavailable in private windows. */ }

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...mappings]))
  } catch {
    api.say('MIDI mappings will last until you close this page.')
  }
  api.ui()
}

export function controlFrame(current) {
  api = current
  if (held && api.p.pad === held.effect && performance.now() - (held.last || 0) > 450) {
    held.last = performance.now()
    api.previewLive()
  }
}

function release() {
  if (held && api.p.pad === held.effect) {
    delete api.p.pad
    api.previewLive()
    api.queue()
  }
  held = null
}

function receive({ data, currentTarget }) {
  const [status, number, value] = data
  const kind = status >> 4, note = kind === 8 || kind === 9
  if (data.length !== 3 || (!note && kind !== 11)) return
  const key = JSON.stringify([currentTarget.id, 1 + (status & 15), note ? 'Note' : 'CC', number])
  const pressed = note ? kind === 9 && value > 0 : value >= 64
  const rising = pressed && !down.has(key)
  if (pressed) down.add(key)
  else down.delete(key)
  if (!pressed && held?.key === key) release()
  if (learning) {
    if (note && !pressed) return
    mappings.set(key, learning)
    learning = null
    persist()
    return
  }
  const target = mappings.get(key)
  if (!target) return
  const { p, go, change } = api
  const [type, index] = target.split(':')
  if (type === 'pad') {
    if (rising && effectNames.includes(index)) {
      held = { key, effect: index }
      p.pad = index
      api.previewLive()
      api.queue()
    }
    return
  }
  if (type === 'blackout') {
    if (rising) change(() => { p.black = !p.black })
    return
  }
  if (type === 'scene' || type === 'next' || type === 'previous') {
    if (rising) {
      if (type !== 'scene') go(p.active + (type === 'next' ? 1 : -1))
      else if (p.scenes[+index]) go(+index)
    }
    return
  }
  if (note && !pressed) return
  const x = value / 127
  switch (type) {
    case 'intensity': p.intensity = x * 3; break
    case 'saturation': p.saturation = x * 2; break
    case 'bpm': p.bpm = Math.round(30 + 210 * x); break
    case 'mix': {
      const i = p.mix?.index ?? p.nextScene
      const index = p.scenes[i] && i !== p.active ? i : (p.active + 1) % p.scenes.length
      if (x && index !== p.active) p.mix = { index, amount: x }
      else delete p.mix
      break
    }
    case 'fx':
      if (!p.fx?.[+index]) return
      p.fx[+index].amount = x
      break
    case 'opacity': api.layer().opacity = x; break
    case 'speed': api.layer().speed = .25 + 3.75 * x; break
    default: return
  }
  // Avoid a full history snapshot and inspector rebuild per knob tick.
  api.invalidate(['intensity', 'saturation', 'bpm'].includes(type))
  api.previewLive()
  api.queue()
  clearTimeout(refresh)
  refresh = setTimeout(() => api.ui(), 150)
}

function connectInputs() {
  const next = new Set([...access.inputs.values()].filter(input => input.state === 'connected'))
  for (const input of inputs) {
    if (next.has(input)) continue
    input.onmidimessage = null
    inputs.delete(input)
    down.clear()
    release()
  }
  for (const input of next) {
    if (inputs.has(input)) continue
    inputs.add(input)
    input.onmidimessage = receive
  }
  api.ui()
}

async function enable() {
  if (connecting) return
  if (!navigator.requestMIDIAccess)
    return api.say('Use a Web MIDI browser on HTTPS or localhost.')
  connecting = true
  try {
    access = await navigator.requestMIDIAccess({ sysex: false })
    access.onstatechange = connectInputs
    connectInputs()
  } catch (e) {
    api.say('Could not enable MIDI. ' + e.message)
  } finally {
    connecting = false
  }
}

function disable() {
  access.onstatechange = null
  for (const input of inputs) {
    input.onmidimessage = null
    input.close().catch(() => {})
  }
  inputs.clear()
  down.clear()
  release()
  learning = access = null
  api.ui()
}

export function controlTools(current) {
  controlFrame(current)
  const { side, el, row, button, p, scene, change } = api
  const cue = scene()
  const input = el('input', el('label', side, 'OSC timecode cue (seconds)'))
  Object.assign(input, { type: 'number', min: 0, max: 86400, step: 'any', placeholder: 'Unassigned', value: cue.timecode ?? '' })
  input.onchange = () => {
    if (!input.reportValidity()) return
    change(() => {
      if (input.value === '') delete cue.timecode
      else cue.timecode = input.valueAsNumber
    })
  }
  el('small', side, 'OSC, Link and Art-Net require server setup. DMX follows the first surface unless you set a scene color.')
  button(side, cue.dmx ? 'Follow surface color' : 'Set DMX scene color', () => change(() => {
    if (cue.dmx) delete cue.dmx
    else cue.dmx = { color: cue.layers[p.surfaces[0].id].color || '#ffffff', dimmer: 1 }
  }))
  if (cue.dmx) {
    api.field('DMX color', cue.dmx, 'color', 'color', [], false, side)
    api.field('DMX dimmer', cue.dmx, 'dimmer', 'range', [0, 1, .01], false, side)
  }
  if (!access) {
    button(side, 'Enable MIDI', enable)
    return
  }
  const devices = [...inputs].map(input => input.name || input.id)
  button(side, 'Disable MIDI', disable, true)
  el('p', side, devices.join(', ') || 'Connect a MIDI device to learn a control.')
  const targets = new Map([
    ['intensity', 'Brightness'], ['saturation', 'Saturation'], ['bpm', 'Tempo'],
    ['mix', 'Crossfader'], ['opacity', 'Selected layer opacity'], ['speed', 'Selected layer speed'],
    ['blackout', 'Toggle blackout'], ['next', 'Next scene'], ['previous', 'Previous scene'],
    ...p.scenes.map((s, i) => ['scene:' + i, 'Scene ' + (i + 1) + ' · ' + s.name]),
    ...(p.fx || []).map((f, i) => ['fx:' + i, 'FX ' + (i + 1) + ' · ' + f.type]),
    ...effectNames.map(name => ['pad:' + name, 'Hold ' + name]),
  ])
  if (learning) {
    el('p', side, 'Move a knob or press a note for ' + targets.get(learning) + '.')
    button(side, 'Cancel learn', () => { learning = null; api.ui() })
  } else {
    const picker = el('select', el('label', side, 'MIDI target'))
    for (const [id, label] of targets) picker.add(new Option(label, id))
    button(side, 'Learn MIDI', () => { learning = picker.value; api.ui() }).disabled = !inputs.size
  }
  for (const [id, target] of mappings) {
    const [port, channel, kind, number] = JSON.parse(id)
    const box = row(side)
    el('small', box, (access.inputs.get(port)?.name || 'Offline') + ' · Ch ' + channel + ' ' + kind + ' ' + number + ' → ' + (targets.get(target) || target))
    button(box, 'Remove', () => {
      if (held?.key === id) release()
      mappings.delete(id)
      persist()
    })
  }
}
