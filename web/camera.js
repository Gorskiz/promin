import { cols, rows, modes, partyModes } from './interaction.js'

const count = cols * rows

// Keep all color samples inside the controller. Two binary planes use 450 words.
export function tracker() {
  const background = new Float32Array(count * 4)
  const previous = new Uint8Array(count * 4)
  const foreground = new Uint8Array(count)
  const moving = new Uint8Array(count)
  const queue = new Int32Array(count)
  const offsets = new Float32Array(99)
  const previousShift = [0, 0, 0]
  let samples = 0,
    sequence = 0

  return (rgba, { sensitivity = 55, mirror = true } = {}, learning = false) => {
    const threshold = 80 - Math.max(0, Math.min(100, sensitivity)) * 0.65
    const learn = learning || !samples
    const rate = learn ? 1 / Math.min(8, ++samples) : 0.02
    // A camera exposure change affects most of the room at once. Estimate it
    // from sparse samples, leaving localized motion in the residual.
    const shift = [0, 0, 0]
    if (!learn) {
      for (let channel = 0; channel < 3; channel++) {
        for (let i = 0; i < offsets.length; i++) {
          const j = 4 * Math.floor((i * count) / offsets.length) + channel
          offsets[i] = rgba[j] - background[j]
        }
        shift[channel] = offsets.sort()[49]
      }
    }
    for (let i = 0; i < count; i++) {
      let diff = 0,
        delta = 0
      const j = i * 4
      for (let k = j; k < j + 3; k++) {
        const value = rgba[k] - shift[k - j]
        diff = Math.max(diff, Math.abs(value - background[k]))
        delta = Math.max(delta, Math.abs(value - previous[k] + previousShift[k - j]))
      }
      if (learn || diff < threshold) {
        for (let k = j; k < j + 3; k++)
          background[k] += rate * (rgba[k] - shift[k - j] - background[k])
      }
      const dest = mirror ? i + cols - 1 - 2 * (i % cols) : i
      foreground[dest] = diff >= threshold
      moving[dest] = delta >= threshold * 0.7
    }
    previous.set(rgba)
    for (let i = 0; i < 3; i++) previousShift[i] = shift[i]
    if (learn) return []

    // Discard small specks. Keep all dancers, but use one connected body for gestures.
    const packet = new Array(8 + count / 8).fill(0)
    packet[0] = 1
    packet[1] = sequence = (sequence + 1) & 65535
    let largest = 0
    for (let i = 0; i < count; i++) {
      if (!foreground[i]) continue
      let size = 0,
        sx = 0,
        sy = 0
      function visit(j) {
        if (!foreground[j]) return
        foreground[j] = 0
        queue[size++] = j
      }
      visit(i)
      for (let n = 0; n < size; n++) {
        const j = queue[n],
          x = j % cols
        sx += x
        sy += Math.floor(j / cols)
        if (x) visit(j - 1)
        if (x < cols - 1) visit(j + 1)
        visit(j - cols)
        visit(j + cols)
      }
      if (size < 8) continue
      const cx = sx / size,
        cy = sy / size
      let left = 0,
        right = 0
      for (let n = 0; n < size; n++) {
        const j = queue[n],
          x = j % cols,
          y = Math.floor(j / cols)
        packet[8 + (j >> 3)] |= (1 + 2 * moving[j]) << ((j % 8) * 2)
        if (size <= largest || y > cy + 1) continue
        // Prefer outstretched upper extremities over the head or feet.
        const score = Math.abs(x - cx) + (cy - y) * 0.45
        if (x < cx && score > left) {
          left = score
          packet[4] = x
          packet[5] = y
        }
        if (x >= cx && score > right) {
          right = score
          packet[6] = x
          packet[7] = y
        }
      }
      if (size > largest) {
        largest = size
        packet[2] = Math.round(cx)
        packet[3] = Math.round(cy)
        if (!left) {
          packet[4] = packet[2]
          packet[5] = packet[3]
        }
        if (!right) {
          packet[6] = packet[2]
          packet[7] = packet[3]
        }
      }
    }
    return packet
  }
}

// Permission, video, calibration and the live packet are never part of project history.
let session,
  settings,
  clearUntil = 0
