// Exercise the real WebGL programs with synthetic bands and a moving mask.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('http://promin.test/**', route => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (!file) return route.fulfill({ contentType:'text/html', body:'<main></main>' })
      if (!/^[a-z-]+\.js$/.test(file)) return route.abort()
      return route.fulfill({ path:path.join(__dirname, '..', 'web', file), contentType:'text/javascript' })
    })
    await page.goto('http://promin.test/')
    const sheet = await page.evaluate(async capture => {
      const { renderer, defaults, full } = await import('./engine.js')
      const { flowNames, flowAudio } = await import('./flow.js')
      const listen = flowAudio()
      for (let time=1000; time<4000; time+=300) {
        const clock = {beatAt:time, bands:{sub:.95, kick:.8}}
        const peak = listen(time, clock, .95)[1]
        const tail = listen(time+260, clock, .95)[1]
        if (peak-tail < .45) throw Error('Sustained bass buried the 200 BPM kick')
      }
      const { partyModes } = await import('./interaction.js')
      const canvas = document.createElement('canvas')
      const draw = renderer(canvas, x => x, null, null, true)
      const gl = canvas.getContext('webgl')
      const proof = document.createElement('canvas')
      proof.width = 960
      proof.height = 270*Math.ceil((flowNames.length+partyModes.length)/2)
      const c = proof.getContext('2d')
      const p = defaults()
      p.start = 0
      p.transition.type = 'cut'
      p.surfaces[0].points = full
      const b = p.scenes[0].layers.first
      Object.assign(b, {span:true,react:true})
      const motion = [1,1,40,20,30,20,50,20,...Array(450).fill(0)]
      for (let i = 0; i < 3600; i++) {
        const x = i%80-40, y = Math.floor(i/80)
        if (x*x+(y-10)**2 < 25 || (y>15 && Math.abs(x)<9)) motion[8+(i>>3)] |= 1<<(2*(i%8))
      }
      let n = 0
      for (const name of [...flowNames, ...partyModes]) {
        b.source = flowNames.includes(name) ? name : 'Interactive'
        b.cameraMode = name
        const time = 4000 + n*2000
        p.start = time - 3200
        function frame(beat, mask=motion) {
          draw(p,time,0,beat,false,{ motion:mask, bands:{bass:beat,kick:.38*beat,high:.45*beat} })
          const bytes = new Uint8Array(canvas.width*canvas.height*4)
          gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
          if (gl.getError() !== gl.NO_ERROR) throw Error(name+' GL error')
          return bytes
        }
        const quiet = frame(0), loud = frame(.92)
        let delta = 0
        for (let i = 0; i < loud.length; i++) delta += Math.abs(loud[i]-quiet[i])
        if (delta < loud.length) throw Error(name+' did not respond to kick')
        if (partyModes.includes(name)) {
          // Reset the temporal mask while holding the animation phase fixed.
          draw(p,time-1000,0,0,false,{ motion:[] })
          frame(0, [])
          const empty = frame(.92, [])
          if (!loud.some((v,i) => Math.abs(v-empty[i])>16)) throw Error(name+' ignored the silhouette')
        }
        if (capture) {
          const copy = document.createElement('canvas')
          copy.width = canvas.width
          copy.height = canvas.height
          copy.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(loud),copy.width),0,0)
          c.save()
          c.translate((n%2)*480,(Math.floor(n/2)+1)*270)
          c.scale(1,-1)
          c.drawImage(copy,0,0,480,270)
          c.restore()
          c.fillStyle = '#000c'
          c.fillRect((n%2)*480,Math.floor(n/2)*270,172,28)
          c.font = '16px sans-serif'
          c.fillStyle = 'white'
          c.fillText(name,(n%2)*480+10,Math.floor(n/2)*270+20)
        }
        n++
      }
      // Freeze time and compare the fast HDMI fade with its two endpoints.
      Object.assign(b, {source:flowNames[0], react:false})
      p.scenes[1].layers.first = {...b, source:flowNames[1]}
      function sample(index, amount) {
        p.active = index
        p.mix = amount && { index:1, amount }
        draw(p,21000)
        const bytes = new Uint8Array(canvas.width*canvas.height*4)
        gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
        return bytes
      }
      const left = sample(0), mid = sample(0,.5), right = sample(1)
      if (mid.length !== left.length) throw Error('Crossfade resized the projection')
      for (let i=0; i<mid.length; i+=17) {
        if (Math.abs(mid[i]-(left[i]+right[i])/2) > 2) throw Error('Crossfade pixel mismatch')
      }
      p.active = 0
      b.source = 'Solid'
      draw(p,22000)
      if (canvas.width !== 1280 || gl.getError()) throw Error('Failed to restore ordinary scene')
      return capture && proof.toDataURL()
    }, Boolean(process.env.FLOW_PROOF))
    assert.deepEqual(errors, [])
    if (process.env.FLOW_PROOF)
      require('node:fs').writeFileSync(process.env.FLOW_PROOF, Buffer.from(sheet.split(',')[1],'base64'))
    console.log('All flow and camera shaders respond to kick and restore the normal mesh')
  } finally {
    await browser.close()
  }
}
main().catch(e => { console.error(e); process.exitCode = 1 })
