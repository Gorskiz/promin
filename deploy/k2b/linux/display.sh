#!/bin/bash
set -eu
usermod -aG video,render promin
install -m644 /root/k2/fit.py /opt/promin/fit.py
cat >/opt/promin/project <<'EOF'
#!/bin/bash
set -eu
xset s off
xset -dpms || true
xset s noblank
if [ -z "$(xrandr --props | grep 'EDID:')" ]; then
    xrandr --newmode TV720 74.25 1280 1390 1430 1650 720 725 730 750 +hsync +vsync || true
    xrandr --addmode HDMI-1 TV720 && xrandr --output HDMI-1 --mode TV720 || true
else
    xrandr --output HDMI-1 --preferred || xrandr --output HDMI-1 --auto
fi
size=$(xrandr --current | awk '/^Screen / {gsub(",", "", $10); print $8 "," $10}')
cd /home/promin
until wget -qO- http://127.0.0.1:8787/health | grep -qx Promin; do sleep 1; done
read -r key other <promin-data/keys || test -n "$key"
python3 /opt/promin/fit.py &
exec chromium --kiosk --window-size="${size:-1280,720}" --window-position=0,0 --no-first-run --disable-session-crashed-bubble --disable-features=Translate --disable-background-networking --password-store=basic --autoplay-policy=no-user-gesture-required --ozone-platform=x11 --use-gl=angle --use-angle=gles --ignore-gpu-blocklist --user-data-dir=/run/promin-display "http://127.0.0.1:8787/$key/?output=1&kiosk=1"
EOF
chmod 755 /opt/promin/project
cat >/opt/promin/start-x <<'EOF'
#!/bin/bash
set -eu
export XAUTHORITY=/run/promin-display/authority
touch "$XAUTHORITY"
xauth add :0 . "$(mcookie)"
chown promin:promin "$XAUTHORITY"
exec xinit /usr/sbin/runuser -u promin /opt/promin/project -- /usr/lib/xorg/Xorg :0 -auth "$XAUTHORITY" -nolisten tcp -nocursor -noreset vt7
EOF
chmod 755 /opt/promin/start-x
cat >/etc/systemd/system/promin-display.service <<'EOF'
[Unit]
Description=Promin direct HDMI
After=promin.service
Wants=promin.service
StartLimitIntervalSec=0
[Service]
ExecStartPre=/bin/sh -c 'echo 0 >/sys/class/graphics/fb0/blank || true'
ExecStartPre=/usr/bin/install -d -o promin -g promin -m700 /run/promin-display
ExecStart=/opt/promin/start-x
Restart=always
RestartSec=4
StandardOutput=null
TTYPath=/dev/tty7
StandardInput=tty
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now promin-display

cat >/etc/systemd/system/promin-refresh.path <<'EOF'
[Unit]
Description=Refresh HDMI after server replacement
[Path]
PathChanged=/home/promin/server.pid
[Install]
WantedBy=multi-user.target
EOF
cat >/etc/systemd/system/promin-refresh.service <<'EOF'
[Service]
Type=oneshot
ExecStart=/usr/bin/systemctl try-restart promin-display.service
EOF
systemctl daemon-reload
systemctl enable --now promin-refresh.path
