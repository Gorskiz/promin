import { renderer, effects } from './engine.js'
import { nextHalifaxMidnight } from './countdown.js'

const minute = 60000, day = 1440 * minute
const transitions = ['crossfade', 'liquid', 'particle', 'tunnel', 'kaleidoscope', 'zoom', 'cut']
const periods = [[0, 'Once'], [day, 'Every 24 hours'], [7 * day, 'Every 7 days']]
const builtin = source => effects.includes(source) || ['Interactive', 'Studio feed'].includes(source)
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const local = ms => {
  const d = new Date(ms)
  if (!Number.isFinite(d.getTime())) return ''
  return new Date(ms - d.getTimezoneOffset() * minute).toISOString().slice(0, 19)
}
const stamp = ms => local(ms).slice(5).replace('T', ' ')
const duration = c => c.event ? 6 * minute : Math.max(1000, c.transition?.ms || 0)
const sceneCue = (sceneId, at) => ({ sceneId, at, transition: { type: 'crossfade', ms: 1200 } })
const nameOf = (c, scenes) => c.event ? 'New Year' : scenes.find(s => s.timelineId === c.sceneId)?.name || 'Missing scene'

export function validateSchedule(cues, scenes, repeatMs, assets) {
  if (!cues.length) return 'Add a scene or New Year event.'
  if (cues.length > 256) return 'Use up to 256 cues.'
  if (!periods.some(([n]) => n === repeatMs)) return 'Select a repeat interval.'
  const files = new Set(assets.map(a => a.file))
  for (const [i, c] of cues.entries()) {
    const prefix = 'Cue ' + (i + 1) + ' · '
    if (!Number.isSafeInteger(c.at) || c.at < 1 || c.at > 253402300799999)
      return prefix + 'Enter a valid date.'
    if (i && c.at - cues[i - 1].at < duration(cues[i - 1]))
      return prefix + 'Allow the previous transition or event to finish and leave at least one second between cues.'
    if (c.event === 'newYear') continue
    const scene = scenes.find(s => s.timelineId === c.sceneId)
    if (!scene || c.event != null) return prefix + 'Choose an existing scene.'
    for (const layer of Object.values(scene.layers)) {
      if (!builtin(layer.source) && !files.has(layer.source))
        return prefix + 'Missing source in ' + scene.name + ' · ' + layer.source
    }
    const { type, ms } = c.transition || {}
    if (!transitions.includes(type) || !Number.isInteger(ms) || ms < 0 || ms > 30000 ||
        (type === 'cut') !== (ms === 0)) return prefix + 'Check the transition and its duration.'
  }
  if (repeatMs && cues.at(-1).at + duration(cues.at(-1)) > cues[0].at + repeatMs)
    return 'The last cue overlaps the next repeat.'
  return ''
}

export function newYearShow(now, scenes) {
  const target = nextHalifaxMidnight(now)
  return [
    sceneCue(scenes[0].timelineId, target - 15 * minute),
    { event: 'newYear', at: target - 5 * minute },
    sceneCue(scenes.at(-1).timelineId, target + 120 * minute),
  ]
}

function select(el, parent, title, options, value, apply) {
  const s = el('select', el('label', parent, title))
  for (const [key, label] of options) s.add(new Option(label, key))
  s.value = value
  s.onchange = () => apply(s.value)
  return s
}

function dateInput(el, parent, label, at, apply) {
  const input = el('input', el('label', parent, label))
  input.type = 'datetime-local'
  input.step = 1
  input.value = local(at)
  input.onchange = () => {
    const ms = Date.parse(input.value)
    if (ms > 0 && local(ms) === (input.value.length === 16 ? input.value + ':00' : input.value)) apply(ms)
    else input.value = local(at)
  }
  return input
}

export function timelineTools(api) {
  const { p, side, el, button, change } = api
  const show = p.timeline
  if (!side.closest('.toolGroup')) el('h2', side, 'Show timeline')
  const cue = show?.armed && show.cues?.[show.cursor]
  if (cue) el('p', side, 'Next · ' + nameOf(cue, p.scenes) + ' · ' + stamp(cue.at))
  else if (show?.error) el('p', side, show.error)
  else if (show?.cues?.length) el('p', side, show.cues.length + ' cues · Disarmed')
  button(side, 'Open timeline', () => edit(api))
  if (show?.armed || show?.takeover) {
    button(side, show.armed ? 'Disarm timeline' : 'End timeline finale', () => change(() => {
      if (show.takeover && p.newYearAt === show.takeover) delete p.newYearAt
      delete show.takeover
      show.armed = false
      p.nextScene = null
    }), true)
  }
}

