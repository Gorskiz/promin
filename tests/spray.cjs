// Run after cargo build. Starts an isolated loopback server with throwaway keys.
const { chromium } = require('playwright')
const { spawn } = require('node:child_process')
const { mkdtempSync, readFileSync, writeFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const { once } = require('node:events')
const assert = require('node:assert/strict')

async function test() {
  const port = require('node:net').createServer().listen(0, '127.0.0.1')
  await once(port, 'listening')
  const number = String(port.address().port)
  port.close()
  const dir = mkdtempSync(join(tmpdir(), 'promin-spray-'))
  const binary = process.env.PROMIN_TEST_BIN || resolve('target/debug/promin')
  const url = 'http://127.0.0.1:' + number + '/dummy-controller/'
  writeFileSync(join(dir, 'keys'), 'dummy-controller dummy-media')
  const server = spawn(binary, ['127.0.0.1'], {
    env: { ...process.env, PROMIN_DATA: dir, PROMIN_PORT: number, PROMIN_OSC: undefined,
      PROMIN_CONTROL_OSC: undefined, PROMIN_LINK_PORT: undefined, PROMIN_ARTNET_OUT: undefined },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let browser
  try {
    await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => {
      throw Error('Disposable Promin server exited before startup')
    })])
    const get = async path => (await fetch(url + path)).json()
    const spray = data => fetch(url + 'spray', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)})
    assert.equal((await spray({output:1,segments:[[0,0,1281,0,1,5]]})).status,400)
    assert.equal((await spray({output:0,clear:true})).status,400)
    browser = await chromium.launch({executablePath:process.env.CHROME_BIN, args:['--enable-unsafe-swiftshader']})
    const page = await browser.newPage({viewport:{width:390,height:844}})
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(6000)
    await page.goto(url)
    await page.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved')
    const rev = (await get('state')).project.rev
    await page.click('#perform')
    await page.getByText('Spray can',{exact:true}).click()
    await page.getByText('Open spray can').click()
    const pad = await page.locator('.sprayPad').boundingBox()
    await page.mouse.move(pad.x+pad.width/2,pad.y+pad.height/2)
    await page.mouse.down()
    await page.mouse.move(pad.x+pad.width*.75,pad.y+pad.height/2,{steps:6})
    await page.mouse.up()
    const wall = await browser.newPage()
    wall.setDefaultTimeout(6000)
    wall.on('pageerror', e => errors.push(e.message))
    const pixel = (x, painted) => wall.waitForFunction(([x,painted]) => {
      const c = document.querySelector('.paint')
      return c && !!c.getContext('2d').getImageData(x,360,1,1).data[3] === painted
    },[x,painted])
    await wall.goto(url+'?output=1')
    await pixel(800,true)
    await wall.goto(url+'?output=2')
    await pixel(800,false)
    await spray({output:2,clear:true})
    await wall.goto(url+'?output=1')
    await pixel(800,true)
    page.once('dialog', d => d.accept())
    await page.getByText('Clear paint').click()
    await pixel(800,false)
    // Headless browsers have no physical sensor. Exercise both permission paths.
    await page.evaluate(() => { DeviceOrientationEvent.requestPermission = async () => 'denied' })
    await page.getByText('Enable motion',{exact:true}).click()
    await page.getByText('Motion needs HTTPS and sensor permission.', {exact:false}).waitFor()
    await page.evaluate(() => { DeviceOrientationEvent.requestPermission = async () => 'granted' })
    await page.getByText('Enable motion',{exact:true}).click()
    const turn = alpha => page.evaluate(alpha => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha,beta:90,gamma:0})),alpha)
    await page.getByText('Point at the middle of the wall...', {exact:true}).waitFor()
    const hold = async (alpha,beta=90) => page.evaluate(async ([alpha,beta]) => {
      for (let i=0;i<12;i++) {
        window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha,beta,gamma:0}))
        await new Promise(resolve=>setTimeout(resolve,40))
      }
    },[alpha,beta])
    await hold(5)
    const click = name => page.getByRole('button',{name,exact:true}).click()
    await click('Fit wall')
    await click('Set center')
    const dot = (x,y) => wall.waitForFunction(([x,y])=>{
      const el=document.querySelector('.paintSight')
      if (!el || getComputedStyle(el).display === 'none') return false
      const m = el.firstChild.transform.baseVal.getItem(0).matrix
      return Math.hypot(m.e-x,m.f-y) <= 2
    },[x,y])
    await dot(1152,360)
    await hold(355)
    await click('Set right')
    await dot(640,72)
    await hold(5,96)
    await click('Set top')
    await hold(5)
    await dot(640,360)
    await hold(355)
    await dot(1152,360)
    await click('Recenter')
    await dot(640,360)
    await hold(5)
    await dot(128,360)
    await hold(355)
    const trigger = await page.locator('.sprayTrigger').boundingBox()
    await page.mouse.move(trigger.x+20,trigger.y+20)
    await page.mouse.down()
    await hold(345)
    await page.mouse.up()
    await pixel(820,true)
    const device = {id:'screen',host:'127.0.0.1',name:'Test projector',active:true,live:true,output:1}
    writeFileSync(join(dir,'cast.json'),JSON.stringify({updated:Date.now(),devices:[device]}))
    const launch = await fetch(url+'cast',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'live',devices:['screen'],output:1})})
    assert.equal(launch.status,200)
    const key = JSON.parse(readFileSync(join(dir,'request.json'))).sessions.screen
    await wall.goto(new URL('/live/'+key+'/',url).href)
    await pixel(820,true)
    await wall.locator('.paint').waitFor({state:'visible'})
    assert.equal((await get('state')).project.rev,rev)
    await page.keyboard.press('Escape')
    await wall.locator('.paintSight').waitFor({state:'hidden'})
    await page.click('#black')
    await wall.locator('.paint').waitFor({state:'hidden'})
    await page.click('#black')
    await wall.locator('.paint').waitFor({state:'visible'})
    await pixel(820,true)
    assert.deepEqual(errors,[])
    console.log('Touch, motion, replay, output isolation, clear and blackout passed')
  } finally {
    await browser?.close()
    server.kill()
    if (server.exitCode == null && !server.signalCode) await once(server, 'exit')
    rmSync(dir, { recursive: true, force: true })
  }
}
test().catch(error => { console.error(error); process.exitCode = 1 })
