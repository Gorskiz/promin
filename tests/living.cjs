// node tests/living.cjs
const assert = require('node:assert/strict')

async function living() {
  const { sampleMotion, detailFrame } = await import('../web/engine.js')
  const part = {tw:95, n:5, runs:[[1800,0,2],[0,114,3]]}
  assert.deepEqual(detailFrame(part,1.95),[1895,0])
  assert.deepEqual(detailFrame(part,2),[0,114])
  assert.deepEqual(detailFrame(part,4),[190,114])
  assert.deepEqual(detailFrame(part,5),[1800,0])
  const side = 41, width = 492
  const data = new Uint8ClampedArray(width * width * 4).fill(128)
  const grid = new Float32Array(side * side * 5).fill(-1)
  const write = (tile, dx, dy) => {
    const x = (tile % 12) * side + 10, y = Math.floor(tile / 12) * side + 20
    data.set([128 + dx, 128 + dy], (y * width + x) * 4)
  }
  write(0, 16, -16)
  write(11, -16, 0)
  write(12, 0, 8)
  write(143, 0, 16)
  const center = (20 * side + 10) * 5
  function pose(time, dx, dy) {
    sampleMotion(data, time, grid)
    assert.deepEqual([...grid.slice(center, center + 5)], [
      -1, -1, -1, 0.25 + dx / 2048, 0.5 + dy / 2048,
    ])
    assert.deepEqual([...grid.slice(0, 5)], [-1, -1, -1, 0, 0])
    assert.deepEqual([...grid.slice(-5)], [-1, -1, -1, 1, 1])
  }
  pose(0, 16, -16)
  pose(11.5 / 12, -8, 4) // interpolate across a tile row
  pose(1, 0, 8)
  pose(143.5 / 12, 8, 0) // interpolate across the loop seam
  pose(12, 16, -16)
  pose(12 * 197, 16, -16)
  console.log('Living contour registration, interpolation and wrap passed')
}

living().catch(error => {
  console.error(error)
  process.exitCode = 1
})
