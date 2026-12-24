# Promin

Promin maps video, still images and animated patterns onto physical surfaces. Edit the room from a phone or laptop and run prepared scenes from an ARM64 Linux board. The Rust service stores the layout, schedules cues and serves media. A browser renders the live view with WebGL. An optional Python worker controls Chromecast receivers.

## Try it locally

Install stable Rust with edition 2024 support, FFmpeg with libx264, and a WebGL browser. Run `cargo run --locked` and open the private address printed by Promin. Use `cargo run --locked -- 192.168.1.20` with your computer's own LAN address for phone access. Click the room name for a pairing QR code. The default port is 8787.

Anyone with the studio URL can control the show and upload files. Use a trusted network. LAN HTTP offers no protection against interception. Do not expose the service to the internet. Store the URL like a password. Receivers get a separate read-only media path. To revoke links, stop the services, move the keys file out of the data directory and restart. Re-pair the controllers.

## First show

1. **Map.** Turn on Grid. Drag the numbered corners, use the arrow buttons to nudge by one output pixel, or hold Shift with keyboard arrows for ten. Drag inside to move. Snap aligns with adjacent corners. Lock finished surfaces. Use Move room to translate unlocked surfaces in the selected group. Leave the group blank to move all unlocked surfaces.
2. **Shape.** Add a surface or duplicate an existing one. Draw a mask with three or more taps, then choose Done. Curve rounds the contour. Cut out reverses the mask. The mesh controls bend the center. Realign room applies one four-corner correction to every scene, including locked surfaces. The optional cropped guide photo stays in the browser.
3. **Create.** Disable Grid. Select a source for each surface, adjust crop, speed and blending, then duplicate the scene to make another look. Import browser-compatible MP4, WebM, PNG, JPEG or WebP files. MOV uses FFmpeg conversion. Media playback is silent. A TouchDesigner export works like any other clip.
4. **Perform.** Use Go, Previous, Blackout or Restore. The playlist advances on the server even after the browser closes. Each scene also accepts a one-time local start time. Schedule changes require accurate system clocks. Reload after a save conflict. Export the local layout first if needed.
5. **Output.** Choose the projector number. A surface assigned to zero appears on every output. Assign other surfaces to individual outputs and use edge fades where images overlap.

### Live browser output

Open the HDMI window, move it to the projector and click for fullscreen. The window follows saved edits. Keep it running for live countdowns, responsive effects and immediate scene changes. Multiple outputs use server time but are not frame-locked. Local microphone analysis requires localhost or HTTPS and applies only in the browser that captured it. Use OSC for remote levels.

### Standalone Cast

Install the worker as described in the [board guide](docs/board.md). In Chrome or Edge, select Output and prepare a clip or all scenes. Stay on the tab while recording. Promin captures the browser canvas, then FFmpeg makes silent 1280 × 720 H.264 files at 30 fps. Grid mode prepares a separate short test clip. Choose a receiver and press Cast only when ready to replace its current app.

A checkmark means a scene has a prepared clip for that output. Rebuild after geometry or creative changes. Unprepared scenes hold the previous clip. Live input and countdowns are frozen into recorded loops. Blackout loads black video and can lag. Switching scenes can buffer. Test a full cycle on your receiver before a show. The worker requests repeat and reloads finished media when necessary. It does not guarantee gapless loops, synchronized receivers or autonomous recovery after a complete power loss.

## Storage and testing

The default data directory is `promin-data`. Override it with `PROMIN_DATA` and the port with `PROMIN_PORT`. Layout exports reference local media. Back up the whole directory privately for migration. Renders are immutable and accumulate until an operator archives unused files. Allow sufficient space for both uploads and transcodes. Uploads are capped at 1 GiB each.

- Run `cargo test` and `cargo clippy --all-targets -- -D warnings`.
- With PyChromecast 14.1.1 installed, run `python -m unittest discover -s tests`.
- For the browser test, install Playwright and Chromium. Start a disposable localhost server with an empty data directory. Set `PROMIN_TEST_URL` to its full printed URL and run `node tests/studio.cjs`. Optionally set `CHROME_BIN` to a Chromium executable. The test edits the room and renders media.

[Product research](docs/projection-mapping-research.md) describes design references and proposed work. [MIT license](LICENSE).
