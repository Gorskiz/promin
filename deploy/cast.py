"""Only a deliberate live or clip command may take a receiver."""
import json
import os
from pathlib import Path
import re
import time
import traceback
from urllib.parse import urljoin, urlsplit

import pychromecast
from pychromecast.controllers.dashcast import APP_DASHCAST, DashCastController

DATA = Path(os.environ.get("PROMIN_DATA", "promin-data"))
DEFAULT = "CC1AD845"
HOTSPOT = Path("/run/promin-hotspot/status")


def permanent():
    try:
        return HOTSPOT.read_text() == "permanent"
    except OSError:
        return False


def receiver_base(base, host, sharing):
    if sharing and host and host.startswith("192.168.77."):
        url = urlsplit(base)
        port = f":{url.port}" if url.port else ""
        return url._replace(netloc="192.168.77.1" + port).geturl()
    return base


def disconnect(device):
    # Discovery returns lazy clients. disconnect() also joins the worker,
    # which raises if the receiver has never been played.
    if device.socket_client.is_alive():
        device.disconnect()
    else:
        device.socket_client.disconnect()


def media_base():
    # The server republishes its LAN address when the active link changes.
    # A Chromecast cannot use the controller's private Tailscale address.
    base = (DATA / "url").read_text().rstrip("/").rsplit("/", 1)[0]
    return base + "/m/" + (DATA / "keys").read_text().split()[1] + "/"


def load(name):
    try:
        return json.loads((DATA / name).read_text())
    except FileNotFoundError:
        return {}


def publish(name, value):
    tmp = DATA / (name + ".tmp")
    tmp.write_text(json.dumps(value))
    tmp.replace(DATA / name)


def select(room, index):
    if room.get("black"):
        return "black.mp4"
    scenes = room.get("scenes", [])
    if not scenes:
        return None
    scene = scenes[room["active"]]
    files = room.get("grids") if room.get("grid") else scene.get("renders")
    name = files.get(str(index)) if isinstance(files, dict) else None
    if isinstance(name, str) and re.fullmatch(r"[0-9]+[.]mp4", name) and (DATA / "media" / name).is_file():
        return name
    return None


class Output:
    def __init__(self, device, base, index):
        self.device = device
        self.base = base
        self.index = index
        self.active = False
        self.paused = False
        self.expected = ""
        self.sent = self.poll = self.retries = 0
        self.note = "Available"
        self.owned = False
        self.pending = None
        self.transport = None
        self.live = False
        self.dash = None
        self.session = None

    @property
    def media(self):
        return self.device.media_controller

    def play(self, name):
        self.expected = self.base + name
        self.sent = time.monotonic()
        self.owned = False
        self.note = "Loading"
        # A plain LOAD followed by QUEUE_UPDATE still ends the session on
        # older receivers. Give the receiver a repeating queue up front.
        media = {"contentId": self.expected, "contentType": "video/mp4",
                 "streamType": "BUFFERED", "metadata": {"metadataType": 0, "title": "Promin"}}
        self.media.send_message({
            "type": "QUEUE_LOAD", "repeatMode": "REPEAT_ALL", "startIndex": 0,
            "items": [{"media": media, "autoplay": True, "preloadTime": 2}],
        }, inc_session_id=True)

    def command(self, action, room, session=None):
        if action == "live":
            if not session:
                self.note = "Missing live session"
                return
            self.device.wait(timeout=8)
            if not self.dash:
                self.dash = DashCastController()
                self.device.register_handler(self.dash)
            # Force navigation leaves the launcher behind. Relaunch it
            # before sending another URL to an already running live page.
            if self.device.app_id == APP_DASHCAST:
                self.device.quit_app()
            self.pending = self.transport = None
            self.paused = self.owned = False
            self.expected = ""
            self.sent = time.monotonic()
            self.note = "Starting live output"
            self.dash.load_url(urljoin(self.base, "/live/" + session + "/"), force=True)
            self.live = self.active = True
            self.session = session
        elif action == "play":
            name = select(room, self.index)
            if not name:
                self.note = "Prepare this scene first"
                return
            self.device.wait(timeout=8)
            self.live = False
            self.active = True
            self.paused = False
            self.transport = None
            self.retries = 0
            self.pending = None
            # Other Cast apps can accept media commands meant for the default
            # receiver. Only an explicit Play may replace the foreground app.
            if self.device.app_id != DEFAULT:
                self.owned = False
                self.expected = ""
                self.pending = name
                self.sent = time.monotonic()
                self.note = "Opening receiver"
                self.device.socket_client.receiver_controller.launch_app(DEFAULT)
                return
            self.play(name)
        elif action == "release":
            self.pending = None
            self.active = False
            self.note = "Released"
            if self.live:
                self.live = False
                if self.device.app_id == APP_DASHCAST:
                    self.device.quit_app()
            elif self.owned and self.media.status.content_id == self.expected:
                self.media.stop()
        elif self.active and not self.live and action in ("pause", "resume"):
            self.paused = action == "pause"
            self.transport = action

    def recover(self, room, key):
        if (key and self.session == key and self.active and self.live and self.owned
                and self.device.app_id == APP_DASHCAST and room.get("recoverCast")):
            self.command("live", room, key)

    def tick(self, room):
        if not self.active:
            return
        t = time.monotonic()
        if self.live:
            if self.device.app_id == APP_DASHCAST:
                self.owned = True
                self.note = "Waiting for live frames"
            elif (self.owned and self.device.app_id) or t - self.sent > 25:
                self.active = self.live = False
                self.note = "Live output ended"
            return
        if self.pending:
            if t - self.sent > 25:
                self.active = False
                self.pending = None
                self.note = "Receiver did not switch apps"
            elif self.device.app_id == DEFAULT:
                name = self.pending
                self.pending = None
                self.play(name)
            return
        status = self.media.status
        if self.device.app_id is None:
            self.note = "Reconnecting"
            return
        if self.device.app_id != DEFAULT:
            if self.owned or t - self.sent > 18:
                self.active = False
                self.note = "Receiver changed or disconnected"
            return
        if t - self.poll > 3:
            self.media.update_status()
            self.poll = t
        if status.content_id == self.expected and status.player_state in ("PLAYING", "PAUSED", "BUFFERING"):
            self.owned = True
            self.retries = 0
            self.note = status.player_state.title()
            if self.transport and status.player_state != "BUFFERING":
                if self.transport == "pause" and status.player_state == "PLAYING":
                    self.media.pause()
                elif self.transport == "resume" and status.player_state == "PAUSED":
                    self.media.play()
                self.transport = None
        elif self.owned and status.content_id and status.content_id != self.expected:
            self.active = False
            self.note = "Another source took over"
            return
        elif self.owned and status.idle_reason == "FINISHED" and (not self.paused or self.transport):
            self.play(self.expected.removeprefix(self.base))
            return
        elif t - self.sent > 18:
            if not self.paused and self.retries < 2 and not status.content_id:
                self.retries += 1
                self.play(self.expected.removeprefix(self.base))
            else:
                self.active = False
                self.note = "Playback stopped"
            return
        if not self.owned:
            return
        name = select(room, self.index)
        if not name:
            self.note = "Holding previous clip · prepare scene"
        elif self.base + name != self.expected and (not self.paused or room.get("black")):
            self.paused = False
            self.transport = None
            self.play(name)


