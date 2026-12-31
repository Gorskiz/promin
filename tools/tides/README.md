# Tides

Tides adds 18 silent, twelve-second loops to **Create → Browse library → Imports**. Search for Dreamcore, Cybercore, Aqua Y2K, Outrun, Op Art or Liquid Light. Each card has a still taken from its own animation. Search for **webcam** to find the five live looks shipped with the app.

| Camera effect | What the audience sees |
| --- | --- |
| Aqua prism | A cyan silhouette refracts moving bands of water |
| Velvet eclipse | A dark cutout passes over a pulsing sunset |
| Acid stencil | A moving green dot screen fills the dancer |
| Chrome ghost | A delayed violet silhouette trails polished ripples |
| Dream relay | Coral and cyan echoes separate under pastel arches |

The live effects use Promin's [camera tracking](../../docs/interaction.md). Starting the board camera is a separate control. Select **Perform → Party camera → Add party scenes** for pads. The video loops need only the mic. In Promin the sub and bass widen the crop, kick onsets drive a short pulse, and hats add a smaller accent. The clock runs independently of BPM so fast kicks never force the decoder to seek. The MP4s played outside Promin have no mic response.

## Render

Run from this directory with uv, an OpenGL 3.3 context and FFmpeg with libx264 on PATH.

```sh
uv run render.py pack --width 576 --fps 48
uv run render.py masters --width 1280 --fps 60
uv run render.py review --preview --phase 0.6
```

Use a separate output directory per encode. The first command makes lightweight files for a single K2B HDMI surface. The second makes desktop masters. The preview writes a contact sheet. To render a subset, add e.g. `--ids 0 1 2 3` for Dreamcore. Keep the default 12 seconds for the intended motion.

All geometry, lighting and textures are calculated in GLSL. The renderer samples one cycle on a half-open interval to avoid duplicating the first frame. No image models, footage or external textures are involved. Visual references included [Dream Pools](https://www.jaredpike.art/projects/dream-pools/), [Frutiger Aero](https://www.aesdes.org/2024/01/24/aesthetic-explorations-frutiger-aero/), [Movement in Squares](https://bridget-riley.publications.britishart.yale.edu/catalogue/1/) and [Liquid Loops](https://www.moma.org/collection/works/200467).

## Import

Copy the rendered pack and `install.py` to the server. From the directory containing `promin-data`, run `python3 install.py pack`. Use `--data` and `--port` for a different data directory or port. The installer reads the local controller key, uploads videos and posters through the loopback API and appends only missing titles. It preserves the active scene, surfaces and existing media. It stops on a revision conflict. A failed run may leave unreferenced uploads.

Select a loop in Imports to apply it to the current layer. Test at normal speed on a single quad with original brightness and saturation. Multi-surface mapping, extra effects and crossfades have separate rendering costs.

## Six-surface HDMI playback

The K2B kiosk draws at 1280 × 720 with a 30 Hz frame schedule. To avoid decoding multiple H.264 streams during playback, prepare the 12-second masters on a desktop with FFmpeg and FFprobe. For example, run this command in the Tides tools directory.

```sh
uv run hdmi.py "masters/Dreamcore - Lost Key.mp4" 123.mp4.astc
```

Replace `123.mp4` with the exact stored filename of the corresponding Tides asset. Place the resulting file beside that MP4 in the server's media directory. Keep the MP4 for previews and fallback. The optional stream holds 360 GPU-compressed ASTC 8×8 frames and takes 82,944,000 bytes per loop. Compression can soften fine detail. Regenerate these files separately after restoring a room with new media filenames.

Use normal playback speed on unmasked quads. The kiosk loads up to six distinct visible loops, shares clips across surfaces and releases them when they leave the scene. Until loading finishes, or on devices without ASTC support, playback uses the original MP4. Allow about 30 seconds for a new six-clip layout on the K2B before a cue. Use cuts for the lowest GPU load. Transitions, masks, additional effects, tempo-locked clips and a seventh independent video can run slower.
