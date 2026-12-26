# Armbian installation

Use a dedicated unprivileged service account. No existing display, kiosk or audio service needs to be stopped. The target needs FFmpeg with libx264, systemd, Python 3 with venv support and a compatible Rust binary. This deployment uses the board as a headless server. Direct HDMI on a headless Linux image needs a separate working graphics session and browser.

## Optional USB microphone

After installing Promin, make sure the kernel supports USB audio and install
the following service override from the repository root.

```sh
sudo apt-get install alsa-utils
sudo install -D -m 644 deploy/usb-mic.conf /etc/systemd/system/promin.service.d/usb-mic.conf
sudo systemctl daemon-reload
sudo systemctl restart promin
```

The override grants the service supplementary audio group access and sets
`PROMIN_USB_MIC=1`. Promin checks for USB capture endpoints every second
while idle. It skips the onboard jack and playback-only cards. No fixed
card number is required. See [audio controls](audio.md) for status and gain.

## Install

Build with `cargo build --release --locked` on the board or cross-build from a workstation with cargo-zigbuild, Zig and the Rust ARM64 target.

```sh
rustup target add aarch64-unknown-linux-gnu
cargo zigbuild --release --locked --target aarch64-unknown-linux-gnu.2.31
```

On the board, create a dedicated directory and virtual environment as root.

```sh
install -d /opt/promin
python3 -m venv /opt/promin/venv
/opt/promin/venv/bin/pip install pychromecast==14.1.1
```

From the checkout, copy the ARM64 binary, Python worker, and service units to the board with the staging suffix. Replace the example SSH destination with your own administrative connection.

```sh
host=root@your-board
for file in target/aarch64-unknown-linux-gnu/release/promin deploy/cast.py deploy/promin.service deploy/promin-cast.service; do
    scp "$file" "$host:/opt/promin/$(basename "$file").new"
done
scp deploy/install.sh "$host:/opt/promin/install.sh"
ssh "$host" 'sh /opt/promin/install.sh'
```

The installer creates a system account, prepares a black clip, keeps one previous copy of replaced files, enables Promin at boot and restarts the two services. To update safely, stop playback and back up /var/lib/promin first. The private controller URL is in /var/lib/promin/url. Keep service logs private as well.

## Networking and TouchDesigner

The default bind address is the first address from hostname -I. On multi-interface boards set PROMIN_IP explicitly. Optional settings in /etc/default/promin take effect after a service restart.

```ini
PROMIN_IP=192.168.1.20
PROMIN_PORT=8787
PROMIN_CAST_HOSTS=192.168.1.21
PROMIN_OSC=192.168.1.20:9000
```

Allow the phone and Chromecast to reach the HTTP port. Discovery uses mDNS. Rescan after connecting a new receiver. Reserve the board address in DHCP to keep links stable. The Cast worker monitors current sessions and yields to other apps. A brief service restart can reconnect the last live launch if the worker still reports it active. After a reboot verify the receiver and use **Cast live** again if needed.

OSC is off by default. Only enable it on an isolated network. A sender with UDP access can change the show. Send individual OSC messages from TouchDesigner using an OSC Out DAT or a compatible bridge.

| Address | Argument | Effect |
|---|---|---|
| /promin/scene | int32 starting at 1 | Select a scene and restart its clock |
| /promin/blackout | int32 0 or 1 | Restore or black out |
| /promin/bpm | float32 30–240 | Set tempo for live pulse effects |
| /promin/level | float32 0–1 | Modulate reactive layers on live Cast and browser outputs. Expires after 600 ms |

## Verification and rollback

Check both services with `systemctl is-active promin promin-cast`. The public /health path returns Promin. In **Output**, select an idle receiver and tap **Cast live**. Wait for the frame rate. Enable **Grid** and confirm the projected corners follow a drag before you release. Test undo, blackout, restore, a scene change and closing the phone. Rehearse with the actual media. If using **Recorded clips**, also check loop boundaries, playback controls and buffering.

To suspend Promin run `systemctl disable --now promin`. To roll back an update, stop Promin, restore the chosen matching binary, worker and units from a known build as .new files and rerun the installer. Previous files under /opt/promin have a .previous suffix. Restore the corresponding private data backup if the project schema changed. Reverting the Git merge alone does not alter a deployed board.


