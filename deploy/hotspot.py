"""Run an automatic setup AP or a persistent show network alongside wlan0."""
import ipaddress
import json
from pathlib import Path
import signal
import socket
import subprocess
import time

NETWORK = ipaddress.IPv4Network("192.168.77.0/24")
TEST = Path("/run/promin-radio/test-hotspot")
DEVICE = Path("/sys/class/net/promin0")
PERMANENT = Path("/var/lib/promin-radio/permanent")
RUN = Path("/run/promin-hotspot")


def sharing(action):
    subprocess.run(["/usr/bin/python3", "-I", "/opt/promin/sharing.py", action], check=True)


def links(rows):
    online = False
    for link in rows:
        if link["ifname"] == "promin0":
            continue
        for addr in link["addr_info"]:
            if addr["family"] != "inet" or addr["scope"] != "global":
                continue
            net = ipaddress.IPv4Network((addr["local"], addr["prefixlen"]), strict=False)
            if net.overlaps(NETWORK):
                return False, True
            if link["ifname"] in ("wlan0", "eth0") and "LOWER_UP" in link["flags"]:
                online = True
    return online, False


class Policy:
    def __init__(self):
        self.online = self.since = None
        self.active = False

    def wanted(self, now, online, conflict, testing, permanent=False):
        if online != self.online:
            self.online, self.since = online, now
        if conflict:
            self.active = False
        elif permanent or testing:
            self.active = True
        elif now - self.since >= (20 if online else 30):
            self.active = not online
        return self.active


def testing():
    try:
        return 0 <= time.time() - TEST.lstat().st_mtime < 300
    except FileNotFoundError:
        return False


def start(children, permanent=False):
    subprocess.run(["iw", "dev", "wlan0", "interface", "add", "promin0", "type", "__ap"], check=True)
    try:
        (RUN / "owned").write_text((DEVICE / "ifindex").read_text())
        serve(children, permanent)
    except Exception:
        stop(children)
        raise


def serve(children, permanent):
    ipv6 = Path("/proc/sys/net/ipv6/conf/promin0/disable_ipv6")
    if ipv6.exists():
        ipv6.write_text("1\n")
    subprocess.run(["ip", "addr", "add", "192.168.77.1/24", "dev", "promin0"], check=True)
    subprocess.run(["ip", "link", "set", "promin0", "up"], check=True)
    options = ["--port=0", "--dhcp-option=3", "--dhcp-option=6", "--leasefile-ro"]
    if permanent:
        sharing("enable")
        options = ["--no-hosts", "--domain-needed", "--bogus-priv", "--stop-dns-rebind",
                   "--dhcp-leasefile=/run/promin-hotspot/leases"]
    local = Path("/opt/promin/hostapd-k3b")
    children.append(subprocess.Popen([str(local) if local.exists() else "hostapd", "/etc/promin-hotspot.conf"]))
    children.append(subprocess.Popen([
        "dnsmasq", "--keep-in-foreground", "--conf-file=/dev/null", *options,
        "--interface=promin0", "--except-interface=lo", "--bind-interfaces",
        "--dhcp-range=192.168.77.10,192.168.77.30,255.255.255.0,15m",
        "--pid-file=/run/promin-hotspot/dnsmasq.pid",
    ]))
    # Linux accepts connections to local IPs on other interfaces by default.
    # Limit even a routed request to the setup radio, then drop privileges.
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, b"promin0\0")
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        listener.bind(("192.168.77.1", 80))
        listener.listen(8)
        children.append(subprocess.Popen(
            ["/usr/bin/python3", "-I", "/opt/promin/portal.py"], stdin=listener,
            user="promin-setup", group="promin-setup", extra_groups=["promin"],
        ))


def stop(children):
    for child in children:
        child.terminate()
    for child in children:
        try:
            child.wait(timeout=2)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
    children.clear()
    sharing("disable")


def main():
    policy = Policy()
    children = []
    mode = None
    stopping = False

    def shutdown(*_):
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGTERM, shutdown)
    try:
        while not stopping:
            rows = json.loads(subprocess.check_output(["ip", "-j", "-4", "addr"]))
            permanent = PERMANENT.exists()
            online, conflict = links(rows)
            wanted = policy.wanted(time.monotonic(), online, conflict, testing(), permanent)
            if children and (not wanted or permanent != mode):
                stop(children)
                mode = None
            if wanted and not children:
                start(children, permanent)
                mode = permanent
            if any(child.poll() is not None for child in children):
                raise RuntimeError("Setup hotspot process exited")
            state = "conflict" if conflict else ("permanent" if mode else "setup" if children else "standby")
            status = RUN / "status"
            if not status.exists() or status.read_text() != state:
                temp = RUN / "status.tmp"
                temp.write_text(state)
                temp.chmod(0o644)
                temp.replace(status)
            time.sleep(2)
    finally:
        if children:
            stop(children)


if __name__ == "__main__":
    main()