function stop(s) {
  if (session !== s) return
  session = null
  clearUntil = performance.now() + 1000
  s.stream?.getTracks().forEach((track) => {
    track.onended = track.onmute = null
    track.stop()
  })
  s.video.srcObject = null
  s.context.clearRect(0, 0, cols, rows)
  s.track = s.packet = null
  s.indicator?.remove()
  window.removeEventListener('pagehide', s.close)
  s.ui()
}

function calibrate(s) {
  s.track = tracker()
  s.packet = []
  s.readyAt = 0
  feedback(s, 'Step out of view for two seconds.')
}

// Preview exactly the shared mask so performers can adjust framing and sensitivity.
function feedback(s, message) {
  if (!s.status) return
  if (s.status.textContent !== message) s.status.textContent = message
  const c = s.preview
  if (!c) return
  c.fillStyle = '#10151e'
  c.fillRect(0, 0, cols, rows)
  if (!s.packet.length) return
  let present = false
  for (let i = 0; i < count; i++) {
    const bits = s.packet[8 + (i >> 3)] >> ((i % 8) * 2)
    if (!(bits & 1)) continue
    present = true
    c.fillStyle = bits & 2 ? '#65f5ce' : '#a3c9ff'
    c.fillRect(i % cols, Math.floor(i / cols), 1, 1)
  }
  if (present && settings.mode === 'Hand geometry') {
    c.fillStyle = '#ff985b'
    for (const i of [4, 6]) c.fillRect(s.packet[i] - 1, s.packet[i + 1] - 1, 3, 3)
  }
}

function clearMotion(s) {
  if (s.packet.length) {
    s.packet = []
    feedback(s, 'Waiting for camera frames.')
  }
  return s.packet
}

async function start({ say, ui, button }) {
  if (session) return
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    return say('Open the controller over HTTPS or localhost in a browser with camera support.')
  const video = document.createElement('video')
  video.muted = video.playsInline = true
  const canvas = document.createElement('canvas')
  canvas.width = cols
  canvas.height = rows
  const s = {
    video,
    ui,
    say,
    close: () => stop(s),
    last: -Infinity,
    context: canvas.getContext('2d', { willReadFrequently: true }),
  }
  if (!s.context) return say('Camera tracking requires a 2D canvas.')
  session = s
  calibrate(s)
  window.addEventListener('pagehide', s.close)
  ui()
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20 } },
      audio: false,
    })
    if (session !== s) return stream.getTracks().forEach((track) => track.stop())
    s.stream = stream
    const track = stream.getVideoTracks()[0]
    track.onended = s.close
    track.onmute = () => clearMotion(s)
    const foot = document.querySelector('#stage .foot')
    if (foot) s.indicator = button(foot, 'Camera on · Stop', s.close, true)
    video.srcObject = stream
    await video.play()
    if (session === s) ui()
  } catch (err) {
    if (session !== s) return
    stop(s)
    say(
      err.name === 'NotAllowedError'
        ? 'Camera access denied. Check site permissions.'
        : 'Camera unavailable. Check the connection and close other camera apps.',
    )
  }
}

export function readMotion() {
  const s = session,
    now = performance.now()
  if (!s) return now < clearUntil ? [] : null
  const track = s.stream?.getVideoTracks()[0]
  if (!track || track.muted || track.readyState === 'ended' || s.video.readyState < 2)
    return clearMotion(s)
  if (now - s.last < 60) return s.packet
  if (s.frame === s.video.currentTime) return now - s.last > 450 ? clearMotion(s) : s.packet
  s.frame = s.video.currentTime
  s.last = now
  s.readyAt ||= now + 2000
  try {
    s.context.drawImage(s.video, 0, 0, cols, rows)
    const pixels = s.context.getImageData(0, 0, cols, rows).data
    s.packet = s.track(pixels, settings, now < s.readyAt)
    feedback(
      s,
      !s.packet.length
        ? 'Step out of view for two seconds.'
        : s.packet.some((n, i) => i >= 8 && n)
          ? 'Tracking movement.'
          : 'Ready. Step into view.',
    )
    return s.packet
  } catch {
    stop(s)
    s.say('Tracking stopped because the browser could not read a camera frame.')
    return []
  }
}

export function stopPhoneCamera() {
  if (session) stop(session)
}

