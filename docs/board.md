# Armbian installation

Use a dedicated unprivileged service account. No existing display, kiosk or audio service needs to be stopped. The target needs FFmpeg with libx264, systemd, Python 3 with venv support and a compatible Rust binary. This deployment uses the board as a headless server. Direct HDMI on a headless Linux image needs a separate working graphics session and browser.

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

Allow the phone and Chromecast to reach the HTTP port. Discovery uses mDNS. Rescan after connecting a new receiver. Reserve the board address in DHCP to keep links stable. The Cast worker monitors current sessions and yields to other apps. After a reboot verify the receiver and use Cast again if needed.

OSC is off by default. Only enable it on an isolated network. A sender with UDP access can change the show. Send individual OSC messages from TouchDesigner using an OSC Out DAT or a compatible bridge.

| Address | Argument | Effect |
|---|---|---|
| /promin/scene | int32 starting at 1 | Select a scene and restart its clock |
| /promin/blackout | int32 0 or 1 | Restore or black out |
| /promin/bpm | float32 30–240 | Set tempo for live pulse effects |
| /promin/level | float32 0–1 | Modulate reactive layers in browser outputs. Expires after 600 ms |

## Verification and rollback

Check both services with `systemctl is-active promin promin-cast`. The public /health path returns Promin. Open the controller, verify a saved layout, prepare an output and rehearse on an idle receiver. Confirm loop boundaries, pause, a dropped phone connection and recovery. Duration and receiver latency matter for cues. A five-second preview alone cannot establish unattended reliability.

To suspend Promin run `systemctl disable --now promin`. To roll back an update, stop Promin, restore the chosen matching binary, worker and units from a known build as .new files and rerun the installer. Previous files under /opt/promin have a .previous suffix. Restore the corresponding private data backup if the project schema changed. Reverting the Git merge alone does not alter a deployed board.