## Optional Wi-Fi panel and remote SSH

Use this on Armbian with systemd-networkd and a previously unmanaged wlan0. Install the main services first. Keep Ethernet connected for setup. Install wpa_supplicant, Python 3 and iproute2. Copy deploy/wifi.py, deploy/promin-wifi.socket, deploy/promin-wifi@.service and deploy/install-wifi.sh into /opt/promin. Run these commands on the board as root.

```sh
sh /opt/promin/install-wifi.sh
systemctl restart promin
```

The installer enables a dedicated radio helper and DHCP on wlan0 with a higher route metric than Ethernet. The Wi-Fi service uses systemd socket activation. Studio stays unprivileged. The installer binds the studio to all IPv4 interfaces unless /etc/default/promin overrides PROMIN_IP. Use trusted networks and keep the controller path private. Never forward the HTTP or SSH port from a public router.

1. Join the board and your phone or computer to the same private network using [Tailscale's setup guide](https://tailscale.com/docs/how-to/quickstart). Allow only trusted controllers to reach TCP 8787 and authorized SSH clients to reach TCP 22 in your tailnet. Promin uses the existing OpenSSH service. It does not require Tailscale SSH, subnet routes or an exit node.
2. Open the studio on your LAN, tap the Wi-Fi icon and choose **Open private controller**. Bookmark that address. The private controller uses the board's Tailscale IPv4 address. The LAN view shows interface status but cannot access Wi-Fi credentials, scans or saved networks.
3. For a network you will visit, select **Add network**, enter its exact name and choose **Save for later**. The board can then join when in range. For a nearby network, select it and choose **Connect now**. The helper waits up to 30 seconds for association and an IP address and reloads the saved profiles on failure. Moving between networks can drop the browser connection. Reopen the private bookmark to confirm the address.
4. Connect the phone and Chromecast to the same local network as the board. Avoid guest isolation and captive portals. If the board changes LAN addresses, Promin refreshes its pairing QR and Cast discovery. Select **Cast live** again to start at the new venue.

The panel supports WPA2 Personal, compatible mixed networks and open networks. WPA3-only and enterprise profiles are outside this release. The supplicant stores derived Wi-Fi keys in a root-only file under /etc/wpa_supplicant. These keys still grant network access. Keep them out of exports and backups shared with others.

**Recovery.** Tailscale needs a working internet connection first. If the board cannot join a new network, connect Ethernet. Without Tailscale, run `ssh -N -L 127.0.0.1:18787:127.0.0.1:8787 user@your-board` on a trusted computer. In the private controller URL replace the hostname and port with `127.0.0.1:18787` and keep the full path. Never expose the tunnel to other computers.

To disable the panel, connect Ethernet, disable and stop promin-wifi.socket, remove only the Promin drop-in /etc/systemd/system/promin.service.d/wifi.conf, reload systemd and restart promin. This leaves the existing Wi-Fi profiles in place.

## Choose Home or Travel

Open **Wi-Fi** in the private controller. The board remembers the selected mode across restarts. Switching modes leaves saved networks, the hotspot password and Chromecast pairing unchanged.

- **Home** uses the existing router. Leave Chromecast on your usual Wi-Fi and connect the board to the same network over Ethernet or Wi-Fi. In **Output**, select the receiver marked **Local network**. The hotspot stays off while the board is connected.
- **Travel** keeps the board's hotspot available even when the board has internet. Select it before leaving. Local network receivers still work, so you can prepare the board while your projector stays on home Wi-Fi. Use **Hotspot details** to see the credentials and local controller link.

For a second-generation Chromecast, use Google Home to change networks while the old one is still available. Move the receiver onto the travel hotspot before taking it away. When you return, move the receiver back to your home network before switching Promin to Home. A Chromecast remembers one Wi-Fi network at a time.

### Use Home's offline setup without internet

**Before you leave**, open the private controller on your phone. Under **Wi-Fi → Hotspot details**, save a private screenshot of the board's hotspot name, password and setup address. Anyone with this password can change the board's Wi-Fi while setup is active. Use **Test for 5 min** to rehearse while Ethernet is connected, then **End test**. Joining a different network during a test really changes the board's Wi-Fi.

1. Power up without Ethernet. If no saved Wi-Fi works, the board starts its own **Promin Setup** network after about 30 seconds without a local IPv4 connection. Allow extra time for boot.
2. Join that network on your phone using the password from the card. Stay connected if the phone warns about internet access. Open **http://192.168.77.1/** in your browser. This page runs entirely on the board.
3. Select the venue network or enter the exact name manually. Enter the venue password and tap **Connect board**. A failed attempt restores the previous profiles after 30 seconds. If the phone lost the hotspot, rejoin it and retry.
4. Once the board has a local address, the hotspot closes after about 20 seconds. Switch your phone and Chromecast to the venue Wi-Fi. Reopen the private controller when Tailscale reconnects. If the venue has no internet, use the displayed Wi-Fi address in place of the host in your controller bookmark, preserving the port and private path.

The trigger checks the local connection on eth0 and wlan0. A working LAN with no internet still counts as connected. Setup supplies no internet gateway or DNS, and the portal accepts only scans and connection attempts. The board reserves 192.168.77.0/24 during setup and suppresses the hotspot if another interface already uses that subnet. Keep Ethernet available as a fallback.

### Keep the same network at every venue

Select **Wi-Fi → Travel** and wait for **Hotspot on**. Changing modes can disconnect hotspot clients.

1. With the board online, join its hotspot on your phone and verify that an internet page loads. Bookmark **Local controller** from the private card. Open that bookmark only while joined to your own Promin hotspot.
2. Pair your Chromecast once with the hotspot using Google Home. Older Chromecasts remember one Wi-Fi network. If changing networks, start from the old network while the Chromecast is still reachable. Follow [Google's network change steps](https://support.google.com/chromecast/answer/7331010?hl=en). Set the phone to the board's hotspot for the new pairing.
3. Look for **Travel hotspot** beside your receiver under **Output**. Select the receiver and press **Cast live**. New receivers appear through local discovery. Use Rescan if needed. The board serves the live page and media at 192.168.77.1 and keeps the hotspot up when the upstream connection changes. Plan for internet access to launch DashCast. Use HDMI if you need a fully offline start.
4. At the venue, leave the phone and receiver on the hotspot. Plug Ethernet into the board or open **http://192.168.77.1/** and select the house Wi-Fi. The board uses Ethernet first. A change to the upstream Wi-Fi can briefly affect radio performance. Rehearse before the show.

The permanent network uses IPv4, WPA2 and the standard Promin HTTP port 8787. Keep its password private. Anyone who joins can use the Wi-Fi setup page and share the board's internet. The board uses its system resolver, forwards internet traffic through eth0 or wlan0, and blocks forwarding to private IPv4 ranges and Tailscale. It adds its own nftables table and restores the interface forwarding flags it changed when stopped. The setup-only mode supplies neither gateway nor DNS. Neither mode can run if the uplink also uses 192.168.77.0/24.

### Install the optional hotspot

Install the Wi-Fi panel first. The radio must support a simultaneous access point and managed station. The K3B uses a 2.4 GHz interface named promin0. Copy the current deploy/wifi.py, hotspot.py, sharing.py, portal.py, setup.html, promin-wifi@.service, promin-hotspot.service, build-k3b-ap.sh and install-hotspot.sh into /opt/promin. Install a matching studio build and Cast worker. Run as root on the board.

```sh
apt-get install iw iproute2 hostapd dnsmasq-base nftables
# For the K3B sv6621s driver on Debian trixie
apt-get install build-essential pkg-config libnl-3-dev libnl-genl-3-dev libssl-dev
sh /opt/promin/build-k3b-ap.sh
sh /opt/promin/install-hotspot.sh
systemctl is-active promin-hotspot
```

The stock hostapd on this K3B can broadcast a visible SSID but fail client association. The build script uses the matching Debian source and selects nl80211 management frames. It installs a private executable under /opt/promin. **Rebuild it after updating hostapd**, then restart promin-hotspot. Other radios can skip the build and use the distribution binary. Verify association, DHCP, DNS, internet access, local playback and the receiver label before leaving.

The installer generates a unique WPA2 password once. Keep /etc/promin-hotspot.conf and /etc/promin-hotspot-card.json private. Leave standalone hostapd and dnsmasq services disabled on this board. To turn off both modes, run `systemctl disable --now promin-hotspot` before disabling the Wi-Fi panel. This keeps the card, mode and saved networks for a later reinstall.
