// A controller link authorizes the show. Only the private route can edit Wi-Fi.
function add(parent, tag, text, style) {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (style) node.className = style
  parent.append(node)
  return node
}

function action(parent, text, handler, style) {
  const button = add(parent, 'button', text, style)
  button.type = 'button'
  button.onclick = handler
  return button
}

export async function setupWifi(dialog, request) {
  const launch = document.getElementById('network')
  const panel = document.getElementById('panel')
  const content = document.getElementById('content')
  const info = await request('network')
  if (!info.enabled) return
  launch.hidden = false
  launch.onclick = async () => {
    dialog('Wi-Fi & remote access')
    const box = add(content, 'section', null, 'wifi')
    const links = add(box, 'dl')
    const notice = add(box, 'p', '', 'wifi-message')
    notice.setAttribute('role', 'status')
    const body = add(box, 'div')
    let networks
    const message = (text, error = false) => {
      notice.textContent = text
      notice.classList.toggle('error', error)
    }

    async function updateLinks() {
      const status = await request('network')
      links.replaceChildren()
      for (const [label, ip] of [
        ['Ethernet', status.ethernet],
        ['Wi-Fi', status.wifi],
        ['Tailscale', status.tail],
      ]) {
        add(links, 'dt', label)
        add(links, 'dd', ip || 'Not connected', ip ? 'up' : '')
      }
      if (!status.private) {
        if (status.tail || status.https) {
          message('Open the private controller with Tailscale connected to manage Wi-Fi.')
          const link = add(body, 'a', 'Open private controller ↗', 'primary')
          const target = secureController(status) || new URL(location.href)
          if (!status.https) target.hostname = status.tail
          target.hash = 'wifi'
          link.href = target.href
        } else {
          message(
            'Connect the board to Tailscale or open the controller through a local SSH tunnel to manage Wi-Fi.',
          )
        }
        return false
      }
      return true
    }

    async function run(data, progress, done = '') {
      message(progress)
      body.inert = true
      try {
        const response = await request('network', data)
        if (response.error) throw Error(response.error)
        networks = response
        if (!box.isConnected || !panel.open) return
        await updateLinks()
        render()
        message(done)
      } catch (e) {
        message(
          e instanceof TypeError
            ? 'Connection interrupted. Reopen the private controller to check the board.'
            : e.message,
          true,
        )
      } finally {
        body.inert = false
      }
    }

    function selectNetwork(name = '', kind = 'Personal') {
      body.replaceChildren()
      message('')
      const form = add(body, 'form')
      const ssid = add(add(form, 'label', 'Network name'), 'input')
      ssid.required = true
      ssid.value = name
      ssid.maxLength = 32
      ssid.autocomplete = 'off'
      const security = add(add(form, 'label', 'Security'), 'select')
      security.add(new Option('WPA2 Personal / mixed mode', 'Personal'))
      security.add(new Option('Open network', 'Open'))
      security.value = kind
      const label = add(form, 'label', 'Wi-Fi password')
      const pass = add(label, 'input')
      pass.type = 'password'
      pass.autocomplete = 'new-password'
      pass.minLength = 8
      pass.maxLength = 63
      const hint = add(form, 'p')
      security.onchange = () => {
        pass.value = ''
        pass.required = security.value === 'Personal'
        label.hidden = !pass.required
        hint.textContent = pass.required
          ? 'Save for later to join automatically when the network is in range. Connect now tries it for 30 seconds and restores previous profiles if it fails.'
          : 'Open networks have no Wi-Fi encryption. Choose only a trusted network without a sign-in page.'
      }
      security.onchange()
      const buttons = add(form, 'div', null, 'row')
      const join = add(buttons, 'button', 'Connect now', 'primary')
      join.type = 'submit'
      function submit(op) {
        if (!form.reportValidity()) return
        if (
          op === 'join' &&
          networks.connected &&
          !confirm('Switch networks? This may interrupt casting and disconnect this controller.')
        )
          return
        const data = { action: op, ssid: ssid.value, kind: security.value, password: pass.value }
        pass.value = ''
        run(
          data,
          op === 'join' ? 'Checking Wi-Fi and waiting for an address…' : 'Saving on the board…',
          op === 'join' ? 'Wi-Fi connected.' : 'Saved for automatic connection.',
        )
      }
      form.onsubmit = (e) => {
        e.preventDefault()
        submit('join')
      }
      action(buttons, 'Save for later', () => submit('save'))
      action(buttons, 'Cancel', () => {
        message('')
        render()
      })
      ;(name ? pass : ssid).focus()
    }

    async function changeMode(mode) {
      if (mode === networks.mode) return
      if (
        mode === 'home' &&
        networks.state === 'permanent' &&
        !confirm(
          'Switch to Home and disconnect hotspot devices? If Chromecast uses this hotspot, move it back in Google Home first. Your travel settings will be kept.',
        )
      )
        return
      body.inert = true
      message(mode === 'travel' ? 'Starting the travel hotspot…' : 'Switching to Home…')
      try {
        let result = await request('network', { action: 'mode', mode })
        for (let i = 0; i < 8 && !result.error; i++) {
          if (result.state === 'conflict' || (result.state === 'permanent') === (mode === 'travel'))
            break
          await new Promise((resolve) => setTimeout(resolve, 1000))
          if (!box.isConnected || !panel.open) return
          result = await request('network', { action: 'mode' })
        }
        if (result.error) throw Error(result.error)
        if (!box.isConnected || !panel.open) return
        networks.mode = result.mode
        networks.state = result.state
        message('')
        render()
      } catch (e) {
        message(e.message, true)
      } finally {
        body.inert = false
      }
    }

    function modePicker() {
      const travel = networks.mode === 'travel'
      const group = add(body, 'div', null, 'wifi-modes')
      group.setAttribute('role', 'group')
      group.setAttribute('aria-label', 'Network mode')
      for (const label of ['Home', 'Travel']) {
        const mode = label.toLowerCase()
        const active = networks.mode === mode
        const button = action(group, label, () => changeMode(mode), active ? 'on' : '')
        button.setAttribute('aria-pressed', String(active))
      }
      const hint = add(
        body,
        'p',
        travel
          ? 'The hotspot stays on across restarts. Home receivers stay available too. Use Google Home to move a Chromecast onto the hotspot.'
          : 'Leave Chromecast on your usual Wi-Fi. Connect the board to the same router over Ethernet or Wi-Fi. Offline setup starts if both links drop.',
      )
      const status = add(body, 'div', null, 'row')
      if (
        networks.state === 'conflict' ||
        networks.state === 'unavailable' ||
        (networks.state === 'permanent') !== travel
      ) {
        const warning = add(
          body,
          'p',
          networks.state === 'conflict'
            ? 'Another network uses the hotspot address range. Change the uplink to use the hotspot.'
            : 'Hotspot change not confirmed. Refresh to check the board.',
          'wifi-message error',
        )
        hint.after(warning)
        action(status, 'Refresh', () => run({ action: 'status' }, 'Checking the board…'))
      } else if (travel || networks.state === 'setup') {
        add(status, 'span', travel ? 'Hotspot on' : 'Setup hotspot on', 'wifi-ready')
      }
      action(status, 'Hotspot details', () => setupCard())
      add(body, 'hr')
    }

    async function setupCard(op = 'card') {
      body.inert = true
      try {
        const card = await request('network', { action: op })
        if (card.error) throw Error(card.error)
        if (!box.isConnected || !panel.open) return
        networks.mode = card.mode
        networks.state = card.state
        body.replaceChildren()
        message(
          op === 'start-hotspot'
            ? 'Requested a five-minute test. Look for the hotspot in Wi-Fi settings.'
            : op === 'stop-hotspot'
              ? 'Test ended. Automatic offline setup stays enabled.'
              : '',
        )
        if (card.state === 'conflict')
          message(
            'Another connection uses the hotspot subnet. Change the uplink to start the hotspot.',
            true,
          )
        else if (card.state === 'unavailable' || (card.permanent && card.state !== 'permanent'))
          message('Hotspot is not ready. Refresh status or check the board.', true)
        add(body, 'h3', card.permanent ? 'Travel hotspot' : 'Offline setup')
        add(
          body,
          'p',
          'Save a private screenshot before leaving. Anyone with this password can set up Wi-Fi when the hotspot is on.',
        )
        const details = add(body, 'dl')
        for (const [label, value] of [
          ['Hotspot', card.ssid],
          ['Password', card.password],
          ['Open', card.url],
        ]) {
          add(details, 'dt', label)
          add(details, 'dd', value).style.overflowWrap = 'anywhere'
        }
        if (card.permanent) {
          add(
            body,
            'p',
            'For travel, switch Chromecast in Google Home while its old network is still available. Connect your phone to the hotspot for setup. At the venue, use the address above to join Wi-Fi or plug in Ethernet.',
          )
          const target = new URL(location.pathname, card.url)
          target.port = location.protocol === 'http:' ? location.port : '8787'
          target.hash = ''
          add(body, 'a', 'Local controller ↗', 'primary').href = target.href
          add(
            body,
            'p',
            'Bookmark this link while connected to the hotspot. Only open it on your own Promin network.',
          )
        } else {
          add(
            body,
            'p',
            'Without Ethernet or saved Wi-Fi, setup starts after 30 seconds. Join the hotspot and open the address above to connect the board to venue Wi-Fi.',
          )
          add(
            body,
            'p',
            'Select Travel before leaving to keep the hotspot on and share internet with Chromecast and your phone.',
          )
        }
        const buttons = add(body, 'div', null, 'row')
        if (!card.permanent) {
          action(buttons, 'Test for 5 min', () => setupCard('start-hotspot'))
          action(buttons, 'End test', () => setupCard('stop-hotspot'))
        }
        action(buttons, 'Refresh status', () => setupCard())
        action(buttons, 'Hide card', () => {
          message('')
          render()
        })
      } catch (e) {
        message(e.message, true)
      } finally {
        body.inert = false
      }
    }

    function render() {
      body.replaceChildren()
      const { connected, saved, nearby } = networks
      if (networks.hotspot && networks.mode) modePicker()
      if (connected) add(body, 'h3', 'Connected to ' + connected)
      const toolbar = add(body, 'div', null, 'row')
      action(toolbar, 'Rescan', () => run({ action: 'scan' }, 'Scanning…'))
      action(toolbar, 'Add network', () => selectNetwork())
      if (saved.length) add(body, 'h3', 'Saved on this board')
      for (const ssid of saved) {
        const line = add(body, 'div', null, 'wifi-line')
        add(line, 'b', ssid)
        if (ssid === connected) add(line, 'small', 'Connected')
        else {
          action(line, 'Join', () => {
            if (!connected || confirm('Switch Wi-Fi networks? This can interrupt playback.'))
              run({ action: 'use', ssid }, 'Connecting…', 'Wi-Fi connected.')
          })
          action(line, 'Forget', () => {
            if (confirm('Forget ' + ssid + ' on this board?'))
              run({ action: 'forget', ssid }, 'Removing…', 'Network forgotten.')
          })
        }
      }
      add(body, 'h3', 'Nearby networks')
      if (!nearby.length) add(body, 'p', 'Use Rescan to find networks or enter a name manually.')
      for (const { ssid, band, signal, kind } of nearby) {
        const item = action(body, '', () => selectNetwork(ssid, kind), 'wifi-scan')
        const desc = add(item, 'span')
        add(desc, 'b', ssid)
        add(desc, 'small', band + ' · ' + kind + ' · ' + signal + ' dBm')
        item.disabled = kind === 'Unsupported'
        add(item, 'span', item.disabled ? '—' : '›')
      }
    }

    panel.addEventListener('close', () => box.remove(), { once: true })
    try {
      if (await updateLinks()) await run({ action: 'status' }, 'Checking the board…')
    } catch (e) {
      message(e.message, true)
    }
  }
  if (location.hash === '#wifi') launch.click()
}

export function secureController(status) {
  if (!status.https || !/^[a-z0-9.-]+$/i.test(status.https)) return null
  return new URL(location.pathname, 'https://' + status.https)
}
