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
        if (status.tail) {
          message('Open the private controller with Tailscale connected to manage Wi-Fi.')
          const link = add(body, 'a', 'Open private controller ↗', 'primary')
          const target = new URL(location.href)
          target.hostname = status.tail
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

    function render() {
      body.replaceChildren()
      const { connected, saved, nearby } = networks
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
      if (!nearby.length)
        add(body, 'p', 'No networks found. Try another scan or enter a name manually.')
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
      if (await updateLinks()) await run({ action: 'scan' }, 'Scanning for networks…')
    } catch (e) {
      message(e.message, true)
    }
  }
  if (location.hash === '#wifi') launch.click()
}
