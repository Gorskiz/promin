"""Add a rendered pack to Imports on the local Promin server without changing scenes."""
import argparse
import json
from pathlib import Path
import re
import urllib.request

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("pack", type=Path)
parser.add_argument("--data", type=Path, default=Path("promin-data"))
parser.add_argument("--port", type=int, default=8787)
args = parser.parse_args()
key = (args.data / "keys").read_text().split()[0]
base = f"http://127.0.0.1:{args.port}/{key}/"


def request(route, data=None):
    req = urllib.request.Request(base + route, data=data)
    if route == "state" and data:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=60) as response:
        return json.load(response)


titles = json.loads((args.pack / "catalog.json").read_text())
for title in titles:
    if not re.fullmatch(r"[A-Za-z0-9 ]+ - [A-Za-z0-9 ]+", title):
        raise ValueError("Unexpected clip title")
    for ext in (".jpg", ".mp4"):
        if not (args.pack / (title + ext)).stat().st_size:
            raise ValueError(f"Empty file for {title}")

# Use the server's revision check. A simultaneous controller edit must win.
project = request("state")["project"]
existing = {a["name"] for a in project["assets"]}
added = 0
for title in titles:
    if title in existing:
        continue
    file = request("upload/mp4", (args.pack / (title + ".mp4")).read_bytes())
    poster = request("upload/jpg", (args.pack / (title + ".jpg")).read_bytes())
    project["assets"].append(dict(name=title, file=file, poster=poster, tides=True))
    existing.add(title)
    added += 1
if added:
    request("state", json.dumps(project).encode())
print(f"Added {added} loops to Imports")
