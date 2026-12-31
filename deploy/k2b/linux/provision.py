"""K2B single-radio provisioning. Scan before taking the radio into AP mode."""
from nacl.public import Box, PrivateKey, PublicKey
from nacl.exceptions import CryptoError
import hashlib
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import socket
import subprocess as sp
import time

IP = "192.168.77.1"
PAGE = Path(__file__).with_name("setup.html").read_bytes()
JS = Path(__file__).with_name("nacl-fast.min.js").read_bytes()
CONFIG = Path("/etc/wpa_supplicant/wpa_supplicant-wlan0.conf")
CLIENT = "wpa_supplicant@wlan0.service"


def run(*args, check=True):
    return sp.run(args, capture_output=True, text=True, check=check, timeout=20).stdout


def connected():
    return "Connected to " in run("iw", "dev", "wlan0", "link", check=False) and bool(
        run("ip", "-4", "-o", "addr", "show", "dev", "wlan0", "scope", "global").strip()
    )


def scan():
    networks = {}
    for block in run("iw", "dev", "wlan0", "scan", check=False).split("\nBSS "):
        lines = [s.strip() for s in block.splitlines()]
        ssid = next((s[6:] for s in lines if s.startswith("SSID: ")), "")
        freq = next((s[6:] for s in lines if s.startswith("freq: ")), "")
        if not ssid or "\\x" in ssid:
            continue
        kind = "Personal" if "PSK" in block else "Unsupported" if "Privacy" in block else "Open"
        networks[ssid] = dict(ssid=ssid, band="5 GHz" if freq.startswith("5") else "2.4 GHz", kind=kind)
    return list(networks.values())


def profile(data):
    ssid = data["ssid"].encode()
    if not 1 <= len(ssid) <= 32:
        raise ValueError()
    if data["kind"] == "Personal":
        password = data["password"].encode()
        if not 8 <= len(password) <= 63:
            raise ValueError()
        auth = "key_mgmt=WPA-PSK\n    psk=" + hashlib.pbkdf2_hmac("sha1", password, ssid, 4096, 32).hex()
    elif data["kind"] == "Open":
        auth = "key_mgmt=NONE"
    else:
        raise ValueError()
    return f"ctrl_interface=/run/wpa_supplicant\nnetwork={{\n    ssid={ssid.hex()}\n    scan_ssid=1\n    {auth}\n}}\n"


class Portal(BaseHTTPRequestHandler):
    timeout = 4

    def log_message(self, *_):
        pass

    def respond(self, status, body=b"", mime="application/json"):
        self.send_response(status)
        if status == 302:
            self.send_header("Location", f"http://{IP}/")
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get("Host") == IP and self.path == "/nacl.js":
            return self.respond(200, JS, "text/javascript")
        if self.headers.get("Host") != IP or self.path != "/":
            return self.respond(302)
        self.respond(200, PAGE, "text/html; charset=utf-8")

    def do_POST(self):
        if (self.path != "/network" or self.headers.get("Host") != IP
                or self.headers.get("Origin") != f"http://{IP}"
                or self.headers.get("Content-Type") != "application/json"):
            return self.respond(403)
        try:
            size = int(self.headers["Content-Length"])
            if not 0 < size <= 2048:
                raise ValueError()
            data = json.loads(self.rfile.read(size))
            if data["action"] == "scan":
                return self.respond(200, json.dumps({"nearby": self.server.nearby, "box": bytes(self.server.key.public_key).hex()}).encode())
            if data["action"] != "join":
                raise ValueError()
            box = Box(self.server.key, PublicKey(bytes.fromhex(data["sender"])))
            decoded = box.decrypt(bytes.fromhex(data["message"]), bytes.fromhex(data["nonce"]))
            self.server.pending = profile(json.loads(decoded))
        except (CryptoError, ValueError, TypeError, AttributeError, KeyError):
            return self.respond(400)
        self.respond(200, b'{"joining":true}')


def provision():
    run("systemctl", "stop", CLIENT, check=False)
    run("ip", "link", "set", "wlan0", "up")
    nearby = scan()
    children = []
    try:
        run("ip", "addr", "replace", IP + "/24", "dev", "wlan0")
        children.append(sp.Popen(["hostapd", "/etc/promin-ap.conf"], stdout=sp.DEVNULL))
        children.append(sp.Popen(["dnsmasq", "--keep-in-foreground", "--conf-file=/dev/null",
            "--interface=wlan0", "--except-interface=lo", "--bind-dynamic", "--no-resolv",
            "--no-hosts", "--address=/#/" + IP, "--dhcp-range=192.168.77.10,192.168.77.80,255.255.255.0,5m",
            "--dhcp-option=3," + IP, "--dhcp-option=6," + IP, "--leasefile-ro", "--pid-file="]))
        with HTTPServer((IP, 80), Portal, bind_and_activate=False) as server:
            server.socket.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, b"wlan0\0")
            server.server_bind()
            server.server_activate()
            server.key = PrivateKey.generate()
            server.nearby, server.pending, server.timeout = nearby, None, 2
            while not server.pending:
                if any(c.poll() is not None for c in children):
                    raise RuntimeError("Setup radio failed")
                server.handle_request()
            time.sleep(2)
            return server.pending
    finally:
        for child in children:
            child.terminate()
            child.wait(timeout=5)
        run("ip", "addr", "del", IP + "/24", "dev", "wlan0", check=False)


def main():
    os.umask(0o077)
    run("rfkill", "unblock", "wifi", check=False)
    while True:
        if CONFIG.exists():
            run("systemctl", "start", CLIENT)
            for _ in range(35):
                if connected():
                    break
                time.sleep(1)
            while connected():
                time.sleep(5)
                if not connected():
                    time.sleep(20)
        pending = provision()
        tmp = CONFIG.with_suffix(".new")
        tmp.write_text(pending)
        tmp.replace(CONFIG)


if __name__ == "__main__":
    main()
