export const W = 1280,
  H = 720,
  full = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
export const effects = [
  'Aurora',
  'Contour',
  'Orbit',
  'Prism',
  'Pulse',
  'Solid',
  'Grid',
  'Countdown',
]
export function warp(q) {
  const [[x, y], [a, b], [c, d], [e, f]] = q
  const det = (a - c) * (f - d) - (e - c) * (b - d)
  const g = ((x - a + c - e) * (f - d) - (y - b + d - f) * (e - c)) / det
  const h = ((y - b + d - f) * (a - c) - (x - a + c - e) * (b - d)) / det
  return (u, v) => {
    const w = g * u + h * v + 1
    return [
      ((a * (1 + g) - x) * u + (e * (1 + h) - x) * v + x) / w,
      ((b * (1 + g) - y) * u + (f * (1 + h) - y) * v + y) / w,
      w,
    ]
  }
}
export function valid(points) {
  return (
    points.length === 4 &&
    points.every(([x, y], i) => {
      const [a, b] = points[(i + 1) % 4],
        [c, d] = points[(i + 2) % 4]
      return x >= 0 && x <= 1 && y >= 0 && y <= 1 && (a - x) * (d - y) - (b - y) * (c - x) > 0.00001
    })
  )
}
export function defaults() {
  const points = [
    [0.09, 0.14],
    [0.91, 0.14],
    [0.91, 0.86],
    [0.09, 0.86],
  ]
  return {
    version: 1,
    rev: 0,
    name: 'Studio 01',
    active: 0,
    start: Date.now(),
    seconds: 30,
    bpm: 112,
    assets: [],
    surfaces: [{ id: 'first', name: 'Main wall', points }],
    scenes: ['Aurora', 'Contour', 'Orbit'].map((name, i) => ({
      name,
      layers: { first: { source: name, color: ['#709fff', '#ff906f', '#90efcc'][i] } },
    })),
  }
}
function pattern(c, b, t, beat, now, name, receiver) {
  const color = b.color || '#82b0ff'
  c.fillStyle = '#04060c'
  c.fillRect(0, 0, W, H)
  c.strokeStyle = c.fillStyle = color
  if (b.source === 'Grid') {
    c.lineWidth = 2
    for (let i = 0; i <= W; i += 80) c.strokeRect(i, 0, 80, H)
    for (let i = 0; i <= H; i += 80) c.strokeRect(0, i, W, 80)
    c.fillStyle = '#fff'
    c.font = 'bold 40px sans-serif'
    ;['1', '2', '3', '4'].forEach((l, i) =>
      c.fillText(l, [24, W - 56, W - 56, 24][i], [55, 55, H - 24, H - 24][i]),
    )
    c.textAlign = 'center'
    c.fillText(name, W / 2, H / 2)
  } else if (b.source === 'Countdown') {
    c.font = 'bold 156px monospace'
    c.textAlign = 'center'
    const d = Math.max(0, Math.ceil(((b.until || now) - now) / 1000))
    c.fillText(
      d
        ? [Math.floor(d / 3600), Math.floor(d / 60) % 60, d % 60]
            .map((x) => String(x).padStart(2, '0'))
            .join(':')
        : '00:00:00',
      640,
      405,
    )
  } else if (b.source === 'Solid' || b.source === 'Pulse') {
    c.globalAlpha = b.source === 'Solid' ? 1 : 0.18 + 0.82 * Math.exp(-5 * (beat % 1))
    c.fillRect(0, 0, W, H)
  } else if (b.source === 'Contour') {
    c.lineWidth = 5
    for (let i = 0; i < 26; i++) {
      const k = ((i + t * 2) % 26) / 26
      c.globalAlpha = 1 - k
      c.strokeRect((W * k) / 2, (H * k) / 2, W * (1 - k), H * (1 - k))
    }
    c.globalAlpha = 1
    c.lineWidth = 12
    c.setLineDash([360, 1640])
    c.lineDashOffset = -t * 500
    c.strokeStyle = '#fff'
    c.strokeRect(7, 7, W - 14, H - 14)
  } else if (b.source === 'Orbit') {
    c.translate(640, 360)
    c.scale(1.35, 1)
    const step = receiver ? 2 : 1
    c.rotate(0.038)
    for (let i = 0; i < 60; i += step) {
      c.beginPath()
      c.ellipse(
        0,
        0,
        90 + i * 6,
        30 + Math.cos(t + i / 18) * 20 + i * 4,
        Math.sin(t * 0.6) * 0.9,
        0,
        Math.PI * 2,
      )
      c.lineWidth = 2 * step
      c.stroke()
      c.rotate(0.038 * step)
    }
  } else if (b.source === 'Prism') {
    c.translate(640, 360)
    c.rotate(t * 0.18)
    for (let i = 0; i < 42; i++) {
      c.rotate(Math.PI / 21)
      c.globalAlpha = 0.35 + 0.3 * Math.sin(i + t * 2)
      c.beginPath()
      c.moveTo(0, 0)
      c.lineTo(900, 0)
      c.lineTo(900, 100)
      c.fill()
    }
  } else {
    const grad = c.createLinearGradient(0, 0, W, H)
    ;['#ff956a', color, '#e7c3ff', '#4969fe', '#65ffe0'].forEach((s, i) =>
      grad.addColorStop(i / 4, s),
    )
    c.strokeStyle = grad
    c.globalCompositeOperation = 'lighter'
    // Older receivers rasterize these gradient curves in software.
    const count = receiver ? 26 : 130
    for (let i = 0; i < count; i++) {
      const k = i / count,
        phase = t * 0.5 + k * 3
      c.lineWidth = receiver ? 5 : 1.7
      c.globalAlpha = 0.26 + 0.26 * Math.sin(k * 9) ** 2
      c.beginPath()
      c.moveTo(-5, 370 + 240 * Math.sin(phase))
      c.bezierCurveTo(
        420,
        -420 + 1010 * k,
        700,
        1040 - 1340 * k,
        1290,
        310 + 280 * Math.sin(k * 4 - t * 0.45),
      )
      c.stroke()
    }
  }
}
export function program(gl, vertex, fragment, attributes) {
  const pg = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(pg, shader)
    gl.deleteShader(shader)
  }
  attributes.forEach((name, i) => gl.bindAttribLocation(pg, i, name))
  gl.linkProgram(pg)
  if (!gl.getProgramParameter(pg, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(pg))
  return pg
}
export function clipAreas(p, output) {
  const scene = p.scenes[p.active]
  const areas = new Map()
  for (const s of p.surfaces) {
    if (s.hidden || (s.output && s.output !== output) || (p.solo && p.solo !== s.id)) continue
    const b = scene.layers[s.id],
      file = b?.cast || b?.source
    if (!/^\d+\.(mp4|webm)$/.test(file)) continue
    let twiceArea = 0
    for (let i = 0; i < 4; i++) {
      const [x, y] = s.points[i],
        [a, b] = s.points[(i + 1) % 4]
      twiceArea += x * b - y * a
    }
    areas.set(file, Math.max(areas.get(file) || 0, Math.abs(twiceArea)))
  }
  return areas
}

