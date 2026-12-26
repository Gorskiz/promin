const colors = ['#ff4056', '#00f0de', '#ffdc40', '#b578ff', '#64ff62', '#ffffff']
const tips = new Map()

// Reuse a feathered aerosol stamp. Seed the flecks so reconnects replay identically.
function tip(color) {
  if (tips.has(color)) return tips.get(color)
  const stamp = document.createElement('canvas')
  stamp.width = stamp.height = 128
  const c = stamp.getContext('2d')
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, color + 'ed')
  g.addColorStop(.48, color + '99')
  g.addColorStop(1, color + '00')
  c.fillStyle = g
  c.fillRect(0, 0, 128, 128)
  c.fillStyle = color
  for (let i = 0; i < 130; i++) {
    const r = 30 + i % 34
    c.fillRect(64 + Math.cos(i * 7) * r, 64 + Math.sin(i * 7) * r, 1.6, 1.6)
  }
  tips.set(color, stamp)
  return stamp
}

function render(canvas, delta) {
  if (!delta) return
  const c = canvas.getContext('2d')
  if (delta.reset) c.clearRect(0, 0, 1280, 720)
  for (const [x, y, u, v, color, r] of delta.segments) {
    const n = Math.max(1, Math.ceil(Math.hypot(u-x, v-y) / (r * .45)))
    const brush = tip(colors[color])
    for (let i = 1; i <= n; i++)
      c.drawImage(brush, x + (u-x)*i/n-r, y + (v-y)*i/n-r, r*2, r*2)
  }
}

export function paintLayer(stage) {
  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 720
  canvas.className = 'paint'
  canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none'
  canvas.style.display = 'none'
  stage.after(canvas)
  const sight = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  sight.setAttribute('viewBox', '0 0 1280 720')
  sight.setAttribute('preserveAspectRatio', stage.id === 'screen' ? 'xMidYMid meet' : 'none')
  sight.setAttribute('class', 'paintSight')
  sight.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;display:none'
  sight.innerHTML = '<g fill="none" stroke="white" stroke-width="2"><circle r="9" stroke="black" stroke-width="5"/><circle r="9"/><circle r="2" fill="white" stroke="black"/></g>'
  canvas.after(sight)
  let painted = false, aiming = false, timeout
  return {
    update(delta, hidden) {
      if (delta) {
        aiming = !!delta.aim
        clearTimeout(timeout)
        if (aiming) {
          const [x,y,target] = delta.aim
          sight.firstChild.setAttribute('transform', 'translate(' + x + ' ' + y + ') scale(' + (target ? 2.6 : 1) + ')')
          timeout = setTimeout(() => {
            aiming = false
            sight.style.display = 'none'
          }, 1500)
        }
        if (delta.reset || delta.segments.length) render(canvas, delta)
        painted = delta.reset ? !!delta.segments.length : painted || !!delta.segments.length
      }
      sight.style.display = hidden || !aiming ? 'none' : 'block'
      canvas.style.display = hidden || !painted ? 'none' : 'block'
    },
  }
}

// Direction of the rear camera in world coordinates, independent of screen roll.
export function direction({alpha, beta, gamma}) {
  if (![alpha, beta, gamma].every(Number.isFinite)) return null
  const d = Math.PI / 180, b = beta*d, g = gamma*d
  return [alpha + Math.atan2(Math.sin(g), Math.sin(b)*Math.cos(g))/d,
    Math.asin(-Math.cos(b)*Math.cos(g))/d]
}

const rad = Math.PI / 180
const wrap = angle => ((angle % 360) + 540) % 360 - 180

// Intersect the phone's pointing ray with a plane perpendicular to the center ray.
// The two measured axes account for viewing distance and a tilted projection.
export function wallRay([yaw, pitch], [centerYaw, centerPitch]) {
  const a = wrap(centerYaw - yaw) * rad, b = pitch * rad, c = centerPitch * rad
  const forward = Math.cos(b) * Math.cos(a)
  const depth = forward * Math.cos(c) + Math.sin(b) * Math.sin(c)
  if (depth < .1) return null
  return [Math.cos(b) * Math.sin(a) / depth,
    (Math.sin(b) * Math.cos(c) - forward * Math.sin(c)) / depth]
}

export function wallPoint(ray, [right, top]) {
  const [x,y] = ray, [a,b] = right, [c,d] = top
  const det = a*d - b*c
  return [640 + 512*(x*d-y*c)/det, 360 - 288*(y*a-x*b)/det]
}

