#!/bin/sh
# K3B / sv6621s with Debian trixie. Build a private hostapd without changing
# the distribution's daemon. Rebuild after each hostapd security update.
set -eu
version=$(dpkg-query -W -f='${Version}' hostapd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
# Use the same signed archives and suites as this board's binary packages.
sed 's/^Types: deb$/Types: deb-src/' /etc/apt/sources.list.d/debian.sources > debian.sources
sources() {
    apt-get -o APT::Get::List-Cleanup=false \
        -o Dir::Etc::sourcelist="$work/debian.sources" -o Dir::Etc::sourceparts=- "$@"
}
sources update
sources source "wpa=$version"
cd wpa-*/hostapd
test "$(dpkg-parsechangelog -l../debian/changelog -SVersion)" = "$version"
# This driver reports incomplete TX status but cannot create the monitor
# interface. Use nl80211 management frames for client association instead.
python3 -I - <<'PY'
from pathlib import Path
import re

source = Path("../src/drivers/driver_nl80211_capa.c")
updated, count = re.subn(r"drv->use_monitor = !info\.device_ap_sme &&\s+"
                         r"\(!info\.poll_command_supported \|\| !info\.data_tx_status\);",
                         "drv->use_monitor = 0;", source.read_text())
if count != 1:
    raise SystemExit("Unexpected hostapd version. Check the K3B driver compatibility first.")
source.write_text(updated)
PY
cat > .config <<'EOF'
CONFIG_DRIVER_NL80211=y
CONFIG_LIBNL32=y
CONFIG_IEEE80211N=y
CONFIG_CTRL_IFACE=y
CONFIG_TLS=openssl
EOF
make -j3 hostapd
install -m 755 hostapd /opt/promin/hostapd-k3b.new
mv /opt/promin/hostapd-k3b.new /opt/promin/hostapd-k3b
echo "Built K3B hostapd from $version. Restart promin-hotspot to use it."
