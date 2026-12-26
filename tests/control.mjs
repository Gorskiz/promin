// Simulate browser MIDI permission, hot-plug, learn, target edits and note release.
import assert from 'node:assert/strict'
import { controlTools, controlFrame } from '../web/control.js'

let requests = 0, saved, previews = 0
const port = { id: 'test', state: 'connected', name: 'Mock device', close: async () => {} }
const access = { inputs: new Map([[port.id, port]]) }
Object.defineProperty(globalThis, 'navigator', { value: {
  async requestMIDIAccess(options) {
    requests++
    assert.equal(options.sysex, false)
    return access
  },
}})
globalThis.Option = class {
  constructor(label, value) { Object.assign(this, { label, value }) }
}
globalThis.localStorage = { setItem(key, value) { saved = JSON.parse(value) } }
const buttons = new Map()
let picker
const api = {
  p: { scenes: [{ name: 'One' }, { name: 'Two' }], active: 0, fx: [{ type: 'Bloom' }] },
  scene: () => api.p.scenes[api.p.active],
  row() { return {} },
  el(tag) {
    if (tag === 'select') picker = { add() {} }
    return tag === 'select' ? picker : {}
  },
  button(parent, label, fn) { buttons.set(label, fn); return {} },
  ui() { buttons.clear(); controlTools(api) },
  change(fn) { fn(); api.ui() },
  go(index) { api.p.active = index },
  queue() {}, previewLive() { previews++ }, invalidate() {}, say(text) { assert.fail(text) },
}
api.ui()
assert.equal(requests, 0)
await buttons.get('Enable MIDI')()
assert.equal(requests, 1)
const send = (...data) => port.onmidimessage({ data, currentTarget: port })
function learn(target, ...data) {
  picker.value = target
  buttons.get('Learn MIDI')()
  send(...data)
}
learn('intensity', 176, 7, 64)
assert.equal(api.p.intensity, undefined)
send(177, 7, 127)
assert.equal(api.p.intensity, undefined)
send(176, 7, 127)
assert.equal(api.p.intensity, 3)
learn('pad:Bloom', 144, 61, 127)
send(144, 61, 0)
send(144, 61, 127)
assert.equal(api.p.pad, 'Bloom')
send(128, 61, 80)
assert.equal(api.p.pad, undefined)
learn('blackout', 176, 4, 0)
send(176, 4, 66)
send(176, 4, 83)
assert.equal(api.p.black, true)
send(176, 4, 0)
send(176, 4, 127)
assert.equal(api.p.black, false)
learn('scene:1', 144, 62, 100)
send(128, 62, 0)
send(144, 62, 127)
assert.equal(api.p.active, 1)
learn('fx:0', 176, 8, 0)
const previous = api.p
api.p = structuredClone(previous)
controlFrame({ ...api, p: api.p })
send(176, 8, 127)
assert.equal(api.p.fx[0].amount, 1)
assert.equal(previous.fx[0].amount, undefined)
assert.equal(saved.length, 5)
send(144, 61, 11)
port.state = 'disconnected'
access.onstatechange()
assert.equal(api.p.pad, undefined)
assert.equal(port.onmidimessage, null)
assert.ok(previews >= 5)
buttons.get('Disable MIDI')()
assert.ok(buttons.has('Enable MIDI'))
console.log('MIDI mapping, hot-plug, trigger edges, release and project replacement passed')
