// Offsets are fractions of the output frame. Keep the four anchors in points
// so ordinary corner editing, room moves and old layouts use the same model.
export const edges = [
  [0, 1],
  [1, 2],
  [3, 2],
  [0, 3],
]

// Homogeneous weights of the top-right and bottom-left anchors.
function weights([[x, y], [a, b], [c, d], [e, f]]) {
  const det = (a - c) * (f - d) - (e - c) * (b - d)
  return [
    1 + ((x - a + c - e) * (f - d) - (y - b + d - f) * (e - c)) / det,
    1 + ((y - b + d - f) * (a - c) - (x - a + c - e) * (b - d)) / det,
  ]
}

export function mapPoint(s, u, v, xy) {
  let [x, y] = xy
  if (!s.mesh && !s.curves) return [x, y]
  function add(pair, k) {
    if (Number.isFinite(pair?.[0]) && Number.isFinite(pair[1])) {
      x += pair[0] * k
      y += pair[1] * k
    }
  }
  if (s.curves) {
    // A projective edge is straight but its UV parameter isn't linear in
    // screen space. Reparameterize before evaluating the cubic displacement.
    const [a, b] = weights(s.points)
    const c = a + b - 1
    function edge(i, t, strength) {
      add(s.curves[i], 3 * strength * t * (1 - t) ** 2)
      add(s.curves[i + 1], 3 * strength * t * t * (1 - t))
    }
    edge(0, (u * a) / (1 - u + u * a), 1 - v)
    edge(2, (v * c) / ((1 - v) * a + v * c), u)
    edge(4, (u * c) / ((1 - u) * b + u * c), v)
    edge(6, (v * b) / (1 - v + v * b), 1 - u)
  }
  if (s.mesh) {
    const i = Math.max(0, Math.min(3, Math.floor(u * 4)))
    const j = Math.max(0, Math.min(3, Math.floor(v * 4)))
    const du = u * 4 - i,
      dv = v * 4 - j,
      k = j * 5 + i
    add(s.mesh[k], (1 - du) * (1 - dv))
    add(s.mesh[k + 1], du * (1 - dv))
    add(s.mesh[k + 5], (1 - du) * dv)
    add(s.mesh[k + 6], du * dv)
  }
  return [x, y]
}

export function mappedWarp(s, warp) {
  const project = warp(s.points)
  return (u, v) => {
    const f = Math.sin(Math.PI * u) * Math.sin(Math.PI * v)
    return mapPoint(s, u, v, project(u + f * (s.bendX || 0), v + f * (s.bendY || 0)))
  }
}

// Check the same two triangles per cell that the renderer draws.
export function unfolded(project) {
  const clockwise = ([x, y], [a, b], [c, d]) => (a - x) * (d - y) - (b - y) * (c - x) > 1e-10
  let prev
  for (let j = 0; j <= 16; j++) {
    const line = Array.from({ length: 17 }, (_, i) => project(i / 16, j / 16))
    if (j)
      for (let i = 1; i <= 16; i++) {
        if (
          !clockwise(prev[i - 1], prev[i], line[i]) ||
          !clockwise(prev[i - 1], line[i], line[i - 1])
        )
          return false
      }
    prev = line
  }
  return true
}

export const markers = [
  [0.1, 0.15],
  [0.9, 0.15],
  [0.9, 0.85],
  [0.1, 0.85],
]
export const colors = ['#ff3030', '#30ff30', '#ff30ff', '#ffff30']

export function drawMarkers(c) {
  c.save()
  markers.forEach(([x, y], i) => {
    c.beginPath()
    c.arc(x * 1280, y * 720, 30, 0, Math.PI * 2)
    c.strokeStyle = '#080a10'
    c.lineWidth = 14
    c.stroke()
    c.fillStyle = colors[i]
    c.fill()
  })
  c.restore()
}

