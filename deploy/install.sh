#!/bin/sh
set -eu
cd /opt/promin
id promin >/dev/null 2>&1 || useradd --system --home-dir /var/lib/promin --shell /usr/sbin/nologin promin
install -d -m 700 -o promin -g promin /var/lib/promin /var/lib/promin/media
for f in promin cast.py promin.service promin-cast.service; do
    if test -f "$f.new"; then
        if test -f "$f"; then cp -p "$f" "$f.previous"; fi
        mv "$f.new" "$f"
    fi
done
chmod 755 promin
install -m 644 promin.service promin-cast.service /etc/systemd/system/
if ! test -f /var/lib/promin/media/black.mp4; then
    ffmpeg -loglevel error -f lavfi -i color=black:s=1280x720:r=24:d=30 -threads 2 -c:v libx264 -preset ultrafast /var/lib/promin/media/black.mp4
fi
systemctl daemon-reload
systemctl enable promin
systemctl restart promin
