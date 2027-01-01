# Promin

Promin maps video, still images and animated patterns onto physical surfaces. Edit the room from a phone or laptop while a Chromecast or HDMI browser draws the show in WebGL. The Rust service stores the layout, schedules cues and serves media. An optional Python worker controls Chromecast receivers.

## Try it locally

Install stable Rust with edition 2024 support, FFmpeg with libx264, and a WebGL browser. Run `cargo run --locked` and open the private address printed by Promin. Use `cargo run --locked -- 192.168.1.20` with your computer's own LAN address for phone access. Click the room name for a pairing QR code. The default port is 8787.

Anyone with the studio URL can control the show and upload files. Use a trusted network. LAN HTTP offers no protection against interception. Do not expose the service to the internet. Store the URL like a password. Receivers get a separate read-only media path. To revoke links, stop the services, move the keys file out of the data directory and restart. Re-pair the controllers.

## First show

1. **Map.** Turn on Grid. Drag the numbered corners, use the arrow buttons to nudge by one output pixel, or hold Shift with keyboard arrows for ten. Drag inside to move. Snap aligns with adjacent corners. Lock finished surfaces. Use Move room to translate unlocked surfaces in the selected group. Leave the group blank to move all unlocked surfaces.
2. **Shape.** Add a surface or duplicate an existing one. Draw a mask with three or more taps, then choose Done. Curve rounds the contour. Cut out reverses the mask. The mesh controls bend the center. Realign room applies one four-corner correction to every scene, including locked surfaces. The optional cropped guide photo stays in the browser.
3. **Create.** Disable Grid. Select a source for each surface, adjust crop, speed and blending, then duplicate the scene to make another look. Import browser-compatible MP4, WebM, PNG, JPEG or WebP files. MOV uses FFmpeg conversion. Media playback is silent. A TouchDesigner export works like any other clip.
4. **Perform.** Use Go, Previous, Blackout or Restore. The playlist advances on the server even after the browser closes. Each scene also accepts a one-time local start time. Schedule changes require accurate system clocks. Reload after a save conflict. Export the local layout first if needed.
5. **Output.** Choose the projector number. A surface assigned to zero appears on every output. Assign other surfaces to individual outputs and use edge fades where images overlap.

### Live show controls

