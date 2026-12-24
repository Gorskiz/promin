"""Single-purpose wpa_supplicant client for Armbian's wlan0.

systemd accepts a local stream from Promin. The helper has access only to
this interface's control socket. Never log commands, credentials or SSIDs.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import sys
import time

CONTROL = "/run/promin-wpa/wlan0"
CARD = Path("/etc/promin-hotspot-card.json")
TEST = Path("/run/promin-radio/test-hotspot")
PERMANENT = Path("/var/lib/promin-radio/permanent")
HOTSPOT_STATUS = Path("/run/promin-hotspot/status")


def mode_status():
    try:
        state = HOTSPOT_STATUS.read_text()
    except FileNotFoundError:
        state = "unavailable"
    return dict(mode="travel" if PERMANENT.exists() else "home", state=state)


def set_mode(mode):
    if mode not in ("home", "travel"):
        raise WifiError("Choose Home or Travel.")
    TEST.unlink(missing_ok=True)
    if mode == "travel":
        PERMANENT.touch()
    else:
        PERMANENT.unlink(missing_ok=True)


def hotspot(action, data=None):
    if not CARD.exists():
        raise WifiError("Offline setup is not installed on this board.")
    if action == "mode":
        if data and "mode" in data:
            set_mode(data["mode"])
        return mode_status()
    if action == "start-hotspot":
        TEST.touch()
    elif action == "stop-hotspot":
        TEST.unlink(missing_ok=True)
    elif action in ("permanent-hotspot", "automatic-hotspot"):
        # Keep existing controllers working during an upgrade.
        set_mode("travel" if action == "permanent-hotspot" else "home")
    card = json.loads(CARD.read_text())
    card.update(mode_status())
    card["permanent"] = card["mode"] == "travel"
    return card


class WifiError(Exception):
    pass


def decode_ssid(value):
    # wpa_supplicant's printf_encode uses backslash escapes for non-ASCII bytes.
    def unescape(match):
        seq = match.group(1)
        if seq.startswith(b"x"):
            return bytes.fromhex(seq[1:].decode())
        return seq

    return re.sub(rb'\\(x[0-9a-fA-F]{2}|["\\])', unescape, value.encode()).decode("utf8", "replace")


def ssid_of(data):
    name = data.get("ssid")
    if not isinstance(name, str) or not name.isprintable() or not 1 <= len(name.encode()) <= 32:
        raise WifiError("Use a network name between 1 and 32 bytes.")
    return name


def scan_rows(raw):
    by_name = {}
    for line in raw.splitlines()[1:]:
        parts = line.split("\t", 4)
        if len(parts) != 5 or not parts[4]:
            continue
        _, freq, dbm, flags, escaped = parts
        name = decode_ssid(escaped)
        if "PSK" in flags:
            kind = "Personal"
        elif any(k in flags for k in ("WPA", "RSN", "WEP", "OWE", "SAE", "EAP")):
            kind = "Unsupported"
        else:
            kind = "Open"
        if not freq.isdecimal() or not dbm.lstrip("-").isdecimal():
            continue
        row = dict(ssid=name, signal=int(dbm), band="5 GHz" if int(freq) >= 4900 else "2.4 GHz", kind=kind)
        if name not in by_name or row["signal"] > by_name[name]["signal"]:
            by_name[name] = row
    return sorted(by_name.values(), key=lambda row: -row["signal"])


class Station:
    def __init__(self, client):
        self.client = client

    def send(self, line):
        self.client.send(line.encode())
        reply = self.client.recv(65536).decode("utf8", "replace").rstrip("\n")
        if reply.startswith(("FAIL", "UNKNOWN COMMAND")):
            raise WifiError("Wi-Fi adapter busy. Try again shortly.")
        if line.split(" ", 1)[0] in ("ADD_NETWORK", "SELECT_NETWORK", "REMOVE_NETWORK"):
            self.changed = True
        if line == "SAVE_CONFIG":
            self.changed = False
        return reply

    def profiles(self):
        saved = {}
        for line in self.send("LIST_NETWORKS").splitlines()[1:]:
            fields = line.split("\t")
            if len(fields) == 4 and fields[0].isdecimal():
                saved[fields[0]] = decode_ssid(fields[1])
        return saved

    def status(self):
        return dict(line.split("=", 1) for line in self.send("STATUS").splitlines() if "=" in line)

    def add(self, name, data):
        secret = data.get("password", "")
        if data.get("kind") == "Personal":
            if not isinstance(secret, str) or not 8 <= len(secret.encode()) <= 63 or not secret.isprintable():
                raise WifiError("Use a personal Wi-Fi password of 8–63 bytes.")
            # Standard WPA2 passphrase conversion keeps cleartext out of
            # process arguments and the supplicant's persisted profile.
            psk = hashlib.pbkdf2_hmac("sha1", secret.encode(), name.encode(), 4096, 32).hex()
        elif data.get("kind") == "Open" and not secret:
            psk = None
        else:
            raise WifiError("Choose WPA2 Personal or an open network.")
        ident = self.send("ADD_NETWORK")
        if not ident.isdecimal():
            raise WifiError("Unable to create Wi-Fi profile.")
        prefix = "SET_NETWORK " + ident + " "
        self.send(prefix + "ssid " + name.encode().hex())
        self.send(prefix + "scan_ssid 1")
        if psk:
            self.send(prefix + "key_mgmt WPA-PSK")
            self.send(prefix + "psk " + psk)
        else:
            self.send(prefix + "key_mgmt NONE")
        return ident

    def apply(self, data):
        action = data.get("action")
        if action in ("mode", "card", "start-hotspot", "stop-hotspot", "permanent-hotspot", "automatic-hotspot"):
            return hotspot(action, data)
        if action == "scan":
            self.send("SCAN")
            time.sleep(3)
            if len(self.send("SCAN_RESULTS").splitlines()) < 2:
                time.sleep(4)
        elif action != "status":
            name = ssid_of(data)
            saved = self.profiles()
            old = next((i for i, n in saved.items() if n == name), None)
            current = self.status().get("id")
            if action == "forget":
                if old is None:
                    raise WifiError("Network is no longer saved.")
                if current == old:
                    raise WifiError("Switch to a different Wi-Fi network before forgetting this one.")
                self.send("REMOVE_NETWORK " + old)
                self.send("SAVE_CONFIG")
            elif action in ("join", "save", "use"):
                if action == "use" and old is None:
                    raise WifiError("Network is no longer saved.")
                if old is not None and old == current and action == "save":
                    raise WifiError("Use Connect to replace the active network.")
                ident = old if action == "use" else self.add(name, data)
                if action != "save":
                    self.send("SELECT_NETWORK " + ident)
                    for _ in range(30):
                        time.sleep(1)
                        status = self.status()
                        if (status.get("wpa_state") == "COMPLETED" and status.get("id") == ident
                                and status.get("ip_address")):
                            break
                    else:
                        raise WifiError("No connection after 30 seconds. Restored previous profiles.")
                if old is not None and old != ident:
                    self.send("REMOVE_NETWORK " + old)
                self.send("ENABLE_NETWORK all")
                self.send("SAVE_CONFIG")
            else:
                raise WifiError("Unknown Wi-Fi command.")
        status = self.status()
        return dict(hotspot=CARD.exists(), **mode_status(), saved=list(self.profiles().values()), nearby=scan_rows(self.send("SCAN_RESULTS")),
                    connected=decode_ssid(status["ssid"]) if status.get("wpa_state") == "COMPLETED" else None,
                    address=status.get("ip_address"))

    def handle(self, data):
        self.changed = False
        try:
            return self.apply(data)
        except (WifiError, OSError):
            if self.changed:
                self.send("RECONFIGURE")
            raise


def main():
    # One request per accepted connection. Serialize switches, including
    # the association check, independently of the submitting browser.
    import fcntl
    directory = Path("/run/promin-radio")
    local = directory / str(os.getpid())
    try:
        with (directory / "busy").open("w") as lock, socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as client:
            data = json.loads(sys.stdin.buffer.readline(2049))
            if not isinstance(data, dict):
                raise WifiError("Invalid request.")
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            client.bind(str(local))
            client.settimeout(4)
            client.connect(CONTROL)
            result = Station(client).handle(data)
    except WifiError as error:
        result = dict(error=str(error))
    except BlockingIOError:
        result = dict(error="Another Wi-Fi operation is in progress.")
    except (OSError, ValueError):
        result = dict(error="Wi-Fi adapter unavailable. Check the board.")
    finally:
        local.unlink(missing_ok=True)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