export function boardControls({ usbCamera, boardCamera, button, row, side, el, p, change }) {
  if (!usbCamera) return
  const active = usbCamera !== 'off'
  const status = {
    off: 'Aim away from the projection. Leave the frame for two seconds when starting.',
    starting: 'Opening the board webcam…',
    waiting: 'Waiting for a USB webcam. Reconnect it to resume.',
    retrying: 'Cannot read the webcam. Retrying automatically.',
    learning: 'Learning the background. Step out of view.',
    tracking: 'Tracking on the board. Reset with an empty frame if the camera moves.',
  }
  el('p', side, status[usbCamera])
  const r = row(side)
  button(r, active ? 'Stop board camera' : 'Start board camera', () => boardCamera(!active), active)
  if (active) button(r, 'Reset view', () => boardCamera(true))
  button(r, 'Low light', () => change(() => {
    p.interaction ??= {}
    p.interaction.lowLight = !p.interaction.lowLight
  }), !!p.interaction?.lowLight)
  if (p.interaction?.lowLight)
    el('small', side, 'Low light picks up fainter silhouettes. Turn it off if shadows move the picture.')
  el('small', side, 'The board keeps tracking after you close this page. Only silhouettes and movement are shared.')
}

export function partyTools(api) {
  const { p, side, el, button, change, say } = api
  boardControls(api)
  el('p', side, 'Try Aqua prism for rippling silhouettes, Acid stencil for a dot grid or Dream relay for pastel trails.')
  const missing = partyModes.filter(mode =>
    !p.scenes.some(scene => Object.values(scene.layers).some(b => b?.source === 'Interactive' && b.cameraMode === mode)))
  if (missing.length) {
    button(side, 'Add party scenes', () => {
      if (p.scenes.length + missing.length > 128) return say('Not enough room for party scenes.')
      change(() => {
        for (const cameraMode of missing) {
          const layers = Object.fromEntries(p.surfaces.map(s => [s.id, {
            source: 'Interactive', color: '#ffffff', cameraMode, react: true, span: false,
          }]))
          p.scenes.push({ name: cameraMode, layers })
        }
      })
    })
  }
  el('small', side, 'Choose a scene in Scene pads. In Cue mode, tap Take to put it on the wall. Adjust tracking in Create → Interactive camera.')
}

export function cameraTools(api) {
  const { p, layer, side, el, row, field, button, toggle, change, invalidate } = api
  const selected = layer().source === 'Interactive'
  settings = p.interaction && typeof p.interaction === 'object' ? p.interaction : {}
  boardControls(api)
  if (!selected) {
    button(side, 'Interactive projection', () =>
      change(() => {
        const b = layer()
        b.source = 'Interactive'
        b.span = false
        b.react = true
        delete b.cast
        delete b.beats
        invalidate()
      }),
    )
    if (!session) return
  }
  el('h3', side, 'Body tracking')
  const board = api.usbCamera && api.usbCamera !== 'off'
  if (!board) el('p', side, 'Only silhouettes and movement are shared with outputs. Camera video stays here.')
  if (session) {
    const controls = row(side)
    button(controls, session.stream ? 'Stop camera' : 'Cancel camera', session.close, true)
    const current = session
    if (current.stream) button(controls, 'Reset view', () => calibrate(current))
    session.status = el(
      'p',
      side,
      session.packet.length ? 'Tracking live.' : 'Step out of view for two seconds.',
    )
    if (current.stream) {
      const mask = el('canvas', side)
      mask.width = cols
      mask.height = rows
      mask.style.width = '100%'
      mask.setAttribute('aria-label', 'Shared silhouette and movement')
      current.preview = mask.getContext('2d')
      feedback(current, current.status.textContent)
    }
  } else if (!board) {
    el('p', side, 'Aim at a still background and leave the frame for two seconds after starting.')
    button(side, 'Start camera', () => start(api))
  }
  p.interaction = settings
  settings.mode ??= modes[0]
  settings.mirror ??= true
  settings.sensitivity ??= 55
  const b = layer()
  if (b.cameraMode) field('Interaction', b, 'cameraMode', 'select', [...modes, ...api.acidModes], false, side)
  else field('Interaction', settings, 'mode', 'select', modes, false, side)
  if ((b.cameraMode || settings.mode) === 'Hand geometry')
    el('p', side, 'Stretch both arms out. Spread, lift or tilt your hands to reshape the rings.')
  field('Sensitivity', settings, 'sensitivity', 'range', [0, 100, 1], false, side)
  toggle(row(side), 'Mirror camera', settings, 'mirror')
}