// Largest compact component in each hue band. A missing marker stays
// editable rather than silently inventing a camera correspondence.
export function detectMarkers({ width: w, height: h, data }) {
  const labels = new Uint8Array(w * h)
  for (let i = 0; i < labels.length; i++) {
    const r = data[4 * i],
      g = data[4 * i + 1],
      b = data[4 * i + 2]
    const threshold = Math.max(40, Math.max(r, g, b) * 0.27)
    if (r - Math.max(g, b) > threshold) labels[i] = 1
    else if (g - Math.max(r, b) > threshold) labels[i] = 2
    else if (Math.min(r, b) - g > threshold) labels[i] = 3
    else if (Math.min(r, g) - b > threshold) labels[i] = 4
  }
  const best = [null, null, null, null],
    sizes = [6, 6, 6, 6],
    queue = new Int32Array(w * h)
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i]
    if (!label) continue
    let length = 1,
      x = 0,
      y = 0,
      left = w,
      right = 0,
      top = h,
      bottom = 0
    queue[0] = i
    labels[i] = 0
    function visit(n) {
      if (labels[n] === label) {
        queue[length++] = n
        labels[n] = 0
      }
    }
    for (let k = 0; k < length; k++) {
      const n = queue[k],
        col = n % w,
        line = Math.floor(n / w)
      x += col
      y += line
      left = Math.min(left, col)
      right = Math.max(right, col)
      top = Math.min(top, line)
      bottom = Math.max(bottom, line)
      if (col) visit(n - 1)
      if (col < w - 1) visit(n + 1)
      visit(n - w)
      visit(n + w)
    }
    const dx = right - left + 1,
      dy = bottom - top + 1
    if (
      length > sizes[label - 1] &&
      length < w * h * 0.025 &&
      length > 0.36 * dx * dy &&
      Math.max(dx, dy) < 3 * Math.min(dx, dy)
    ) {
      best[label - 1] = [(x / length + 0.5) / w, (y / length + 0.5) / h]
      sizes[label - 1] = length
    }
  }
  return best
}

// Invert the homography from the inset marker rectangle to the photograph.
export function calibrate(photo, targets) {
  const [[x, y], [a, b], , [e, f]] = photo
  const [g, h] = weights(photo)
  return targets.map(([px, py]) => {
    const A = (a - px) * g + px - x,
      B = (e - px) * h + px - x
    const C = (b - py) * g + py - y,
      D = (f - py) * h + py - y
    const u = ((px - x) * D - (py - y) * B) / (A * D - B * C)
    const v = ((py - y) * A - (px - x) * C) / (A * D - B * C)
    const snap = (t) => (Math.abs(t) < 1e-9 ? 0 : Math.abs(1 - t) < 1e-9 ? 1 : t)
    return [snap(0.1 + 0.8 * u), snap(0.15 + 0.7 * v)]
  })
}

// Fit a regular figure in projector pixels, then normalize its local mask.
export function shapeSurface(name, width, height, center = [.5, .5]) {
  const count = { Triangle: 3, Pentagon: 5, Hexagon: 6, Octagon: 8 }[name]
  const vertices = Array.from({ length: count || 0 }, (_, i) => {
    const a = (i * 2 * Math.PI) / count
    return [Math.sin(a), -Math.cos(a)]
  })
  const bounds = [0, 1].map(axis => {
    const values = vertices.length ? vertices.map(pt => pt[axis]) : [-1, 1]
    const min = Math.min(...values)
    return [min, Math.max(...values) - min]
  })
  const radius = Math.min(width, height) * .22
  const size = bounds.map(([, span], i) => radius * span / (i ? height : width))
  const origin = size.map((d, i) => Math.max(0, Math.min(1 - d, center[i] - d / 2)))
  const points = [[0,0],[1,0],[1,1],[0,1]].map(pt =>
    pt.map((v, i) => origin[i] + v * size[i]))
  const shape = name === 'Circle' ? 'Ellipse' : name === 'Triangle' ? 'Triangle' : 'Quad'
  const surface = { points, shape, proportional: true }
  if (count > 3) surface.mask = vertices.map(pt =>
    pt.map((v, i) => (v - bounds[i][0]) / bounds[i][1]))
  return surface
}

export function scalePoints(points, factor) {
  const center = [0, 1].map(i => points.reduce((sum, pt) => sum + pt[i], 0) / 4)
  return points.map(pt => pt.map((v, i) => center[i] + (v - center[i]) * factor))
}
