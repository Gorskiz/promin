"""Local controls smoke test. Only sends UDP to sockets on 127.0.0.1."""
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
from urllib.request import build_opener, ProxyHandler, Request
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "deploy"))
from control_link import sample

LOCAL = "127.0.0.1"


def unused(kind):
    with socket.socket(socket.AF_INET, kind) as sock:
        sock.bind((LOCAL, 0))
        return sock.getsockname()[1]


def osc(path, *values):
    def padded(text):
        raw = text.encode() + b"\0"
        return raw + bytes(-len(raw) % 4)
    return (padded("/promin/" + path) + padded("," + "f" * len(values))
            + struct.pack(">" + "f" * len(values), *values))


def bundle(*messages):
    return b"#bundle\0" + struct.pack(">Q", 1) + b"".join(
        struct.pack(">I", len(m)) + m for m in messages)


def check(folder, sink, sender):
    peer = SimpleNamespace(tempo=120, beat=72.25, num_peers=1)
    with patch("control_link.time.time", return_value=100.0):
        assert json.loads(sample(peer)) == [120, 99875]
    assert sample(SimpleNamespace(tempo=120, num_peers=0)) is None
    room = dict(version=1, rev=0, active=0, assets=[], start=0,
                surfaces=[dict(id="wall", points=[[0, 0], [1, 0], [1, 1], [0, 1]])],
                scenes=[dict(timecode=t, layers=dict(wall=dict(source="Solid", color="#0088ff")))
                        for t in (0, 10)], fx=[dict(type="Bloom", amount=0)])
    (folder / "room.json").write_text(json.dumps(room))
    osc_port = unused(socket.SOCK_DGRAM)
    link_port = unused(socket.SOCK_DGRAM)
    while link_port == osc_port:
        link_port = unused(socket.SOCK_DGRAM)
    env = {k: v for k, v in os.environ.items() if not k.startswith("PROMIN_")}
    env.update(PROMIN_PORT=str(unused(socket.SOCK_STREAM)), PROMIN_DATA=str(folder),
               PROMIN_CONTROL_OSC=f"{LOCAL}:{osc_port}", PROMIN_LINK_PORT=str(link_port),
               PROMIN_ARTNET_OUT=f"{LOCAL}:{sink.getsockname()[1]}", PROMIN_ARTNET_UNIVERSE="258")
    binary = sys.argv[1] if len(sys.argv) > 1 else "target/debug/promin"
    process = subprocess.Popen([binary, LOCAL], env=env, stdout=subprocess.DEVNULL)
    try:
        def wait(condition):
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                assert process.poll() is None
                if condition():
                    return
                time.sleep(.02)
            raise AssertionError("Timed out waiting for " + condition.__name__)

        wait((folder / "url").exists)
        url = (folder / "url").read_text()
        assert url.startswith("http://127.0.0.1:")
        http = build_opener(ProxyHandler({}))

        def state():
            with http.open(url + "state", timeout=2) as response:
                return json.load(response)

        def frame():
            data, source = sink.recvfrom(100)
            assert source[0] == LOCAL
            assert data[:12] == b"Art-Net\0\x00\x50\x00\x0e"
            assert data[12] and data[14:18] == bytes([2, 1, 0, 8])
            return data[18:]

        assert frame() == bytes([0, 136, 255, 255, 0, 1, 0, 0])
        sender.sendto(bundle(osc("timecode", 12.5), osc("layer/1/rgb", 1, .5, 0),
                             osc("fx/1/amount", .75)), (LOCAL, osc_port))
        wait(lambda: state()["project"]["active"] == 1)
        result = state()
        assert 2400 <= result["now"] - result["project"]["start"] <= 3500
        assert result["project"]["rev"] == 1
        wait(lambda: frame() == bytes([255, 128, 0, 255, 0, 2, 191, 0]))
        sender.sendto(sample(peer), (LOCAL, link_port))
        wait(lambda: state()["tempo"] == 120)
        mic = {"tempo": 99, "beatAt": int(time.time()*1000), "level": .75, "bands": {"high": .5}}
        with http.open(Request(url + "preview", data=json.dumps(mic).encode(),
                               headers={"Content-Type": "application/json"}), timeout=2) as response:
            assert response.status == 200
        mixed = state()
        assert mixed["linked"] and mixed["tempo"] == 120
        assert mixed["level"] == .75 and mixed["bands"]["high"] == .5
        wait(lambda: state()["tempo"] == 0)
        wait(lambda: state()["bands"] is None)
        assert state()["project"]["rev"] == 1
        sender.sendto(osc("blackout", 1), (LOCAL, osc_port))
        wait(lambda: frame() == bytes(8))
        print("Loopback OSC, timecode, Link, ArtDmx and blackout passed")
    finally:
        process.terminate()
        process.wait(timeout=5)


if __name__ == "__main__":
    with (tempfile.TemporaryDirectory() as folder,
          socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sink,
          socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sender):
        sink.bind((LOCAL, 0))
        sink.settimeout(5)
        check(Path(folder), sink, sender)