export function renderer(canvas, getURL, makePatterns) {
  const receiver = !!makePatterns
  canvas.width = W
  canvas.height = H
  const gl = canvas.getContext('webgl', {
    alpha: false,
    depth: false,
    desynchronized: receiver,
    preserveDrawingBuffer: !receiver,
    antialias: !receiver,
  })
  if (!gl) throw Error('WebGL unavailable. Enable hardware acceleration.')
  const pg = program(
    gl,
    `attribute vec3 p;attribute vec2 uv; varying vec2 v;
 void main(){gl_Position=vec4((2.*p.x-1.)*p.z,(1.-2.*p.y)*p.z,0.,p.z); v=uv;}`,
    `precision mediump float; varying vec2 v;uniform sampler2D img;uniform float opacity;uniform vec4 edges;
 uniform bool multiply;
 uniform vec2 picture;
 uniform vec4 crop;
 uniform vec4 tile;
 void main(){
   vec2 uv=v*crop.xy+crop.zw;
   if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))) discard;
   vec4 c=texture2D(img,uv*tile.xy+tile.zw);
   // Lift midtones without brightening the near-black pattern background.
   // Scale all channels together so highlights retain their hue.
   float peak=max(c.r,max(c.g,c.b));
   float gain=mix(1.,picture.x,smoothstep(.05,.12,peak));
   c.rgb*=gain/(1.+(gain-1.)*peak);
   float gray=dot(c.rgb,vec3(.2126,.7152,.0722));
   c.rgb=clamp(mix(vec3(gray),c.rgb,picture.y),0.,1.);
   float a=c.a*opacity;
   if(any(greaterThan(edges,vec4(0.)))) {
     vec4 f=smoothstep(vec4(0.),max(edges,vec4(.0001)),vec4(v,1.-v));
     a*=f.x*f.y*f.z*f.w;
   }
   gl_FragColor=vec4(multiply?c.rgb*a:c.rgb,a);
 }`,
    ['p', 'uv'],
  )
  gl.useProgram(pg)
  const picture = gl.getUniformLocation(pg, 'picture')
  const crop = gl.getUniformLocation(pg, 'crop')
  const tile = gl.getUniformLocation(pg, 'tile')
  gl.enable(gl.BLEND)
  const mesh = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh)
  const opacity = gl.getUniformLocation(pg, 'opacity')
  const edges = gl.getUniformLocation(pg, 'edges')
  const multiply = gl.getUniformLocation(pg, 'multiply')
  for (const [name, size, offset] of [
    ['p', 3, 0],
    ['uv', 2, 12],
  ]) {
    const loc = gl.getAttribLocation(pg, name)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 20, offset)
  }
  function texture() {
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    for (const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, param, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    return tex
  }
  const generate = makePatterns?.(gl, texture)
  const scratch = texture(),
    layers = []
  const buffer = document.createElement('canvas')
  // Keep the output geometry at 720p but reduce texture upload bandwidth
  // on older Cast hardware.
  const scale = receiver ? 0.5 : 1
  buffer.width = W * scale
  buffer.height = H * scale
  const ctx = buffer.getContext('2d'),
    clips = new Map(),
    assets = new Map()
  ctx.scale(scale, scale)
  function get(file) {
    if (!assets.has(file)) {
      const el = /\.(webm|mp4)$/.test(file) ? document.createElement('video') : new Image()
      el.muted = true
      el.loop = true
      el.playsInline = true
      el.src = getURL(file)
      assets.set(file, el)
    }
    return assets.get(file)
  }
  // Budget texture pixels across distinct clips. One clip on several
  // surfaces shares the resolution of its largest visible projection.
  let planned, plannedOutput
  const sizes = new Map()
  function planClips(p, output, editing) {
    if (planned === p && plannedOutput === output) return
    planned = p
    plannedOutput = output
    const areas = clipAreas(p, output)
    const total = [...areas.values()].reduce((a, b) => a + b, 0)
    sizes.clear()
    for (const [file, area] of areas) {
      // Keep resolution stable while a corner moves, then replan on save.
      const held = editing && clips.get(file)?.edge
      // RGB565 keeps 200k pixels per frame within ~115 MiB for ten seconds
      // of video, before rounding down to the available sheet sizes.
      const pixels = (200_000 * area) / total
      const edge =
        areas.size === 1 ? 320 : [320, 192, 128, 96, 64, 48].find((n) => n * n <= pixels) || 32
      sizes.set(file, held || edge)
    }
  }
  function release(clip) {
    for (const image of clip.pages.values()) if (image.texture) gl.deleteTexture(image.texture)
    clip.pages.clear()
    clip.last = null
  }
  function framePage(file, b, t, time, clock) {
    let clip = clips.get(file)
    const edge = sizes.get(file) || 320
    if (clip?.edge !== edge) {
      if (clip) release(clip)
      clip = { edge, pages: new Map(), position: t, stamp: time }
      clips.set(file, clip)
      fetch('frames/' + encodeURIComponent(file) + '?edge=' + edge)
        .then((response) => {
          if (response.status === 400) {
            // FFmpeg unavailable, unsupported input or over the cache limit.
            clip.native = true
            return
          }
          if (!response.ok) throw Error()
          return response.json()
        })
        .then((count) => {
          clip.count = count
        })
        .catch(() => {
          // Reconnect after a network or server interruption.
          setTimeout(() => {
            if (clips.get(file) === clip) clips.delete(file)
          }, 1500)
        })
    }
    if (clip.used) return clip.native ? null : clip.last || {}
    clip.used = true
    if (clip.native) return null
    if (!clip.count) return {}
    const duration = clip.count / 30
    if (b.beats && b.react && clock.tempo) {
      const phase = ((time - clock.beatAt) * clock.tempo) / 60000
      const error = phase - (clip.position * b.beats) / duration
      clip.position +=
        ((Math.max(0, Math.min(100, time - clip.stamp)) * clock.tempo * duration) /
          (60000 * b.beats)) *
        (1 + (error - Math.round(error)) * 0.42)
    } else clip.position = t
    clip.stamp = time
    clip.position %= duration
    const index = Math.min(clip.count - 1, Math.floor(clip.position * 30))
    const columns = edge <= 128 ? 12 : 6,
      rows = edge <= 128 ? 10 : 5
    const capacity = columns * rows
    const pageCount = Math.ceil(clip.count / capacity)
    const current = Math.floor(index / capacity)
    const next = (current + 1) % pageCount
    for (const n of [current, next]) {
      if (clip.pages.has(n)) continue
      const page = new Image()
      page.decoding = 'async'
      page.onerror = () => {
        // A dropped fetch must not send an otherwise working loop back to
        // the hardware video overlay. Hold the last good frame and retry.
        setTimeout(() => {
          if (clip.pages.get(n) === page) clip.pages.delete(n)
        }, 500)
      }
      page.src = getURL(file) + '.frames' + (edge === 320 ? '' : '-' + edge) + '/' + n + '.jpg'
      clip.pages.set(n, page)
    }
    const image = clip.pages.get(current)
    if (!image.tile && image.complete && image.naturalWidth) {
      image.sheetWidth = image.naturalWidth
      image.sheetHeight = image.naturalHeight
      image.tile = [0, 0, image.sheetWidth / columns, image.sheetHeight / rows]
    }
    if (image.tile) {
      image.tile[0] = (index % columns) * image.tile[2]
      image.tile[1] = Math.floor((index % capacity) / columns) * image.tile[3]
      clip.last = image
    }
    // Retain every page for short loops within the shared budget.
    // Long clips stream two sheets at a time.
    const resident =
      clip.count <= 300 &&
      sizes.size <= 16 &&
      (edge !== 320 ||
        !clip.last ||
        clip.last.sheetWidth * clip.last.sheetHeight * pageCount <= 18_000_000)
    if (!resident)
      for (const [n, page] of clip.pages) {
        if (n !== current && n !== next && page !== clip.last) {
          if (page.texture) gl.deleteTexture(page.texture)
          clip.pages.delete(n)
        }
      }
    return clip.last || {}
  }

  function playback(b, t, time, used, clock) {
    const file = receiver && b.cast ? b.cast : b.source
    if (receiver && /^\d+\.(mp4|webm)$/.test(file)) {
      const page = framePage(file, b, t, time, clock)
      if (page) return page
    }
    const el = get(file)
    if (used.has(el)) return el
    used.add(el)
    if (!el.play) return el
    let rate = b.speed ?? 1
    if (Number.isFinite(el.duration) && el.duration > 0) {
      if (b.react && b.beats && clock.tempo) {
        // Correct phase by varying playback speed, never seek on each hit.
        const phase = ((time - clock.beatAt) * clock.tempo) / 60000
        const actual = (el.currentTime * b.beats) / el.duration
        const error = phase - actual - Math.round(phase - actual)
        rate = ((clock.tempo * el.duration) / (60 * b.beats)) * (1 + error * 0.42)
      } else if (!receiver && !el.aligned) {
        // Align desktop outputs once. Repeated seeks can starve a slow decoder.
        el.aligned = true
        if (Math.abs(el.currentTime - (t % el.duration)) > 0.45) el.currentTime = t % el.duration
      }
    }
    rate = Math.max(0.25, Math.min(4, rate))
    if (Math.abs(el.playbackRate - rate) > 0.005) el.playbackRate = rate
    if (el.paused && !el.starting && !el.error) {
      el.starting = true
      el.play()
        .catch(() => {})
        .finally(() => {
          el.starting = false
        })
    }
    return el
  }
  function fit(el, b) {
    const w = el.tile?.[2] || el.videoWidth || el.naturalWidth,
      h = el.tile?.[3] || el.videoHeight || el.naturalHeight
    const scale = (b.fit === 'Cover' ? Math.max : Math.min)(W / w, H / h) * (b.zoom || 1)
    const dw = b.fit === 'Stretch' ? W : w * scale,
      dh = b.fit === 'Stretch' ? H : h * scale
    return [(W - dw) * (0.5 + (b.panX || 0)), (H - dh) * (0.5 + (b.panY || 0)), dw, dh]
  }
  function paint(p, s, b, t, time, used, clock) {
    ctx.clearRect(0, 0, W, H)
    ctx.save()
    if (s.shape === 'Ellipse') {
      ctx.beginPath()
      ctx.ellipse(640, 360, 640, 360, 0, 0, 7)
      ctx.clip()
    }
    if (s.shape === 'Triangle') {
      ctx.beginPath()
      ctx.moveTo(640, 0)
      ctx.lineTo(W, H)
      ctx.lineTo(0, H)
      ctx.clip()
    }
    if (b.span) {
      const xs = s.points.map((a) => a[0]),
        ys = s.points.map((a) => a[1])
      ctx.scale(1 / (Math.max(...xs) - Math.min(...xs)), 1 / (Math.max(...ys) - Math.min(...ys)))
      ctx.translate(-Math.min(...xs) * W, -Math.min(...ys) * H)
    }
    if (effects.includes(b.source)) {
      const beats =
        b.react && clock.tempo ? ((time - clock.beatAt) * clock.tempo) / 60000 : (t * p.bpm) / 60
      pattern(ctx, b, t, ((beats % 1) + 1) % 1, time, s.name, receiver)
    } else {
      const el = playback(b, t, time, used, clock)
      if (el.videoWidth || el.naturalWidth) ctx.drawImage(el, ...(el.tile || []), ...fit(el, b))
    }
    ctx.restore()
    if (s.mask?.length >= 3) {
      ctx.save()
      ctx.beginPath()
      s.mask.forEach(([x, y], i) => {
        const prev = s.mask[(i + s.mask.length - 1) % s.mask.length],
          next = s.mask[(i + 1) % s.mask.length]
        if (s.round) {
          if (!i) ctx.moveTo((prev[0] + x) * 640, (prev[1] + y) * 360)
          ctx.quadraticCurveTo(x * W, y * H, (x + next[0]) * 640, (y + next[1]) * 360)
        } else ctx.lineTo(x * W, y * H)
      })
      ctx.closePath()
      ctx.globalCompositeOperation = s.cut ? 'destination-out' : 'destination-in'
      ctx.fill()
      ctx.restore()
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buffer)
  }
  // A receiver gets a new immutable set of surfaces on each edit. Upload
  // all of its vertices together, then reuse the buffer until the next edit.
  // Studio editing mutates coordinates in place, so rebuild there each frame.
  let previous
  const ranges = new Map()
  function prepare(surfaces) {
    if (receiver && surfaces === previous) return
    previous = surfaces
    ranges.clear()
    const data = []
    for (const s of surfaces) {
      const start = data.length / 5
      const map = warp(s.points),
        n = s.bendX || s.bendY ? 14 : 1
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          for (const [x, y] of [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
            [1, 1],
            [0, 1],
          ]) {
            const u = (i + x) / n,
              v = (j + y) / n,
              f = Math.sin(Math.PI * u) * Math.sin(Math.PI * v)
            data.push(...map(u + f * (s.bendX || 0), v + f * (s.bendY || 0)), u, v)
          }

      ranges.set(s, { start, count: data.length / 5 - start })
    }
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array(data),
      receiver ? gl.STATIC_DRAW : gl.STREAM_DRAW,
    )
  }
  return function draw(p, time, output = 0, level = 0, editing = false, clock = {}) {
    const scene = p.scenes[p.active],
      used = new Set(),
      elapsed = Math.max(0, (time - p.start) / 1000)
    const generated = !p.black && !p.grid && generate?.(p, scene, output, elapsed)
    if (generated?.size) {
      gl.useProgram(pg)
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh)
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0)
    }
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    // Keep the original 0–100% fade separate from the RGB boost above 100%.
    const brightness = Math.max(0, Math.min(3, p.intensity ?? 1))
    gl.uniform2f(picture, Math.max(1, brightness), Math.max(0, Math.min(2, p.saturation ?? 1)))
    if (!p.black) prepare(p.surfaces)
    if (receiver && !p.black && !p.grid) planClips(p, output, editing)
    let slot = 0
    let blending = true
    if (!p.black)
      for (let i = 0; i < p.surfaces.length; i++) {
        const s = p.surfaces[i]
        if (s.hidden || (s.output && s.output !== output) || (p.solo && p.solo !== s.id)) continue
        const b = p.grid ? { source: 'Grid' } : scene.layers[s.id]
        if (!b) continue
        const t = elapsed * (b.speed ?? 1)
        // Re-warp cached pixels every frame. During a drag spend less time
        // rasterizing animated patterns. Limit the cache to ~11 MiB per TV.
        const range = ranges.get(s)
        let count = range.count
        const tex = generated && generated.get(s)
        let needsBlend = true
        gl.uniform4f(crop, 1, 1, 0, 0)
        gl.uniform4f(tile, 1, 1, 0, 0)
        if (
          !effects.includes(b.source) &&
          !b.span &&
          !s.mask?.length &&
          (!s.shape || s.shape === 'Quad')
        ) {
          // One hardware video upload for every surface sharing this clip.
          const el = playback(b, t, time, used, clock)
          if (!el.tile && (!(el.videoWidth || el.naturalWidth) || el.readyState < 2)) continue
          const [x, y, w, h] = fit(el, b)
          gl.uniform4f(crop, W / w, H / h, -x / w, -y / h)
          if (el.tile) {
            needsBlend = !(
              !b.react &&
              (b.opacity ?? 1) === 1 &&
              brightness >= 1 &&
              (!b.blend || b.blend === 'Normal') &&
              !s.left &&
              !s.right &&
              !s.top &&
              !s.bottom
            )
            const [u, v, tw, th] = el.tile
            // Half-texel inset prevents neighboring frames bleeding into edges.
            gl.uniform4f(
              tile,
              (tw - 1) / el.sheetWidth,
              (th - 1) / el.sheetHeight,
              (u + 0.5) / el.sheetWidth,
              (v + 0.5) / el.sheetHeight,
            )
          }
          el.texture ??= texture()
          gl.bindTexture(gl.TEXTURE_2D, el.texture)
          if (el.uploaded !== (el.currentTime ?? 0)) {
            // JPEG sheets have no alpha. Pack two bytes per pixel on Cast.
            if (el.tile)
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, el)
            else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el)
            el.uploaded = el.currentTime ?? 0
          }
        } else if (tex) {
          gl.bindTexture(gl.TEXTURE_2D, tex)
          // Keep painter order. Adjacent quads with identical uniforms can
          // share one draw because their vertices are already contiguous.
          while (i + 1 < p.surfaces.length) {
            const next = p.surfaces[i + 1],
              layer = scene.layers[next.id]
            if (
              generated.get(next) !== tex ||
              (b.opacity ?? 1) !== (layer.opacity ?? 1) ||
              !!b.react !== !!layer.react ||
              (b.blend ?? 'Normal') !== (layer.blend ?? 'Normal') ||
              (s.left || 0) !== (next.left || 0) ||
              (s.top || 0) !== (next.top || 0) ||
              (s.right || 0) !== (next.right || 0) ||
              (s.bottom || 0) !== (next.bottom || 0)
            )
              break
            count += ranges.get(next).count
            i++
          }
        } else if (receiver && slot < 12 && effects.includes(b.source)) {
          const layer = layers[slot] ?? (layers[slot] = { texture: texture() })
          slot++
          gl.bindTexture(gl.TEXTURE_2D, layer.texture)
          const key = JSON.stringify([
            s.id,
            s.name,
            s.shape,
            s.mask,
            s.cut,
            s.round,
            b.source,
            b.color,
            b.speed,
            b.until,
            b.span && s.points,
            p.start,
            p.bpm,
          ])
          const animated = b.source !== 'Grid' && b.source !== 'Solid'
          if (key !== layer.key || (animated && (!editing || Math.abs(time - layer.time) >= 125))) {
            paint(p, s, b, t, time, used, clock)
            layer.key = key
            layer.time = time
          }
        } else {
          gl.bindTexture(gl.TEXTURE_2D, scratch)
          paint(p, s, b, t, time, used, clock)
        }
        gl.uniform1f(
          opacity,
          (b.opacity ?? 1) *
            (b.react ? (b.beats ? 0.72 + 0.28 * level : 0.25 + 0.75 * level) : 1) *
            Math.min(1, brightness),
        )
        gl.uniform4f(edges, s.left || 0, s.top || 0, s.right || 0, s.bottom || 0)
        gl.uniform1i(multiply, b.blend === 'Multiply' ? 1 : 0)
        if (blending !== needsBlend) {
          if (needsBlend) gl.enable(gl.BLEND)
          else gl.disable(gl.BLEND)
          blending = needsBlend
        }
        if (b.blend === 'Multiply') gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA)
        else gl.blendFunc(gl.SRC_ALPHA, b.blend === 'Add' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA)
        gl.drawArrays(gl.TRIANGLES, range.start, count)
      }
    if (!blending) gl.enable(gl.BLEND)
    let playing = 0
    for (const [file, clip] of clips) {
      if (!clip.used || clip.native) {
        release(clip)
        if (!clip.used) clips.delete(file)
      } else if (clip.last) playing++
      clip.used = false
    }
    for (const [key, el] of assets)
      if (!used.has(el)) {
        if (el.texture) gl.deleteTexture(el.texture)
        el.pause?.()
        el.removeAttribute('src')
        el.load?.()
        assets.delete(key)
      } else if (el.play && !el.paused && el.readyState >= 2 && el.currentTime > 0) {
        playing++
      }
    return playing
  }
}
