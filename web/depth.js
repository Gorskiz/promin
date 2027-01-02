// Complementary Gray codes identify one projector cell per camera pixel.
// Adjacent cells differ by one bit, limiting errors at stripe boundaries.
export const columns = 128, rows = 64, frames = 26

export function stripes(ctx, width, height, frame) {
  const vertical = frame < 14
  const count = vertical ? columns : rows
  const bit = (vertical ? 6 : 5) - Math.floor((vertical ? frame : frame - 14) / 2)
  for (let i = 0; i < count; i++) {
    const white = (((i ^ (i >> 1)) >> bit) & 1) ^ (frame & 1)
    ctx.fillStyle = white ? '#fff' : '#000'
    if (vertical) ctx.fillRect(i * width / count, 0, width / count, height)
    else {
      const y = Math.round(i * height / count)
      ctx.fillRect(0, y, width, Math.round((i + 1) * height / count) - y)
    }
  }
}

export function decoder(width, height) {
  const codes = new Int16Array(width * height)
  function pair(a, b) {
    for (let i = 0; i < codes.length; i++) {
      const delta = a[i] - b[i]
      if (codes[i] < 0 || Math.abs(delta) < 18) codes[i] = -1
      else codes[i] = codes[i] * 2 + Number(delta > 0)
    }
  }
  function binary(g) {
    g ^= g >> 1
    g ^= g >> 2
    return g ^ (g >> 4)
  }
  function result() {
    const sum = new Float64Array(columns * rows), hits = new Uint32Array(sum.length)
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i]
      if (code < 0) continue
      const cell = binary(code >> 6) + columns * binary(code & 63)
      sum[cell] += i % width
      hits[cell]++
    }
    // Remove the camera's horizontal offset, scale and roll by fitting
    // camera X = a + b * projector X + c * projector Y to the lit cells.
    let x = 0, y = 0, u = 0
    const cells = []
    hits.forEach((n, i) => {
      if (n < 3) return
      sum[i] /= n
      cells.push(i)
      x += i % columns
      y += Math.floor(i / columns)
      u += sum[i]
    })
    const n = cells.length
    if (n < 128) throw Error('Too few stripes detected. Check live output, framing and lighting.')
    x /= n
    y /= n
    u /= n
    let xx = 0, xy = 0, yy = 0, xu = 0, yu = 0
    for (const i of cells) {
      const dx = i % columns - x, dy = Math.floor(i / columns) - y
      xx += dx * dx
      xy += dx * dy
      yy += dy * dy
      xu += dx * (sum[i] - u)
      yu += dy * (sum[i] - u)
    }
    const det = xx * yy - xy * xy
    if (det <= 0) throw Error('Scan a wider area.')
    const b = (xu * yy - yu * xy) / det, c = (yu * xx - xu * xy) / det
    for (const i of cells)
      sum[i] -= u + b * (i % columns - x) + c * (Math.floor(i / columns) - y)
    const sorted = cells.map(i => sum[i]).sort((a, b) => a - b)
    const low = sorted[Math.floor(n * .02)], high = sorted[Math.floor(n * .98)]
    if (high - low < 2) throw Error('Little depth detected. Move the camera farther to one side.')
    const pixels = new Uint8ClampedArray(sum.length)
    for (const i of cells) pixels[i] = Math.max(8, 8 + 247 * (sum[i] - low) / (high - low))
    return pixels
  }
  return { pair, result }
}
