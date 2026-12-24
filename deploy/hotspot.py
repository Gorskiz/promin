"""Manage a temporary AP alongside wlan0. Never change an uplink or its routes."""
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

    def wanted(self, now, online, conflict, testing):
        if online != self.online:
            self.online, self.since = online, now
        if conflict:
            self.active = False
        elif testing:
            self.active = True
        elif now - self.since >= (20 if online else 30):
            self.active = not online
        return self.active


def testing():
    try:
        return 0 <= time.time() - TEST.lstat().st_mtime < 300
    except FileNotFoundError:
        return False


def start(children):
    subprocess.run(["iw", "dev", "wlan0", "interface", "add", "promin0", "type", "__ap"], check=True)
    try:
        serve(children)
    except Exception:
        stop(children)
        raise


def serve(children):
    subprocess.run(["ip", "addr", "add", "192.168.77.1/24", "dev", "promin0"], check=True)
    subprocess.run(["ip", "link", "set", "promin0", "up"], check=True)
    children.append(subprocess.Popen(["hostapd", "/etc/promin-hotspot.conf"]))
    children.append(subprocess.Popen([
        "dnsmasq", "--keep-in-foreground", "--conf-file=/dev/null", "--port=0",
        "--interface=promin0", "--except-interface=lo", "--bind-interfaces",
        "--dhcp-range=192.168.77.10,192.168.77.30,255.255.255.0,15m",
        # No gateway or DNS. Keep internet traffic off the setup link.
        "--dhcp-option=3", "--dhcp-option=6", "--leasefile-ro",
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
    if DEVICE.exists():
        subprocess.run(["iw", "dev", "promin0", "del"], check=True)


def main():
    policy = Policy()
    children = []
    stopping = False

    def shutdown(*_):
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGTERM, shutdown)
    try:
        while not stopping:
            rows = json.loads(subprocess.check_output(["ip", "-j", "-4", "addr"]))
            wanted = policy.wanted(time.monotonic(), *links(rows), testing())
            if wanted and not children:
                start(children)
            elif not wanted and children:
                stop(children)
            if any(child.poll() is not None for child in children):
                raise RuntimeError("Setup hotspot process exited")
            time.sleep(2)
    finally:
        if children:
            stop(children)


if __name__ == "__main__":
    main()
