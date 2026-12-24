"""Local-only setup page on the AP listener passed in by hotspot.py."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import socket

PAGE = Path(__file__).with_name("setup.html").read_bytes()
HOST = "192.168.77.1"


def radio(data):
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(45)
        client.connect("/run/promin-wifi.sock")
        client.sendall(json.dumps(data).encode() + b"\n")
        client.shutdown(socket.SHUT_WR)
        with client.makefile("rb") as stream:
            result = json.loads(stream.readline(262144))
    public = {key: result[key] for key in ("error", "nearby", "connected", "address") if key in result}
    if Path("/run/promin-hotspot/sharing").exists():
        public["permanent"] = True
    return public


class Handler(BaseHTTPRequestHandler):
    timeout = 8

    def log_message(self, *_):
        pass

    def reply(self, status, body=b"", mime="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'none'; connect-src 'self'; "
                         "style-src 'unsafe-inline'; script-src 'unsafe-inline'; "
                         "frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/" and self.headers.get("Host") == HOST:
            self.reply(200, PAGE, "text/html; charset=utf-8")
        else:
            self.reply(404)

    def do_POST(self):
        if (self.path != "/network" or self.headers.get("Host") != HOST
                or self.headers.get("Origin") != "http://" + HOST
                or self.headers.get("Content-Type") != "application/json"
                or self.headers.get("Transfer-Encoding")):
            return self.reply(403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 2048:
                return self.reply(413)
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict) or data.get("action") not in ("scan", "join"):
                return self.reply(403)
        except (ValueError, RecursionError):
            return self.reply(400)
        try:
            result = radio(data)
        except (OSError, ValueError):
            return self.reply(503)
        self.reply(200, json.dumps(result).encode())


if __name__ == "__main__":
    with ThreadingHTTPServer((HOST, 80), Handler, bind_and_activate=False) as server:
        server.socket.close()
        server.socket = socket.socket(fileno=0)
        server.serve_forever()
