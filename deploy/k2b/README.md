# Promin on KickPi K2B

The board boots native Armbian (Debian Trixie, DDR3 K2B V2 image) from the microSD. Leave it inserted. The onboard eMMC still contains the original Android installation. Never boot a clone of this card alongside the board because it carries the Tailscale identity.

## At the venue

1. Connect the projector and choose its HDMI input before powering the board. The HDMI session and show run locally, even when the board is offline.
2. With no saved Wi-Fi in range, join **Promin Setup** on your phone. It is an open network. Stay connected when warned about internet access. If the sign-in sheet does not appear, open http://192.168.77.1/ in a browser.
3. Choose the venue network or type its name. Enter the WPA2 Personal password or select Open. The setup network closes so the single radio can join. If that fails it comes back after about 35 seconds. Use a phone hotspot if the venue requires a browser sign-in, enterprise credentials or WPA3 only.
4. Reconnect the phone to the internet and turn on Tailscale. Use your private controller bookmark. Ethernet is optional and does not suppress Wi-Fi setup.

Set up in a trusted location. Anyone nearby can join the open setup network and submit a different configuration before you do. The form encrypts submissions with a temporary NaCl box key. The initial HTTP page cannot authenticate the access point against impersonation.

## Maintenance

For the [party camera](../../docs/interaction.md), the service needs the audio and video groups, alsa-utils and Debian's /usr/bin/ffmpeg with V4L2 support. The custom playback FFmpeg cannot capture a webcam. The installer enables PROMIN_USB_CAMERA=1 for on-demand video and PROMIN_USB_MIC=1 for USB audio. On existing installations add these lines to a systemd drop-in for promin.service, reload systemd and restart the service.

~~~ini
[Service]
SupplementaryGroups=audio video
Environment=PROMIN_USB_MIC=1 PROMIN_USB_CAMERA=1
~~~

The desktop task **Promin K2B main** checks GitHub every minute while Windows is signed in and awake. It builds the committed Rust server and bundled web files, then transfers the executable through SSH on Tailscale. The board keeps the previous executable and a copy of the room when present. Expect a brief interruption during activation. System services and provisioning scripts are installed separately.

Changes outside `Cargo.toml`, `Cargo.lock`, `src` and `web` skip activation and leave HDMI running. To protect a live set from automatic deployments, run this from the Windows checkout with the desired number of hours. After expiration the next scheduled check picks up the latest main. The player, phone controls and armed cues keep running during the hold.

~~~powershell
Set-Content -LiteralPath .promin-local/k2-pause-until -Encoding ascii -Value ([DateTimeOffset]::Now.AddHours(8).ToString('o'))
~~~

For one deliberate activation during a hold, run `.\deploy\k2b\update.ps1 -ActivateRevision (git rev-parse HEAD)` from the Windows checkout. It requires the selected commit to match the tip of main and leaves the hold in place.

To roll back, pause the task and run this as the Promin SSH account.

~~~sh
test -x previous && mv previous current && kill "$(cat server.pid)"
~~~

Keep controller keys, Tailscale state, host keys, room files and images private. Check services with systemctl. The server runs as promin, the kiosk uses Xorg and Chromium, and the setup service controls wlan0. The server and SSH for remote updates listen on loopback behind Tailscale Serve. A separate key-only SSH login is available for local administration.
