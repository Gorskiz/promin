#!/bin/sh
# Opt-in for a previously unmanaged wlan0 on Armbian with systemd-networkd.
set -eu
cd /opt/promin
test -d /sys/class/net/wlan0
systemctl is-active --quiet systemd-networkd
id promin >/dev/null
conf=/etc/wpa_supplicant/wpa_supplicant-wlan0.conf
network=/etc/systemd/network/30-promin-wlan0.network
if [ -e "$conf" ]; then
    grep -q '^ctrl_interface=DIR=/run/promin-wpa ' "$conf" || { echo "Existing Wi-Fi configuration, stopping"; exit 1; }
else
    if networkctl status wlan0 --no-pager | grep -q 'Network File: /'; then
        echo "wlan0 is already managed, stopping"; exit 1
    fi
    if systemctl is-active --quiet NetworkManager || systemctl is-active --quiet iwd; then
        echo "Another network manager is active, stopping"; exit 1
    fi
fi
id promin-radio >/dev/null 2>&1 || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin promin-radio
if [ ! -e "$conf" ]; then
    (umask 077; cat > "$conf" <<'EOF'
# Managed by Promin
ctrl_interface=DIR=/run/promin-wpa GROUP=promin-radio
update_config=1
EOF
    )
fi
chmod 600 "$conf"
# SAVE_CONFIG replaces the file, so its permissions must survive rewrites.
install -d /etc/systemd/system/wpa_supplicant@wlan0.service.d
printf '[Service]\nUMask=0077\n' > /etc/systemd/system/wpa_supplicant@wlan0.service.d/promin.conf
if [ ! -e "$network" ]; then
    cat > "$network" <<'EOF'
[Match]
Name=wlan0

[Link]
RequiredForOnline=no

[Network]
DHCP=ipv4
MulticastDNS=yes

[DHCPv4]
RouteMetric=600
EOF
fi
install -m 644 promin-wifi.socket promin-wifi@.service /etc/systemd/system/
install -d /etc/systemd/system/promin.service.d
cat > /etc/systemd/system/promin.service.d/wifi.conf <<'EOF'
[Service]
Environment=PROMIN_WIFI=1
Environment=PROMIN_IP=0.0.0.0
EOF
systemctl daemon-reload
networkctl reload
systemctl enable --now wpa_supplicant@wlan0.service
if ! systemctl show wpa_supplicant@wlan0.service -p MainPID --value | xargs -I{} grep -q '^Umask:.*0077' /proc/{}/status; then
    systemctl restart wpa_supplicant@wlan0.service
fi
systemctl enable --now promin-wifi.socket
echo "Restart Promin after installing the Wi-Fi capable binary."
