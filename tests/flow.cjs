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
      const { renderer, defaults, full, cameraAspect } = await import('./engine.js')
      const square = {points:[[.4,.1],[.4,.3],[.25,.3],[.25,.1]]}
      if (Math.abs(cameraAspect(square,4/3,false)-1) > .0001 || cameraAspect(square,4/3,true) !== 4/3)
        throw Error('Rotated square or wall aspect incorrect')
      const { flowNames, flowAudio, crystalFrame } = await import('./flow.js')
      const { chromaClock } = await import('./chroma.js')
      const tick = chromaClock(), cue = {duration:27,wipe:2}
      tick(0,0,null)
      const slow = tick(.04,0,cue).motion
      const peak = tick(.08,1,cue).motion
      const tail = tick(.12,0,cue).motion
      if (peak-slow < 4*slow || tail-peak >= peak-slow || tail-peak <= slow)
        throw Error('Chroma did not accelerate and coast on kick')
      if (tick(23,1,cue).fade !== 1 || tick(24,0,cue).fade !== 1)
        throw Error('Early Chroma change')
      tick(24.5,1,cue)
      if (tick(25.5,0,cue).fade !== .5 || !tick(26.5,0,cue).change)
        throw Error('Chroma handoff missed the kick')
      const stars = new Set()
      for (let i=0; i<1200; i++) {
        const orbit = crystalFrame({uniform4fv(){}}, null, i/20)
        if (!orbit.every(Number.isFinite)) throw Error('Invalid crystal planes')
        const visible = [orbit[40],orbit[41],orbit[47]].filter(size => size > .8)
        if (visible.length < 2) throw Error('Crystal rings dissolved together')
        if (orbit[47] === 1) stars.add(orbit[51])
      }
      if (stars.size < 5) throw Error('Missing star variations')
      const venue = flowAudio()
      const venueHit = (time,kick) => venue(time,{bands:{bass:.84,kick}},.84)[1]
      for (let t=0; t<3000; t+=33) venueHit(t,.18)
      if (venueHit(3030,.18) > .1 || venueHit(3063,.4) < .9)
        throw Error('Kick masked by sustained room volume')
      // Eight kicks at 160 BPM over a sustained bass line.
      const listen = flowAudio()
      for (let beat = 0; beat < 8; beat++) {
        const [, attack] = listen(beat * 375, {bands:{sub:.84,kick:.46}}, 0)
        const [low, release] = listen(beat * 375 + 335, {bands:{sub:.84}}, 0)
        if (low < .8 || attack < .9 || release > .15) throw Error('Fast kicks merged into bass')
      }
      const fast = flowAudio()
      const onsets = flowAudio()
      const beat = {beatAt:1000,bands:{bass:.9}}
      if (onsets(1048,beat,.9)[1] !== 1 || onsets(1100,beat,.9)[1] > .3 ||
          onsets(1200,beat,.9)[1] > .1) throw Error('Delayed or repeated first-frame accent')
      for (let time=1000; time<4000; time+=300) {
        const clock = {beatAt:time, bands:{sub:.95, kick:.8}}
        const peak = fast(time, clock, .95)[1]
        const tail = fast(time+260, clock, .95)[1]
        if (peak-tail < .45) throw Error('Sustained bass buried the 200 BPM kick')
      }
      const { acidNames, acidModes } = await import('./acid.js')
      const { partyModes } = await import('./interaction.js')
      const canvas = document.createElement('canvas')
      const draw = renderer(canvas, x => x, null, null, true)
      const gl = canvas.getContext('webgl')
      const proof = document.createElement('canvas')
      proof.width = 960
      proof.height = 270*Math.ceil((flowNames.length+partyModes.length+acidModes.length)/2)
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
      for (const name of [...flowNames, ...partyModes, ...acidModes]) {
        b.source = flowNames.includes(name) ? name : 'Interactive'
        b.cameraMode = name
        let time = 10000 + n * 20000
        // Reset the envelopes between samples while holding visual phase fixed.
        function frame(bass, kick, mask = motion, phase = 3200, hat = 0) {
          time += 1000
          p.start = time - phase
          draw(p,time,0,bass,false,{ motion:mask, bands:{bass,kick,hat} })
          const bytes = new Uint8Array(canvas.width*canvas.height*4)
          gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
          if (gl.getError() !== gl.NO_ERROR) throw Error(name+' GL error')
          return bytes
        }
        function difference(a,b) {
          let delta = 0
          for (let i = 0; i < a.length; i++) delta += Math.abs(a[i]-b[i])
          return delta / a.length
        }
        // Zero picks the next distinct sculpture on every Chroma transition.
        const random = Math.random
        if (name === 'Chroma') Math.random = () => 0
        const quiet = frame(0,0), loud = frame(.92,.45)
        if (name === 'Chroma') {
          function checkHighlights(pixels) {
            for (let j=0; j<pixels.length; j+=4) {
              if (pixels[j]>202 || pixels[j+1]>90 || pixels[j+2]>202)
                throw Error('Chroma exceeded its low-light palette')
            }
          }
          let last = quiet
          for (let i=1; i<=6; i++) {
            const boundary = 3200+i*35000
            // Cover both normal incremental preparation and a seek that
            // needs the remaining geometry immediately.
            if (i===1) {
              for (let j=1; j<=90; j++) {
                time+=100
                p.start=time-(3200+j*100)
                draw(p,time,0,0,false,{bands:{bass:0,kick:0}})
              }
            }
            frame(0,0,[],boundary)
            checkHighlights(frame(1,1,[],boundary+2100,1))
            checkHighlights(frame(1,1,[],boundary+5000,1))
            const wall = frame(0,0,[],boundary+5000)
            if (difference(last,wall)<8) throw Error('Static Chroma sculpture')
            b.span = false
            const mapped = frame(0,0,[],boundary+5000)
            if (difference(wall,mapped)>3) throw Error('Chroma mapping differs from HDMI')
            b.span = true
            last = wall
          }
          Math.random = random
          const { softwarePrism } = await import('./prism.js')
          const fallback = document.createElement('canvas')
          softwarePrism(fallback)(p,p.start+5000,0,1,false,{bands:{bass:1,kick:1,hat:1}})
          const pixels = fallback.getContext('2d').getImageData(0,0,fallback.width,fallback.height).data
          checkHighlights(pixels)
          if (!pixels.some((v,i)=>i%4!==3 && v>50)) throw Error('Chroma fallback blank')
        }
        if (difference(quiet,loud) < 1) throw Error(name+' did not respond to audio')
        if (name === 'Prism descent') {
          for (const ms of [8000, 60000, 3600000, 7200000]) {
            if (difference(quiet,frame(0,0,[],3200+ms)) < 10)
              throw Error('Repeating prism scene at '+ms)
          }
          const start=frame(0,0,[],0), next=frame(0,0,[],.1)
          if (difference(start,next)>1) throw Error('Discontinuous prism travel')
          b.span=false
          const delta=difference(loud,frame(.92,.45))
          if (delta>3) throw Error('Mapped prism differs from wall by '+delta)
          b.span=true
        }
        if (name === 'Crystal orbit') {
          const animated = frame(.92,.45,motion,11200)
          if (difference(loud,animated) < 10) throw Error('Crystal orbit repeated after eight seconds')
          // The HDMI mirror atlas should reproduce the direct per-pixel version.
          for (const phase of [1100,4270,14200,62832,2412345]) {
            b.span = false
            const direct = frame(.72,.3,motion,phase)
            b.span = true
            const mirrored = frame(.72,.3,motion,phase)
            const delta = difference(direct,mirrored)
            if (delta > 5) throw Error('Crystal tile mismatch at '+phase+': '+delta)
          }
          for (const phase of [7310*.58,5670*.86,1000/.071,20000*Math.PI]) {
            const before = frame(.72,0,motion,phase-.1)
            const after = frame(.72,0,motion,phase+.1)
            if (difference(before,after)>2) throw Error('Crystal phase reset at '+phase)
          }
        }
        if (acidNames.includes(name) || acidModes.includes(name)) {
          const bass = frame(.92,0)
          if (difference(quiet,bass) < .3 || difference(bass,loud) < .3)
            throw Error(name+' missing bass or kick response')
          const masked = difference(loud,frame(.92,.45,[]))
          if (acidModes.includes(name) ? masked < 1 : masked !== 0)
            throw Error(name+' incorrect webcam response')
          if (difference(loud,frame(.92,.45,motion,11200)) > .05)
            throw Error(name+' failed eight-second loop')
          if (difference(loud,frame(.92,.45,motion,4200)) < 1)
            throw Error(name+' static animation')
        }
        if (partyModes.includes(name)) {
          const empty = frame(.92,.45,[])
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
      // Compare HDMI optimizations against the original shaders at 720p.
      const reference = document.createElement('canvas')
      const analytic = renderer(reference, x=>x)
      const refGL = reference.getContext('webgl')
      p.start = 0
      for (const source of ['Warehouse grid','Interactive']) {
        b.source = source
        b.cameraMode = 'Body kaleid'
        for (const [time,kick] of [[8000,0],[10500,.43],[14900,.09]]) {
          const clock = {motion,bands:{bass:.88,kick}}
          const pixels = (render, context) => {
            render(p,time,0,.88,false,clock)
            const rgba = new Uint8Array(1280*720*4)
            context.readPixels(0,0,1280,720,context.RGBA,context.UNSIGNED_BYTE,rgba)
            return rgba
          }
          const a = pixels(draw,gl), b = pixels(analytic,refGL)
          let delta = 0
          for (let i=0; i<a.length; i++) delta += Math.abs(a[i]-b[i])
          if (delta/a.length > 2) throw Error(source+' differed from reference by '+delta/a.length)
        }
      }
      // Fit the same entire camera mask into two different sized squares.
      // Include an animated canvas overlay to exercise the HDMI panel path.
      const panel = defaults()
      panel.start = 0
      panel.transition.type = 'cut'
      panel.surfaces = [144,288,160].map((side,i) => {
        const id = 'panel'+i
        panel.scenes[0].layers[id] = i === 2 ? {source:'Iris Engine'} :
          {source:'Interactive', cameraMode:'Velvet eclipse', span:false, speed:0}
        return {id, points:full.map(([x,y]) => [(400*i+side*x)/1280,side*y/720])}
      })
      function smallPanels(mask) {
        draw(panel,mask.length ? 19000 : 18000,0,0,false,{motion:mask})
        const bytes = new Uint8Array(1280*720*4)
        gl.readPixels(0,0,1280,720,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
        return bytes
      }
      const empty = smallPanels([]), filled = smallPanels(motion)
      for (const [left,side] of [[0,144],[400,288]]) {
        let top = side, bottom = 0
        for (let y=0; y<side; y++) {
          const j = 4*((719-y)*1280+left+side/2)
          if (Math.abs(empty[j]-filled[j]) < 12) continue
          top = Math.min(top,y)
          bottom = y
        }
        if (top/side < .23 || top/side > .35 || bottom/side < .75 || bottom/side > .81)
          throw Error('Camera silhouette cropped or stretched '+[side,top,bottom])
      }
      if (filled[4*(639*1280+880)+2] < 10 || gl.getError()) throw Error('Missing Iris overlay')
      // Exercise the HDMI movie path even on desktop GPUs without ASTC.
      // Stand in for the decoder with a known opaque texture and compare
      // a wall of nine overlays against the normal color correction pass.
      const screen = document.createElement('canvas')
      const gpu = screen.getContext('webgl', {alpha:false, antialias:false})
      const extension = gpu.getExtension.bind(gpu)
      gpu.getExtension = name => name === 'WEBGL_compressed_texture_astc'
        ? {COMPRESSED_RGBA_ASTC_8x8_KHR:0x93b7} : extension(name)
      let uploads = 0, depthDraws = 0
      const drawPanels = gpu.drawArrays.bind(gpu)
      gpu.drawArrays = (...args) => {
        if (gpu.isEnabled(gpu.DEPTH_TEST)) depthDraws++
        drawPanels(...args)
      }
      gpu.compressedTexImage2D = (target,mip,format,w,h,border,bytes) => {
        if (bytes.length !== 1280*720/4) throw Error('Bad HDMI frame size')
        uploads++
        gpu.texImage2D(target,0,gpu.RGBA,2,1,0,gpu.RGBA,gpu.UNSIGNED_BYTE,
          new Uint8Array([84,25,122,255,40,170,54,255]))
      }
      const project = defaults()
      project.transition.type = 'cut'
      project.start = 0
      project.assets = [{file:'1.mp4',tides:true}]
      const layers = project.scenes[0].layers
      layers.first = {source:'Warehouse grid',span:true,react:true}
      project.surfaces[0].points = full
      for (const [i,source] of ['1.mp4','Mercury pool','1.mp4','Resonance bath','Iris drive',
          '1.mp4','Interactive','1.mp4','Iris Engine'].entries()) {
        const id = 'overlay'+i
        layers[id] = {source,react:true,cameraMode:'Body kaleid'}
        project.surfaces.push({id,points:full.map(([x,y]) =>
          [.03+(i%3+.69*x+.1*y)/3,.02+(Math.floor(i/3)+.8*y+.06*x)/3])})
      }
      const show = renderer(screen, () => 'test', null, null, true)
      const savedFetch = window.fetch
      try {
        window.fetch = async () => ({ok:true,headers:{get:()=>82944000},body:{getReader() {
          let left = 82944000
          const chunk = new Uint8Array(300001)
          return {read:async () => {
            if (!left) return {done:true}
            const value = chunk.subarray(0,left)
            left -= value.length
            return {value}
          }}
        }}})
        show(project,1000)
        await new Promise(resolve => setTimeout(resolve,0))
      } finally { window.fetch = savedFetch }
      function composite() {
        show(project,3000,0,.85,false,{motion,bands:{bass:.85,kick:.4}})
        const pixels = new Uint8Array(1280*720*4)
        gpu.readPixels(0,0,1280,720,gpu.RGBA,gpu.UNSIGNED_BYTE,pixels)
        return pixels
      }
      // Unfinished mask guides have no enclosed area and must leave the
      // live camera shader on the same path as an unmasked surface.
      project.surfaces[7].mask = [[.01,.02],[.03,.04]]
      const fastPanels = composite()
      project.surfaces[7].mask = []
      for (const surface of project.surfaces) surface.correction = [1,1,1,1]
      const gradedPanels = composite()
      if (depthDraws !== 10 || gpu.isEnabled(gpu.DEPTH_TEST)) throw Error('Incorrect opaque draw order')
      if (uploads !== 1 || gpu.getError()) throw Error('HDMI panels failed to share the movie upload')
      for (let i=0; i<fastPanels.length; i++)
        if (Math.abs(fastPanels[i]-gradedPanels[i]) > 2) throw Error('Opaque panel pixel mismatch at '+i)
      // Resizing a narrow rotated overlay past 448 pixels used to cause
      // an abrupt jump to a full-screen canvas upload.
      const raster = gpu.texImage2D.bind(gpu)
      let tile
      gpu.texImage2D = (...args) => {
        if (args[5] instanceof HTMLCanvasElement) tile = args[5]
        raster(...args)
      }
      screen.width = 1024
      screen.height = 768
      project.surfaces = [project.surfaces[0], {...project.surfaces.at(-1),
        points:[[.8,.1],[.8,.4],[.35,.4],[.35,.1]]}]
      show(project,4000)
      if (!tile || tile.width < 230 || tile.height < 461 || tile.width*tile.height > 220000)
        throw Error('Wrong rotated tile resolution')
      project.surfaces = [project.surfaces[0]]
      show(project,16000)
      if (gpu.getError()) throw Error('Failed to release cached movie textures')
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
      if (gl.drawingBufferWidth !== 1280 || gl.drawingBufferHeight !== 720)
        throw Error('HDMI shader resolution changed')
      if (mid.length !== left.length) throw Error('Crossfade resized the projection')
      for (let i=0; i<mid.length; i+=17) {
        if (Math.abs(mid[i]-(left[i]+right[i])/2) > 2) throw Error('Crossfade pixel mismatch')
      }
      p.active = 0
      b.source = 'Solid'
      draw(p,22000)
      if (canvas.width !== 1280 || gl.getError()) throw Error('Failed to restore ordinary scene')
      const wall = defaults()
      wall.start = 0
      wall.transition.type = 'cut'
      wall.surfaces = flowNames.slice(0,6).map((name,i) => {
        const id = 'tile'+i
        wall.scenes[0].layers[id] = {source:name, react:true}
        return {id, points:full.map(([x,y]) => [(i%3+x)/3, (Math.floor(i/3)+y)/2])}
      })
      function renderWall(time) {
        draw(wall,time,0,.8,false,{bands:{bass:.8}})
        const bytes = new Uint8Array(1280*720*4)
        gl.readPixels(0,0,1280,720,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
        if (gl.drawingBufferWidth !== 1280 || gl.drawingBufferHeight !== 720 || gl.getError())
          throw Error('Expected a full-size six-panel wall')
        return bytes
      }
      const first = renderWall(23000), second = renderWall(23500)
      for (let i=0; i<6; i++) {
        let moves = false
        for (let y=10; y<360; y+=20) for (let x=10; x<426; x+=20) {
          const j = ((Math.floor(i/3)*360+y)*1280 + 426*(i%3)+x)*4
          if (Math.abs(first[j]-second[j])>4) moves = true
        }
        if (!moves) throw Error('Static HDMI tile '+i)
      }
      // Travel around an eleven-panel wall for a full cycle of shaders
      // and accents, including clock jumps, camera loss and scene changes.
      const relay = defaults()
      relay.start = 0
      relay.transition.type = 'cut'
      relay.scenes[0].relay = true
      relay.surfaces = Array.from({length:11},(_,i) => {
        const id = 'pane'+i
        for (const scene of relay.scenes) scene.layers[id] = {source:'Solid',color:'#ff0000'}
        return {id,points:full.map(([x,y]) => [((i%4)+x*.94)/4,(Math.floor(i/4)+y*.91)/3])}
      })
      const saved = JSON.stringify(relay)
      const batches = []
      const drawArrays = gl.drawArrays.bind(gl)
      gl.drawArrays = (...args) => { batches.push(gl.getParameter(gl.CURRENT_PROGRAM)); drawArrays(...args) }
      const programs = new Set()
      for (let step=0; step<36; step++) {
        batches.length = 0
        draw(relay,step*8000+3850,0,.8,false,{motion,bands:{bass:.8,kick:.42}})
        if (batches.length <= 11 || batches.length > 14 || gl.getError())
          throw Error('Expected staggered handoffs at step '+step+' got '+batches.length)
        for (const pg of batches) programs.add(pg)
      }
      if (programs.size < 23) throw Error('Missing live or audio filters in relay')
      draw(relay,292000,0,.7,false,{motion:[],bands:{bass:.7}})
      if (JSON.stringify(relay) !== saved) throw Error('Relay changed saved layers')
      relay.active = 1
      draw(relay,293000)
      const red = new Uint8Array(4)
      gl.readPixels(100,660,1,1,gl.RGBA,gl.UNSIGNED_BYTE,red)
      if (red[0] < 250 || red[1] > 3 || gl.getError()) throw Error('Relay leaked into next scene')
      // One continuous 4:3 projection over an existing eleven-panel layout.
      canvas.width=1024
      canvas.height=768
      canvas.style.cssText='width:1024px;height:768px'
      document.body.append(canvas)
      relay.surfaces[0].points=full
      relay.surfaces.forEach(({id},i) => {
        relay.scenes[1].layers[id]={source:'Crystal orbit',span:true,react:true,opacity:i?0:1}
      })
      batches.length=0
      draw(relay,294000,1,.7,false,{bands:{bass:.6,kick:.5}})
      if (batches.length!==3 || gl.getError()) throw Error('Expected two atlas draws and one wall draw')
      for (const layer of Object.values(relay.scenes[1].layers)) layer.source='Prism descent'
      batches.length=0
      draw(relay,295000,1,.7,false,{bands:{bass:.7,kick:.45}})
      if (batches.length!==1 || gl.getError()) throw Error('Expected one 3D prism draw on the wall')
      draw({...relay,black:true},295100,1)
      gl.readPixels(512,384,1,1,gl.RGBA,gl.UNSIGNED_BYTE,red)
      if (red[0] || red[1] || red[2]) throw Error('Prism scene ignored blackout')
      draw({...relay,newYearAt:600000},300000,1)
      if (!canvas.classList.contains('midnight') || gl.getError()) throw Error('Countdown takeover failed')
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
