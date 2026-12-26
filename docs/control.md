# External control

All four integrations are off by default. MIDI runs in the controller tab. For UDP tools, set only the environment variables you need on the Promin server and restart it. Removing the variables and restarting closes those sockets. OSC is unauthenticated. Keep it on loopback or restrict the port to the show computer on an isolated LAN.

## Learn a MIDI controller

Open **Perform → MIDI and lighting** on HTTPS or localhost in a Web MIDI browser. Choose **Enable MIDI**, grant access, select a target and press **Learn MIDI**. Move a knob or press a key once to bind it. The learning event is consumed. Release the key and press it again to perform.

- Device ID, channel, message kind and number identify each binding. **Remove** clears one. Learning the same input replaces it. Mappings live in this browser's local storage for this origin. MIDI access must be enabled again after reload.
- Notes and absolute CCs control brightness, saturation, tempo, crossfader, selected layer speed or opacity and existing rack slots. Continuous targets use velocity or CC value over the full slider range. Scene and FX slots follow their current positions after reordering.
- Next, previous, scene and blackout trigger on note-on or CC crossing 64 upwards. Hold an effect until note-off, zero velocity or CC below 64. **Disable MIDI** releases held effects and disconnects inputs. No SysEx or MIDI output is used.

## TouchDesigner and OSC timecode

For a local sender set `PROMIN_CONTROL_OSC=127.0.0.1:9001`. Keep legacy `PROMIN_OSC` on a different port. In TouchDesigner, use an OSC Out CHOP with the matching destination and channel paths, or send from an OSC Out DAT, e.g. `op('oscout1').sendOSC('/promin/layer/1/opacity', [0.6])`.

Send UDP OSC messages or immediate bundles up to 2048 bytes. Bundle timetags are ignored. Numbers can be integer, float or double. Indexing starts at 1.

| Address | Argument |
| --- | --- |
| `/promin/scene` | Scene number, sent once per trigger. Restarts the scene. |
| `/promin/blackout` | 1 for black, 0 to restore |
| `/promin/bpm` | Saved tempo, 30–240 |
| `/promin/level` | Transient level, 0–1 |
| `/promin/brightness`, `/promin/saturation` | 0–3 and 0–2 respectively |
| `/promin/mix` | Crossfader 0–1 toward the cued or following scene. Zero releases. |
| `/promin/fx/1/amount` | Existing rack slot amount, 0–1 |
| `/promin/pad` | Exact effect string such as `Bloom` or `RGB split`. Send an empty string to release. |
| `/promin/layer/1/rgb` | Three 0–1 floats for the active scene's first surface ink |
| `/promin/layer/1/opacity`, `/speed`, `/react` | Use the same layer prefix for each. Ranges are 0–1, 0.25–4 and off/on. |
| `/promin/layer/1/zoom`, `/panX`, `/panY` | Zoom 1–5, each pan −0.5 to 0.5 |
| `/promin/timecode` | Running show position in seconds, 0–86400, including fractions |

Assign **OSC timecode cue** on each scene, starting with a cue at 0. For example, cues at 0 and 10 plus a packet at 12.5 put the second scene 2.5 seconds into playback. Send position at 5–10 Hz. The latest due cue wins, including backwards seeks. With no due cue Promin seeks the current scene. Clearing the field removes the cue. Promin disables the simple playlist and free-runs between packets or after signal loss. Corrections within 50 ms are ignored. Disarm competing scheduled cues and Auto VJ first. This follows a running transport without frame lock or pause messages.

Except for level, changes go through normal room revisions. Send changed values in bundles at up to 25 Hz. Avoid concurrent edits while streaming to prevent revision conflicts.

## Ableton Link

Set `PROMIN_LINK_PORT=9002` on Promin. On the **same host**, run the optional [aalink](https://pypi.org/project/aalink/) follower in a virtual environment, or run `uv run --no-project --with aalink==0.2.3 python deploy/control_link.py --port 9002`.

```sh
python -m pip install aalink==0.2.3
python deploy/control_link.py --port 9002
```

Enable Link on a peer on the same LAN. The Python process joins the Link network and sends tempo and beat position only to the loopback listener at 10 Hz while a peer is present. Enable beat sync and audio reactivity on the target layer. Link follows tempo and beat phase, without controlling the peer's transport or writing the room BPM. The meter accepts 30–240 BPM rounded to whole beats per minute. Link takes priority for timing while microphone levels and frequency bands continue to drive visuals. Choose either microphone or OSC for levels. The clock expires after 600 ms without updates. Ctrl+C stops the bridge.

## DMX output over Art-Net

Set `PROMIN_ARTNET_OUT=127.0.0.1:6454` for a local ArtDmx monitor and optionally `PROMIN_ARTNET_UNIVERSE=0` (15-bit Port-Address, 0–32767). This sends eight DMX slots to one IPv4 destination at 20 Hz. Configure a dedicated universe and verify the patch with a monitor before connecting fixtures. No discovery, input or fixture-specific profiles. Other slots and signal-loss behavior depend on the receiving node.

| Slot | Value |
| --- | --- |
| 1–3 | RGB multiplied by dimmer, taken from the first surface ink or **Set DMX scene color** |
| 4 | Master brightness times first-layer opacity or the scene DMX dimmer, each capped at 100% |
| 5 | Live audio level |
| 6 | Raw scene number, starting at 1 |
| 7–8 | First two saved rack amounts |

Blackout sends zero on all eight slots. The sender reads committed scene settings, independent of preview frames. A recorded video or a procedural animation does not supply pixel colors. Stopping Promin stops transmission. Configure the node's loss behavior separately. See the [Art-Net specification](https://art-net.org.uk/downloads/art-net.pdf) for ArtDmx fields.

## Local checks

Run `cargo test control`, `node tests/control.mjs`, then `cargo build` and `python -B tests/control.py` from the checkout. The smoke test starts a disposable room with loopback sockets, simulates a Link peer and captures ArtDmx locally. It does not start Link discovery or use hardware.