- **Perform** opens the [live decks and Auto VJ](docs/decks.md). Cue a scene privately, then take it on a beat or blend it with the crossfader. Keep one controller in the foreground for Auto VJ, live cues and held effects. Existing rooms keep cuts until you choose a transition. New rooms start with a 1.2 second crossfade.
- **Perform → Effects rack** stacks [GPU effects](docs/fx.md). Test heavy combinations at the receiver before the show. **Audio analyzer** displays the signals available to [layer audio routing](docs/audio.md) in Create.
- **Perform / Spray can** lets you [paint over a live output](docs/interaction.md#spray-can) with phone motion or touch.
- **Map** includes [mesh and curve editing, calibration and profiles](docs/mapping.md). In **Create → Interactive camera**, choose a [motion effect](docs/interaction.md). The controller sends motion samples and keeps the camera image local.
- **Perform → Show timeline** opens the [server schedule and rehearsal tools](docs/timeline.md). **MIDI and lighting** provides [MIDI Learn, OSC, timecode, optional Ableton Link and Art-Net setup](docs/control.md). External network controls require explicit configuration.
- **Perform → Show diagnostics** runs [pre-show checks, loop analysis and installation backups](docs/health.md). Choose an emergency scene before opening the doors. Keep backup downloads private.

### Live TouchDesigner window

On a desktop using localhost or HTTPS, select a surface, open **Create → Desktop studio → Share a window** and select the TouchDesigner output. Share only the intended window. Promin sends its images to the server for private controllers and HDMI outputs. Audio is separate. Keep the sharing tab open. Use **Stop window sharing** to end capture and switch the surface to another source to clear the last image.

Use **Output → Desktop GPU output (1080p)** on the display computer and click the output for fullscreen. This uses browser window capture and JPEG streaming. It does not require a TouchDesigner plugin or provide native Spout transport. Live Cast displays a grid for this source. Use an exported loop for Cast or unattended playback.

### Brightness and color

Open **Perform → Picture** while watching the projection. **Original** sets both sliders to 100%. **Vivid** sets master brightness to 200% and saturation to 125%. Below 100%, master brightness fades the picture. Above 100%, it lifts dim and midrange colors while keeping black and white fixed. This changes the signal sent to the projector. The projector still sets the maximum light output.

Both sliders preview live on Chromecast and save when released. Picture settings affect every scene and output in the room. Rebuild recorded clips after changing them.

### Live browser output

Open the HDMI window, move it to the projector and click for fullscreen. The window follows saved edits. Keep it running for live countdowns, responsive effects and immediate scene changes. Multiple outputs use server time but are not frame-locked.

### Live Chromecast mapping

1. Install the worker in the [board guide](docs/board.md). Open **Output**, choose the projector number, check the receiver and tap **Cast live**. This replaces the current app. Allow internet access for the DashCast launcher. The receiver needs WebGL and direct access to Promin on the LAN.
2. Wait for **Live** and the frame rate. In **Map**, turn on **Grid** and drag a numbered corner while watching the projection. Lift to save the edit. Undo reverses one drag. **Realign room** also previews live. Close it to cancel or apply the correction to every scene.
3. Turn off Grid and adjust effects or change scenes. The receiver keeps drawing when the phone closes. Tap the live frame rate, select the receiver and press **Stop** to end the session. If the receiver changes networks or stops reporting frames, rescan and cast again.

The Chromecast runs a continuous page, so there is no video queue or recurring player overlay. A launch screen can appear once. The board streams edits to a temporary receiver address tied to that device's IP. It sends the active scene and read-only media access. Keep the controller link private.

Live Cast targets 30 fps. Tap the frame rate to see the render resolution. The receiver starts at 1280 × 720, or 768 × 432 for scenes with eight or more distinct visible video clips. If sustained rendering falls below target, it can step down to 960 × 540, 768 × 432, 640 × 360, 576 × 324 or 512 × 288 for the session. The image still fills the projector and saved coordinates stay fixed. A fresh Cast resets the resolution for the current scene. The reported rate counts frames drawn by the receiver. The projector's physical refresh rate can differ.

Aurora, Orbit, Prism and Contour on unmasked quads render on the GPU. Repeated patterns with the same color and speed share their animation. Aurora and Orbit use fewer, thicker lines on Cast. Masks, spanning, other shapes and video can cost more to draw. Grid is the lightest option for aligning surfaces.

Some Cast receivers decode video but give WebGL black frames. For MP4 and WebM clips up to two minutes, live Cast uses FFmpeg to build a local cache of JPEG sheets at 30 fps and up to 320 pixels on the long edge. The first use can take several seconds. The receiver stores these sheets in RGB565 to fit more detail in memory. Smooth gradients may show some banding. When multiple videos are visible, it divides its texture budget by mapped area. Larger surfaces get more detail. Repeated uses of a clip share the size of its largest surface. The player can keep up to 16 distinct loops of ten seconds or less in GPU memory after the first pass. Longer clips stream in batches and can run slower. HDMI and the controller still use the original media.

The cache lives alongside the clip in directories ending in `.frames` or `.frames-<size>`. It can be rebuilt after removal while the service is stopped. When FFmpeg is unavailable or a clip exceeds the limit, playback falls back to native video, which can appear black on affected devices.

### New Year in Halifax

In **Perform**, arm New Year for the next January 1 in America/Halifax. Use **Preview countdown on this device** to rehearse without affecting the wall. Keep HDMI or Cast live running. Recorded clips cannot take over automatically. The board needs a synchronized clock. The live receiver estimates clock offset from the quickest recent round trip and advances with a monotonic timer.

At 11:55 PM Atlantic each live projector switches to one full-screen countdown. The takeover bypasses surface boundaries, masks and spray paint. The last ten seconds use full-size digits. At midnight the year arrives with fireworks, then Midnight Bloom takes over after one minute. Blackout still works. Choose **Disarm and return to scenes** to restore the saved mapping. The stored time is for one event. Arm it again next year.

The New Year collection provides five procedural eight-second loops. The installed wall also has **New Year Cast** video versions and **Polar Voltage** TouchDesigner loops. Media is local to the board. Bass changes the live geometry of procedural scenes and the zoom and color of rendered loops. For slower receivers, the optional room field `newYearCast` points to the eight-second Midnight Bloom video. The receiver prepares it during the fireworks and falls back to the native effect if frames are unavailable.

### Media and microphone

[Render and install Tides](tools/tides/README.md) for 18 audio-reactive videos in Imports. Its five live webcam effects are built into Promin and work without the video pack.

Open **Create** and choose **Browse library** for animated patterns and media thumbnails. Search by name or collection. Related titles such as Bayou and Bayou Tidal share a card when the collection includes a base title or uses a middle dot to separate variant names. Selecting a clip changes the current layer. Use **Apply across surfaces** to repeat it. The gallery accepts optional asset fields `group`, `poster` (a local JPG filename), `portrait` and `cast` (a smaller copy for Cast). Set `beats` to the number of beats in a seamless loop to enable tempo following. Keep the same duration in both copies. Personal media stays on the server and is separate from this repository.

**Christmas** includes Candy Spiral, Frost Bloom and Santa Shuffle. All three run on an eight-second cycle at normal speed. Santa Shuffle uses the four frames of [FG-A's dancing Santa](https://www.fg-a.com/christmas2.htm) from [santa-dancing-1.gif](https://www.fg-a.com/christmas/santa-dancing-1.gif), packed locally for offline playback.

Newly selected Christmas patterns and imports start with **Audio reactive** enabled. Bass changes the patterns' shapes and sparkles, and adds zoom and color to rendered media. Disable it for a fixed loop. Existing saved layers keep their settings.

On HTTPS or localhost, tap **Start microphone** in Create or Perform and allow access. Keep the controller in the foreground. Turn on **Audio reactive** for the layers you want to drive. The browser shares numeric frequency levels, cues and estimated beat timing with Promin. Audio stays on the phone. OSC levels also work. Meter data expires after 600 ms without updates.

Pulse and beat-counted loops follow the live tempo. With a steady bass rhythm, **Use BPM** saves the estimate as the room tempo for Pulse. Detection can miss beats or follow half-time. Use the manual BPM field in Perform if needed.

For a private HTTPS address on a Tailscale board, run `tailscale serve --bg --https=443 http://127.0.0.1:8787`. Set `PROMIN_HTTPS_HOST` to the Serve hostname without scheme or path and restart Promin. Open the same secret controller path on that HTTPS host. Restrict access to trusted tailnet devices because the local proxy also permits Wi-Fi administration. Keep the LAN address available for Chromecast. An isolated hotspot alone cannot provide this Tailscale connection.

### Recorded clips

For a pre-rendered fallback, expand **Recorded clips** in Output in Chrome or Edge. Prepare one clip or all scenes, keeping the tab visible while recording. FFmpeg makes silent 1280 × 720 H.264 files at 30 fps. Grid mode prepares a separate short test clip. Select a receiver and press **Cast clip**. Chromecast can display playback controls between clips.

A checkmark means a scene has a prepared clip for that output. Rebuild after geometry or creative changes. Unprepared scenes hold the previous clip. Live input and countdowns are frozen into recorded loops. Blackout loads black video and can lag. Switching scenes can buffer. Test a full cycle on your receiver before a show. The worker requests repeat and reloads finished media when necessary. It does not guarantee gapless loops, synchronized receivers or autonomous recovery after a complete power loss.

## Storage and testing

The default data directory is `promin-data`. Override it with `PROMIN_DATA` and the port with `PROMIN_PORT`. Layout exports reference local media. Back up the whole directory privately for migration. Renders are immutable and accumulate until an operator archives unused files. Allow sufficient space for both uploads and transcodes. Uploads are capped at 1 GiB each.

- Run `cargo test` and `cargo clippy --all-targets -- -D warnings`.
- With PyChromecast 14.1.1 installed, run `python -m unittest discover -s tests`.
- For the browser test, install Playwright and Chromium. Start a disposable localhost server with an empty data directory. Set `PROMIN_TEST_URL` to its full printed URL and run `node tests/studio.cjs`. Optionally set `CHROME_BIN` to a Chromium executable. The test edits the room and renders media. Run `node tests/create.cjs` against another fresh room to test mobile nudges, gallery selection and simulated beat levels.
- For `node tests/live.cjs`, start a fresh disposable localhost server with no Cast worker. Set `PROMIN_DATA` to the same empty data directory for both processes and use the new `PROMIN_TEST_URL`. The test simulates discovery and opens a second browser page as the receiver.

- Run `node tests/integration.cjs` against another fresh room for desktop sharing, HDMI pixels and transient inputs. Run `python -B tests/control.py` after building for loopback control and lighting checks. The individual guides include feature tests.

[Product research](docs/projection-mapping-research.md) describes design references and proposed work. [MIT license](LICENSE).