export function steady(samples) {
  if (!samples.length) return null
  const yaw = samples[0][0]
  const center = [yaw + samples.reduce((s,p) => s + wrap(p[0]-yaw),0)/samples.length,
    samples.reduce((s,p) => s+p[1],0)/samples.length]
  return samples.every(p => Math.hypot(wrap(p[0]-center[0]),p[1]-center[1]) < 1.2) ? center : null
}

export function sprayTools({side, el, button, row, dialog, panel, content, request, view}) {
  button(side, 'Open spray can', () => {
    dialog('Spray can / Output ' + view)
    const status = el('p', content, 'Drag on the pad to paint, or point your phone at the center and enable motion.')
    const pad = el('div', content)
    pad.className = 'sprayPad'
    const canvas = el('canvas', pad)
    canvas.width = 1280
    canvas.height = 720
    const sight = el('span', pad)
    const palette = row(content)
    let color = 0, point = [640,360], last, pointer, origin, latest, timer, busy = false
    let pending = [], samples = [], filtered, lastTime = 0, step = -1, reference, right
    let axes = [[.38,0],[0,.214]], sent = '', sentAt = 0, closed = false
    const targets = [[640,360,1],[1152,360,1],[640,72,1]]
    const swatches = colors.map((hex, i) => {
      const b = button(palette, '', () => {
        color = i
        swatches.forEach((s,j) => s.classList.toggle('selected', j === i))
        trigger.style.background = hex
      })
      b.className = 'sprayColor' + (i ? '' : ' selected')
      b.style.background = hex
      b.setAttribute('aria-label', ['Red','Turquoise','Yellow','Purple','Green','White'][i])
      return b
    })
    const size = el('input', el('label', content, 'Brush radius'))
    Object.assign(size, {type:'range', min:3, max:48, value:17})
    const actions = row(content)
    const trigger = button(content, 'Hold to spray', () => {})
    trigger.className = 'sprayTrigger'
    trigger.style.background = colors[0]
    trigger.hidden = true
    const feed = new EventSource('monitor?output=' + view)
    feed.onmessage = e => render(canvas, JSON.parse(e.data).spray)
    feed.onerror = () => status.textContent = 'Reconnecting to the wall...'
    async function flush() {
      if (busy) return
      const time = performance.now()
      const aim = !closed && !document.hidden && origin && (targets[step] || [...point,0])
      const changed = aim && (sent !== aim.join() || time - sentAt > 450)
      if (!pending.length && !changed) return
      busy = true
      const data = {output:view}
      if (pending.length) data.segments = pending.splice(0, 64)
      if (changed) {
        sent = aim.join()
        sentAt = time
        data.aim = aim
      }
      try {
        await request('spray', data)
      } catch (error) {
        pending = []
        sentAt = performance.now()
        stop()
        status.textContent = error.message
      } finally {
        busy = false
        if (pending.length) flush()
      }
    }
    function aim(x,y) {
      point = [Math.round(Math.max(0, Math.min(1280,x))), Math.round(Math.max(0, Math.min(720,y)))]
      sight.style.left = point[0]/12.8 + '%'
      sight.style.top = point[1]/7.2 + '%'
      if (pointer == null || (last && last[0] === point[0] && last[1] === point[1])) return
      if (pending.length >= 128) {
        stop()
        status.textContent = 'Connection slow. Wait for paint to catch up.'
        return
      }
      pending.push([...(last || point), ...point, color, +size.value])
      last = point
    }
    function stop() {
      pointer = last = null
      trigger.classList.remove('pressed')
      flush()
    }
    function touch(e) {
      const rect = pad.getBoundingClientRect()
      aim((e.clientX-rect.left)*1280/rect.width, (e.clientY-rect.top)*720/rect.height)
    }
    for (const target of [pad, trigger]) {
      target.onpointerdown = e => {
        if (pointer != null || e.button !== 0 || step >= 0) return
        target.setPointerCapture(e.pointerId)
        pointer = e.pointerId
        if (target === pad) touch(e)
        else {
          trigger.classList.add('pressed')
          aim(...point)
        }
      }
      target.onpointerup = target.onpointercancel = target.onlostpointercapture = e => {
        if (pointer === e.pointerId) stop()
      }
      target.oncontextmenu = e => e.preventDefault()
    }
    pad.onpointermove = e => { if (pointer === e.pointerId) touch(e) }
    function center(reading) {
      origin = reading
      filtered = [640,360]
      aim(640,360)
      trigger.hidden = calibrate.hidden = false
      status.textContent = 'Check the dot. Tap Fit wall to match your distance.'
      motion.textContent = 'Recenter'
    }
    function orient(e) {
      const reading = direction(e)
      if (!reading) return
      const time = performance.now()
      const elapsed = time - lastTime
      lastTime = time
      latest = reading
      samples = samples.filter(p => time - p[2] < 320)
      samples.push([...reading,time])
      if (!origin) {
        if (time - samples[0][2] < 180) return
        const stable = steady(samples)
        if (stable) center(stable)
        return
      }
      if (step >= 0 || (pointer != null && pad.hasPointerCapture(pointer))) return
      const ray = wallRay(latest, origin)
      if (!ray) {
        last = filtered = null
        return
      }
      const raw = wallPoint(ray, axes)
      if (!filtered || elapsed > 200) filtered = raw
      const distance = Math.hypot(raw[0]-filtered[0],raw[1]-filtered[1])
      if (distance < 1.5) return aim(...filtered)
      // Damp hand tremor at rest while allowing quick strokes to catch up.
      const weight = 1 - Math.exp(-Math.max(8,elapsed) / (distance > 25 ? 9 : 42))
      filtered = raw.map((v,i) => filtered[i] + weight*(v-filtered[i]))
      aim(...filtered)
    }
    function sample() {
      if (pointer != null) return null
      const stable = steady(samples)
      if (!stable || (samples.length > 1 && lastTime - samples[0][2] < 150)) {
        status.textContent = 'Hold steady for a moment and tap again.'
        return null
      }
      return stable
    }
    const motion = button(actions, 'Enable motion', async () => {
      if (pointer != null) return
      if (step >= 0) return finishFit('Fit canceled. Previous settings kept.')
      if (latest) {
        const reading = sample()
        if (reading) center(reading)
        return
      }
      try {
        const sensor = window.DeviceOrientationEvent
        if (!sensor || !isSecureContext) throw Error()
        if (sensor.requestPermission && await sensor.requestPermission() !== 'granted') throw Error()
        if (!panel.open || !pad.isConnected) return
        status.textContent = 'Point at the middle of the wall...'
        window.addEventListener('deviceorientation', orient)
        clearTimeout(timer)
        timer = setTimeout(() => {
          if (!origin && latest && steady(samples)) center(steady(samples))
          else if (!origin) status.textContent = latest ? 'Hold still at the center.' : 'No motion readings. Drag on the pad to paint.'
        }, 2500)
      } catch {
        status.textContent = 'Motion needs HTTPS and sensor permission. Drag on the pad to paint.'
      }
    })
    function finishFit(message) {
      step = -1
      filtered = null
      motion.textContent = 'Recenter'
      calibrate.textContent = 'Fit wall'
      trigger.hidden = false
      status.textContent = message
      if (latest) {
        const ray = wallRay(latest,origin)
        if (ray) aim(...wallPoint(ray,axes))
      }
    }
    const calibrate = button(actions, 'Fit wall', () => {
      if (pointer != null) return
      if (step >= 0) {
        const reading = sample()
        if (!reading) return
        if (step === 0) reference = reading
        else {
          const ray = wallRay(reading,reference)
          if (!ray || (step === 1 ? ray[0] < .045 || Math.abs(ray[1]) > ray[0]*.6 :
              ray[1] < .025 || Math.abs(ray[0]) > ray[1]*.6)) {
            status.textContent = 'Aim at the large ring on the wall and try again.'
            return
          }
          if (step === 1) right = ray
          else {
            origin = reference
            axes = [right,ray]
            return finishFit('Wall fitted. Stay in this spot. Fit again if you move.')
          }
        }
      }
      step++
      trigger.hidden = true
      motion.textContent = 'Cancel'
      calibrate.textContent = ['Set center','Set right','Set top'][step]
      status.textContent = 'Aim at the large ring. Hold steady, then tap ' + calibrate.textContent + '.'
      aim(...targets[step])
      flush()
    })
    calibrate.hidden = true
    button(actions, 'Clear paint', async () => {
      if (busy || pending.length) return void (status.textContent = 'Wait for the stroke to finish, then clear.')
      if (confirm('Clear all paint on output ' + view + '?')) await request('spray', {output:view, clear:true})
    })
    const tick = setInterval(flush, 33)
    window.addEventListener('blur', stop)
    panel.addEventListener('close', () => {
      closed = true
      stop()
      clearInterval(tick)
      clearTimeout(timer)
      feed.close()
      window.removeEventListener('deviceorientation', orient)
      window.removeEventListener('blur', stop)
    }, {once:true})
  })
}
