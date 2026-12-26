import { effectNames } from './fx.js'

const bands = [
  ['', 'Constant'], ['sub', 'Sub'], ['bass', 'Bass'], ['lowMid', 'Low mid'],
  ['mid', 'Mid'], ['presence', 'Presence'], ['high', 'High'], ['energy', 'Energy'],
  ['kick', 'Kick'], ['snare', 'Snare'], ['hat', 'Hi-hat'], ['vocal', 'Vocal'],
  ['build', 'Build'], ['drop', 'Drop'], ['silence', 'Silence'],
]

const presets = [
  { name: 'Glass garden', fx: [
    { type: 'Kaleidoscope', amount: .9 },
    { type: 'Displacement', amount: .38 },
    { type: 'Bloom', amount: .48 },
  ] },
  { name: 'Tape delay', fx: [
    { type: 'RGB split', amount: .28 },
    { type: 'VHS', amount: .65 },
    { type: 'Motion echo', amount: .46 },
  ] },
  { name: 'Kick bloom', fx: [
    { type: 'Mirror', amount: 1 },
    { type: 'Bloom', amount: .85, band: 'kick' },
    { type: 'Feedback', amount: .82 },
  ] },
]

export function fxTools({ p, side, el, row, field, button, change, say }) {
  const rack = p.fx || []
  const saved = p.fxPresets || []
  function select(label, options) {
    const box = el('label', side, label)
    const list = el('select', box)
    for (const name of options) list.add(new Option(name))
    return list
  }
  const presetsList = [...presets, ...saved]
  const preset = select('Rack preset', presetsList.map(item => item.name))
  const actions = row(side)
  button(actions, 'Load preset', () => change(() => {
    p.fx = structuredClone(presetsList[preset.selectedIndex].fx)
  }, true))
  const remove = button(actions, 'Delete preset', () => change(() => {
    saved.splice(preset.selectedIndex - presets.length, 1)
  }))
  remove.disabled = true
  preset.onchange = () => { remove.disabled = preset.selectedIndex < presets.length }

  const type = select('Effect', effectNames)
  const buttons = row(side)
  button(buttons, 'Add effect', () => change(() => {
    const fx = { type: type.value, amount: .6 }
    if (fx.type === 'Color replacement')
      Object.assign(fx, { from: '#ff0000', to: '#00ffff', tolerance: .35 })
    p.fx = [...rack, fx]
  }, true))
  if (!rack.length) return
  button(buttons, 'Clear rack', () => change(() => { p.fx = [] }, true))
  el('p', side, 'Effects run from top to bottom on every output. Audio scales the amount.')
  rack.forEach((fx, i) => {
    el('h3', side, (i + 1) + ' · ' + fx.type)
    const bar = row(side)
    button(bar, fx.off ? 'Enable' : 'Bypass', () => change(() => {
      fx.off = !fx.off
    }, true), !!fx.off)
    for (const [name, offset] of [['Up', -1], ['Down', 1]]) {
      const move = button(bar, name, () => change(() => {
        rack.splice(i, 1)
        rack.splice(i + offset, 0, fx)
      }, true))
      move.disabled = !rack[i + offset]
      move.setAttribute('aria-label', 'Move ' + fx.type + ' ' + name.toLowerCase())
    }
    button(bar, 'Remove', () => change(() => { rack.splice(i, 1) }, true))
      .setAttribute('aria-label', 'Remove ' + fx.type)
    field('Amount', fx, 'amount', 'range', [0, 1, .01], true, side)
    field('Audio source', fx, 'band', 'select', bands, true, side)
    if (fx.type === 'Color replacement') {
      field('Replace', fx, 'from', 'color', [], true, side)
      field('With', fx, 'to', 'color', [], true, side)
      field('Tolerance', fx, 'tolerance', 'range', [0, 1, .01], true, side)
    }
  })
  const name = el('input', el('label', side, 'Preset name'))
  name.maxLength = 50
  button(side, 'Save rack preset', () => {
    const label = name.value.trim()
    if (!label || presetsList.some(x => x.name === label)) return say('Choose a new preset name.')
    change(() => { p.fxPresets = [...saved, { name: label, fx: structuredClone(rack) }] })
    say('Saved ' + label)
  })
}