def main():
    recovered = load("recover.json").get("at")
    nonce = load("request.json").get("nonce")
    devices = {}
    # Only resume an existing Promin session. Never launch over another app on boot.
    previous = {d["id"]: d for d in load("cast.json").get("devices", []) if d.get("active")}
    while True:
        base = media_base()
        sharing = permanent()
        hosts = os.getenv("PROMIN_CAST_HOSTS", "")
        found, browser = pychromecast.get_chromecasts(timeout=4, known_hosts=hosts.split(",") if hosts else None)
        for device in found:
            uid = str(device.uuid)
            if uid not in devices:
                devices[uid] = Output(device, receiver_base(base, device.cast_info.host, sharing), 0)
                prior = previous.pop(uid, None)
                if prior and (prior.get("file") or prior.get("live")):
                    out = devices[uid]
                    device.start()
                    out.index = prior["output"]
                    out.live = prior.get("live", False)
                    out.session = load("request.json").get("sessions", {}).get(uid)
                    out.expected = "" if out.live else out.base + prior["file"]
                    out.paused = prior.get("paused", False)
                    out.active = True
                    out.sent = time.monotonic()
            else:
                disconnect(device)
        try:
            while True:
                current = media_base()
                enabled = permanent()
                if current != base or enabled != sharing:
                    # Keep an active local show through an uplink change.
                    for uid, out in list(devices.items()):
                        if not out.active or receiver_base(current, out.device.cast_info.host, enabled) != out.base:
                            disconnect(devices.pop(uid).device)
                    previous.clear()
                    break
                # Discovery stays live after the initial scan. A receiver may
                # boot well after the board or join its hotspot mid-session.
                for info in list(browser.devices.values()):
                    uid = str(info.uuid)
                    if not info.services or not info.host:
                        continue
                    old = devices.get(uid)
                    if old and old.device.cast_info.host == info.host:
                        continue
                    try:
                        device = pychromecast.get_chromecast_from_cast_info(info, browser.zc, timeout=4)
                    except pychromecast.ChromecastConnectionError:
                        continue
                    if old:
                        disconnect(old.device)
                    devices[uid] = Output(device, receiver_base(base, info.host, sharing), 0)
                room = load("room.json")
                cmd = load("request.json")
                if cmd.get("nonce") != nonce:
                    nonce = cmd.get("nonce")
                    if cmd["action"] == "scan":
                        for uid in list(devices):
                            if not devices[uid].active:
                                disconnect(devices.pop(uid).device)
                        break
                    for uid in cmd.get("devices", []):
                        if uid in devices:
                            out = devices[uid]
                            if cmd["action"] in ("play", "live"):
                                out.index = cmd.get("output", 0)
                            try:
                                out.command(cmd["action"], room, cmd.get("sessions", {}).get(uid))
                            except Exception as e:
                                out.note = str(e)
                retry = load("recover.json") if room.get("recoverCast") else {}
                fresh = retry.get("at") != recovered and abs(time.time()*1000 - retry.get("at", 0)) < 4000
                recovered = retry.get("at")
                for uid, out in devices.items():
                    try:
                        out.tick(room)
                        if fresh:
                            out.recover(room, retry.get("targets", {}).get(uid))
                    except Exception:
                        traceback.print_exc()
                        out.note = "Reconnecting"
                publish("cast.json", {"updated": int(time.time()*1000), "devices": [
                    {"id": uid, "name": out.device.name, "state": out.note, "active": out.active,
                     "recoverable": out.owned and out.device.app_id == APP_DASHCAST,
                     "live": out.live, "host": out.device.cast_info.host,
                     "output": out.index, "position": out.media.status.current_time,
                     "file": out.expected.removeprefix(out.base), "paused": out.paused,
                     "hotspot": sharing and (out.device.cast_info.host or "").startswith("192.168.77.")}
                    for uid, out in devices.items()]})
                time.sleep(.6)
        finally:
            browser.stop_discovery()


if __name__ == "__main__":
    main()
