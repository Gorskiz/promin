# Show diagnostics

Open **Perform → Show diagnostics** after the room has saved.

1. Choose an **Emergency scene**. A simple built-in pattern works without media, camera or microphone input. Recheck the selection if you delete or duplicate that scene.
2. Run **Pre-show check** for each output. Review scene bindings, visibility, countdowns, calibration, file availability, saved playback tests and active live receivers. The check covers every scene and all referenced files. It cannot see the physical projection.
3. Open **Loop quality** and use **Check all media** for an existing library. Each new import is checked automatically. A single **Check** retests that asset. Closing the panel stops the batch after the current item.
4. Use **Back up installation** and wait for the browser download to complete.

## Automatic reconnection

**Reconnect stalled Cast sessions** is off by default. When enabled, Promin can retry a live receiver after 15 seconds without healthy playback and again after 30 seconds. It needs a recent worker report and a valid session. The worker checks that Promin still owns the active DashCast app before relaunching. Switching to another app prevents recovery. If the session expires, use **Output** to start live casting again.

## Reading the measurements

Controller FPS counts preview frames over roughly one second. Background tabs can slow down or pause. Live receiver FPS comes from receiver reports. A rate below 15 fps is flagged for review. Recorded Cast playback and other HDMI browsers do not report FPS here.

Images are decoded locally. For clips, the controller samples 96 × 54 RGB frames at the start and end, then 40 ms inside each edge. **Seam** is the mean absolute channel change across the join as a percentage of full scale. **Motion** averages the two nearby changes. **Review cut** means the seam exceeds both 3% and twice the motion. A flash or fast pan can trigger a warning. The samples cannot detect every dropped frame or a delay introduced by a receiver. Watch a full cycle on the target hardware.

## Emergency operation

**Take fallback** cuts to the chosen scene, stops local Auto VJ and the playlist, disarms the timeline and New Year, clears one-time scene schedules, and exits grid, solo and manual mixing. Blackout remains in effect until explicitly released. The selected transition becomes a cut. Other controllers can still send commands. Prepare a recording of the fallback for each output that uses recorded Cast playback.

## Backup and restore

The private controller downloads a single `.promin` file containing the saved project and each referenced upload, poster, Cast copy, grid and scene recording once. Pairing keys, network credentials, receiver state, generated frame caches and unrelated files stay on the original machine. Treat the archive as private. Room labels and original media contents are included without encryption.

On the destination controller choose **Restore installation**, select a trusted archive and confirm. Stop automation before restoring and avoid edits until the page reloads. Scheduled events from the restored room may fire immediately. Restore checks the room, file inventory, lengths, checksum and current revision before publishing the room. The checksum detects accidental corruption. It does not authenticate the sender.

Allow enough free storage for another copy of all referenced media. The server streams transfers, stages restored files under fresh names and keeps older files on disk. The new room uses the destination's pairing and network settings. Limits are 64 GiB of media, 16,384 distinct files and a 4 MiB manifest.

## Verification

Run `cargo build` and `node tests/health.cjs` with Playwright, Chromium and FFmpeg available. Set `CHROME_BIN` or `PROMIN_TEST_BIN` to override executable paths. The test creates a disposable loopback installation with synthetic media and removes it on exit.
