"""Isolated Cast worker. Only a deliberate Play command may take a receiver."""
import json
import os
from pathlib import Path
import re
import time
import traceback

import pychromecast

DATA = Path(os.environ.get("PROMIN_DATA", "promin-data"))
DEFAULT = "CC1AD845"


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

    def command(self, action, room):
        if action == "play":
            name = select(room, self.index)
            if not name:
                self.note = "Prepare this scene first"
                return
            self.device.wait(timeout=8)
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
            if self.owned and self.media.status.content_id == self.expected:
                self.media.stop()
        elif self.active and action in ("pause", "resume"):
            self.paused = action == "pause"
            self.transport = action

    def tick(self, room):
        if not self.active:
            return
        t = time.monotonic()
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
    nonce = load("request.json").get("nonce")
    devices = {}
    # Only resume an existing Promin session. Never launch over another app on boot.
    previous = {d["id"]: d for d in load("cast.json").get("devices", []) if d.get("active")}
    while True:
        base = media_base()
        hosts = os.getenv("PROMIN_CAST_HOSTS", "")
        found, browser = pychromecast.get_chromecasts(timeout=4, known_hosts=hosts.split(",") if hosts else None)
        for device in found:
            uid = str(device.uuid)
            if uid not in devices:
                devices[uid] = Output(device, base, 0)
                prior = previous.pop(uid, None)
                if prior and prior.get("file"):
                    out = devices[uid]
                    out.index = prior["output"]
                    out.expected = base + prior["file"]
                    out.paused = prior.get("paused", False)
                    out.active = True
                    out.sent = time.monotonic()
            else:
                device.disconnect()
        try:
            while True:
                if media_base() != base:
                    # Addresses from the previous venue may now refer to
                    # unrelated receivers. Rediscover and require Play.
                    for out in devices.values():
                        out.device.disconnect()
                    devices.clear()
                    previous.clear()
                    break
                room = load("room.json")
                cmd = load("request.json")
                if cmd.get("nonce") != nonce:
                    nonce = cmd.get("nonce")
                    if cmd["action"] == "scan":
                        for uid in list(devices):
                            if not devices[uid].active:
                                devices.pop(uid).device.disconnect()
                        break
                    for uid in cmd.get("devices", []):
                        if uid in devices:
                            out = devices[uid]
                            if cmd["action"] == "play":
                                out.index = cmd.get("output", 0)
                            try:
                                out.command(cmd["action"], room)
                            except Exception as e:
                                out.note = str(e)
                for out in devices.values():
                    try:
                        out.tick(room)
                    except Exception:
                        traceback.print_exc()
                        out.note = "Reconnecting"
                publish("cast.json", {"updated": int(time.time()*1000), "devices": [
                    {"id": uid, "name": out.device.name, "state": out.note, "active": out.active,
                     "output": out.index, "position": out.media.status.current_time,
                     "file": out.expected.removeprefix(base), "paused": out.paused}
                    for uid, out in devices.items()]})
                time.sleep(.6)
        finally:
            browser.stop_discovery()


if __name__ == "__main__":
    main()