function edit(api) {
  const { p, side, dialog, panel, content, el, button, row, now, say, change } = api
  const origin = side.lastElementChild
  dialog('Show timeline')
  const root = el('div', content)
  root.className = 'timeline'
  const scenes = p.scenes.map((s, i) => {
    const id = s.timelineId
    const unique = id && p.scenes.findIndex(other => other.timelineId === id) === i
    return { ...s, timelineId: unique ? id : Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-') }
  })
  const usable = cues => Array.isArray(cues) && cues.length && cues.every(c =>
    Number.isSafeInteger(c?.at) && c.at > 0 && c.at <= 253402300799999)
  const templates = structuredClone(Array.isArray(p.showTemplates)
    ? p.showTemplates.filter(t => usable(t?.cues)) : [])
  let cues = usable(p.timeline?.cues) ? structuredClone(p.timeline.cues) : []
  let repeatMs = p.timeline?.repeatMs || 0
  let selected = cues[p.timeline?.cursor] || cues[0]
  let zoom = 1, templateName = '', base = Math.ceil((now() + 300000) / minute) * minute
  const disabled = p.timeline?.armed || p.timeline?.takeover
  const byId = id => scenes.findIndex(s => s.timelineId === id)
  const options = scenes.map(s => [s.timelineId, s.name])
  const date = () => cues[0]?.at || base
  const validate = () => validateSchedule(cues, scenes, repeatMs, p.assets)
  function armError() {
    if (disabled) return 'Disarm the current timeline or end its finale in Perform before replacing it.'
    if (date() <= now()) return 'Move the start into the future before arming.'
    if (p.scenes.some(s => s.at)) return 'Remove one-time scene schedules before arming.'
    if (p.newYearAt && (cues.some(c => c.event) || repeatMs ||
      cues.at(-1)?.at >= p.newYearAt - 5 * minute))
      return 'This show conflicts with New Year in Halifax. Disarm that event or adjust the cues.'
    return ''
  }
  async function save(armed) {
    if (disabled || validate()) return
    if (armed && armError()) return render()
    if (armed) {
      root.inert = true
      const files = new Set(cues.filter(c => !c.event).flatMap(c =>
        Object.values(scenes[byId(c.sceneId)].layers).map(b => b.source).filter(f => !builtin(f))))
      try {
        for (const file of files) {
          if (!/^\d+\.(mp4|webm|png|jpg|jpeg|webp)$/.test(file) ||
              !(await fetch(api.media + '/' + file, { method: 'HEAD', signal: AbortSignal.timeout(5000) })).ok)
            throw Error('Media unavailable · ' + file)
        }
      } catch (e) {
        say('Cannot arm · ' + e.message)
        return
      } finally { root.inert = false }
    }
    if (!panel.open || !root.isConnected) return
    if (!origin.isConnected) return say('Room changed. Reopen the timeline to use the current scenes.')
    if (armed && armError()) return render()
    panel.close()
    change(() => {
      p.scenes.forEach((s, i) => { s.timelineId = scenes[i].timelineId })
      p.timeline = { cues, repeatMs, armed, cursor: 0 }
      p.showTemplates = templates
      if (armed) {
        api.stopAutoVJ?.()
        p.auto = false
        const preload = cues.find(c => !c.event)
        p.nextScene = preload ? byId(preload.sceneId) : null
      }
    })
  }
  function add(id, at) {
    if (cues.length >= 256) return say('Use up to 256 cues.')
    const last = cues.at(-1)
    selected = sceneCue(id, at ?? (last ? last.at + Math.max(minute, duration(last)) : base))
    cues.push(selected)
    render(true)
  }
  function replace(list, period) {
    cues = structuredClone(list)
    selected = cues[0]
    repeatMs = period
    zoom = 1
    render(true)
  }
  function render(follow = false) {
    cues.sort((a, b) => a.at - b.at)
    const scroll = root.querySelector('.tl-scroll')?.scrollLeft || 0
    root.replaceChildren()
    const toolbar = row(root)
    dateInput(el, toolbar, 'Show start · ' + zone, date(), ms => {
      const delta = ms - date()
      cues.forEach(c => { c.at += delta })
      base = ms
      render()
    })
    select(el, toolbar, 'Repeat', periods, repeatMs, v => { repeatMs = +v; render() })
    select(el, toolbar, 'Load template', [['', 'Choose a show'], ['nye', 'New Year · Halifax'],
      ...templates.map((t, i) => [i, t.name])], '', key => {
      if (key === 'nye') return replace(newYearShow(now(), scenes), 0)
      if (key === '') return
      const t = templates[key], start = date()
      templateName = t.name
      replace(t.cues.map(c => ({ ...c, at: start + c.at - t.cues[0].at })), t.repeatMs)
    })
    el('p', root, 'Drag a scene onto the ruler or tap to append. Drag cues to retime them.')
    const palette = row(root)
    palette.classList.add('tl-palette')
    for (const [id, name] of options) {
      const b = button(palette, name, () => add(id))
      b.draggable = true
      b.ondragstart = e => e.dataTransfer.setData('text/plain', id)
    }
    button(palette, '+ New Year', () => {
      if (cues.length >= 256) return say('Use up to 256 cues.')
      selected = { event: 'newYear', at: nextHalifaxMidnight(now()) - 5 * minute }
      cues.push(selected)
      render(true)
    })
    const viewport = el('div', root)
    viewport.className = 'tl-scroll'
    const track = el('div', viewport)
    track.className = 'tl-track'
    const width = Math.max(610, viewport.clientWidth - 4) * zoom
    track.style.width = width + 'px'
    const span = Math.max(5 * minute, (cues.at(-1)?.at || base) - date())
    const scale = (width - 175) / span
    const start = date()
    const x = at => 12 + (at - start) * scale
    const snap = delta => Math.round(delta / scale / 1000) * 1000
    track.ondragover = e => e.preventDefault()
    track.ondrop = e => {
      e.preventDefault()
      const id = e.dataTransfer.getData('text/plain')
      if (byId(id) >= 0) add(id, start + snap(e.clientX - track.getBoundingClientRect().left - 12))
    }
    const steps = Math.floor((width - 175) / 122)
    for (let i = 0; i <= steps; i++) {
      const at = start + span * i / steps
      const tick = el('time', track, stamp(at))
      tick.style.left = x(at) + 'px'
    }
    const lanes = []
    for (const cue of cues) {
      const pos = x(cue.at)
      let lane = lanes.findIndex(end => end < pos)
      if (lane < 0) lane = lanes.length
      lanes[lane] = pos + 154
      const b = button(track, '', () => {
        if (selected !== cue) { selected = cue; render() }
      }, cue === selected)
      b.classList.add('tl-cue')
      b.classList.toggle('tl-event', !!cue.event)
      b.style.left = pos + 'px'
      b.style.top = 34 + lane * 64 + 'px'
      el('b', b, nameOf(cue, scenes))
      const detail = el('small', b, stamp(cue.at).slice(6) + ' · ' + (cue.event ? '6 min' : cue.transition?.type))
      b.title = stamp(cue.at) + ' · ' + nameOf(cue, scenes)
      b.onpointerdown = e => {
        if (e.button !== 0) return
        b.setPointerCapture(e.pointerId)
        let delta = 0
        b.onpointermove = move => {
          const dx = move.clientX - e.clientX
          delta = Math.abs(dx) < 3 ? 0 : snap(dx)
          b.style.left = x(cue.at + delta) + 'px'
          detail.textContent = stamp(cue.at + delta)
        }
        b.onpointercancel = () => render()
        b.onpointerup = () => {
          b.onpointermove = null
          selected = cue
          cue.at += delta
          render(true)
        }
      }
      b.onkeydown = e => {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
        e.preventDefault()
        selected = cue
        cue.at += (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? minute : 1000)
        render(true)
        root.querySelector('.tl-cue.on').focus()
      }
    }
    track.style.height = 38 + Math.max(1, lanes.length) * 64 + 'px'
    viewport.scrollLeft = follow && selected ? x(selected.at) - viewport.clientWidth / 2 : scroll
    if (follow) viewport.scrollTop = (track.querySelector('.on')?.offsetTop || 0) - 40
    const tools = row(root)
    button(tools, 'Zoom in', () => { zoom *= 2; render(true) }).disabled = zoom >= 8
    button(tools, 'Zoom out', () => { zoom /= 2; render(true) }).disabled = zoom <= 1
    el('small', tools, cues.length + ' cues')
    if (selected) {
      const fields = row(root), c = selected
      dateInput(el, fields, 'Cue time', c.at, ms => { c.at = ms; render(true) })
      select(el, fields, 'Scene or event', [...options, ['newYear', 'New Year']], c.event || c.sceneId, id => {
        const i = cues.indexOf(c)
        selected = cues[i] = id === 'newYear' ? { event: id, at: c.at } : sceneCue(id, c.at)
        render()
      })
      if (!c.event) {
        select(el, fields, 'Transition', transitions.map(t => [t, t]), c.transition?.type, type => {
          c.transition = { type, ms: type === 'cut' ? 0 : c.transition?.ms || 1200 }
          render()
        })
        const ms = el('input', el('label', fields, 'Duration (ms)'))
        Object.assign(ms, { type: 'number', min: 1, max: 30000, value: c.transition?.ms, disabled: c.transition?.type === 'cut' })
        ms.onchange = () => { c.transition = { type: c.transition?.type, ms: +ms.value }; render() }
      }
      button(fields, 'Remove cue', () => {
        const i = cues.indexOf(c)
        cues.splice(i, 1)
        selected = cues[i] || cues[i - 1]
        render(true)
      })
      if (c.event) el('p', root, 'Countdown starts at the cue. Fireworks at ' + stamp(c.at + 5 * minute) +
        '. Midnight Bloom plays from ' + stamp(c.at + 6 * minute) + ' until the next scene.')
    }
    const problem = validate(), warning = problem || armError()
    const status = el('p', root, warning || 'Ready to arm. Arming checks media and stops the playlist and Auto VJ.')
    status.className = warning ? 'tl-warning' : ''
    status.setAttribute('role', 'status')
    const actions = row(root)
    const name = el('input', actions)
    name.placeholder = 'Template name'
    name.setAttribute('aria-label', 'Template name')
    name.maxLength = 60
    name.value = templateName
    name.oninput = () => { templateName = name.value }
    button(actions, 'Save template', () => {
      const title = templateName.trim()
      if (!title) return name.focus()
      if (templates.some(t => t.name === title)) return say('Choose a new template name.')
      templates.push({ name: title, cues: structuredClone(cues), repeatMs })
      save(false)
    }).disabled = !!problem || !!disabled
    button(actions, 'Save draft', () => save(false)).disabled = !!problem || !!disabled
    button(actions, 'Rehearse', () => rehearse(api, root, cues, scenes)).disabled = !!problem
    const arm = button(actions, 'Arm timeline', () => save(true))
    arm.className = 'primary'
    arm.disabled = !!warning
    el('small', root, 'Close discards unsaved edits. Rehearsal runs on this device only.')
  }
  render(true)
}

// An isolated renderer and synthetic absolute clock. Never touch the studio
// preview stream, controller clock, project history or save queue.
function rehearse(api, root, cues, scenes) {
  const { panel, el, button, row } = api
  const box = el('div', root)
  box.className = 'tl-preview'
  const canvas = el('canvas', box)
  const info = el('output', box)
  const slider = el('input', box)
  const first = cues[0].at, last = cues.at(-1)
  const end = last.at + Math.max(10000, duration(last) + 5000)
  Object.assign(slider, { type: 'range', min: first, max: end, step: 100, value: first })
  slider.setAttribute('aria-label', 'Rehearsal position')
  let speed = 10, time = first, previous = performance.now(), paused = false
  const controls = row(box)
  const pause = button(controls, 'Pause', () => {
    if (time >= end) time = first
    paused = !paused
    pause.textContent = paused ? 'Resume' : 'Pause'
  })
  select(el, controls, 'Speed', [1, 5, 10, 30, 60, 300].map(v => [v, v + '×']), speed,
    v => { speed = +v })
  button(controls, 'End rehearsal', () => box.remove())
  slider.oninput = () => { time = +slider.value }
  const project = structuredClone({ ...api.p, scenes, black: false, grid: false,
    solo: null, mix: null, nextScene: null, newYearAt: null, rehearsalAt: null })
  let draw
  try {
    draw = renderer(canvas, file => file === 'studio-feed' ? file : api.media + '/' + file)
  } catch (e) {
    box.remove()
    return api.say('Preview unavailable · ' + e.message)
  }
  function frame(stampMs) {
    if (!panel.open || !box.isConnected) {
      project.black = true
      draw(project, time, api.view)
      canvas.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext()
      return
    }
    if (!paused) time = Math.min(end, time + Math.max(0, stampMs - previous) * speed)
    previous = stampMs
    if (time >= end) {
      paused = true
      pause.textContent = 'Replay'
    }
    slider.value = time
    const c = cues.findLast(c => c.at <= time)
    project.start = c.at
    project.newYearAt = c.event ? c.at + 5 * minute : null
    project.transition = c.transition
    if (!c.event) project.active = scenes.findIndex(s => s.timelineId === c.sceneId)
    info.textContent = 'Local rehearsal · ' + stamp(time) + ' · ' + nameOf(c, scenes)
    draw(project, time, api.view)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  box.scrollIntoView({ block: 'nearest' })
}
