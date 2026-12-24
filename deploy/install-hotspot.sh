#!/bin/sh
# Install after install-wifi.sh on a K3B with concurrent AP + station support.
set -eu
cd /opt/promin
for tool in iw ip hostapd dnsmasq python3 nft; do command -v "$tool" >/dev/null; done
test -f sharing.py
systemctl is-active --quiet promin-wifi.socket
id promin-setup >/dev/null 2>&1 || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin promin-setup
umask 077
python3 -I - <<'PY'
import json
from pathlib import Path
import secrets

card = Path("/etc/promin-hotspot-card.json")
if not card.exists():
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    card.write_text(json.dumps({
        "ssid": "Promin Setup " + secrets.token_hex(2).upper(),
        "password": "".join(secrets.choice(alphabet) for _ in range(16)),
        "url": "http://192.168.77.1/",
    }))
data = json.loads(card.read_text())
Path("/etc/promin-hotspot.conf").write_text("""interface=promin0
driver=nl80211
ssid={ssid}
hw_mode=g
channel=6
wmm_enabled=1
ieee80211n=1
max_num_sta=8
wpa=2
wpa_key_mgmt=WPA-PSK
rsn_pairwise=CCMP
wpa_passphrase={password}
""".format(**data))
PY
chown root:promin-radio /etc/promin-hotspot-card.json
chmod 640 /etc/promin-hotspot-card.json
chmod 600 /etc/promin-hotspot.conf
install -m 644 promin-hotspot.service promin-wifi@.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable promin-hotspot.service
systemctl restart promin-hotspot.service
