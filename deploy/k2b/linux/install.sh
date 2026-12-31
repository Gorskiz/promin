#!/bin/bash
set -euo pipefail
cd /root/k2
export DEBIAN_FRONTEND=noninteractive
systemctl disable --now kickpi-wifi-watchdog.service || true
apt-get -o Acquire::Retries=2 update
apt-get install -y --no-install-recommends iw dnsmasq-base hostapd python3-nacl rfkill wpasupplicant wget
systemctl disable --now hostapd || true
install -d /opt/promin
install -m644 provision.py nacl-fast.min.js /opt/promin/
sed -e '/<p id="instructions">/,/<\/p>/c\  <p id="instructions">Choose the Wi-Fi for this projector. Stay on Promin Setup until you submit the form.</p>' \
    -e 's|<script>|<script src="/nacl.js"></script><script>|' \
    -e 's|if (join \&\& boxKey) {|if (join) { if (!boxKey) throw Error()|' \
    -e 's|>Scan again<|>Show detected networks<|' setup.html >/opt/promin/setup.html
cat >/etc/promin-ap.conf <<'EOF'
interface=wlan0
driver=nl80211
ssid=Promin Setup
hw_mode=g
channel=6
auth_algs=1
wpa=0
max_num_sta=5
ap_isolate=1
EOF
cat >/etc/systemd/network/06-promin-wifi.network <<'EOF'
[Match]
Name=wlan0
[Link]
RequiredForOnline=no
[Network]
DHCP=ipv4
KeepConfiguration=static
[DHCPv4]
RouteMetric=650
EOF
networkctl reload
cat >/etc/systemd/system/promin-setup.service <<'EOF'
[Unit]
Description=Promin phone Wi-Fi setup
After=systemd-networkd.service
StartLimitIntervalSec=0
[Service]
ExecStart=/usr/bin/python3 -I /opt/promin/provision.py
Restart=always
RestartSec=5
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now promin-setup
apt-get install -y --no-install-recommends alsa-utils
apt-get install -y --no-install-recommends xserver-xorg-core xserver-xorg-input-libinput x11-xserver-utils xauth xinit chromium chromium-sandbox libgl1-mesa-dri fonts-dejavu-core ffmpeg
