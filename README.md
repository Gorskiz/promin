# Promin

Map one video onto a four-corner surface from a browser. A Rust server runs FFmpeg to bake the warp into a silent 1280 × 720 H.264 video at 30 fps. The browser can loop it fullscreen on a projector, or a Chromecast can fetch it from the server.

## Try a grid

Install stable Rust (edition 2024), a native compiler, CMake and FFmpeg with libx264 on PATH. Run these commands from the repository root.

```sh
ffmpeg -loglevel error -f lavfi -i "color=c=0x172638:s=1280x720:d=3:r=30,drawgrid=w=80:h=80:t=2:c=white,drawbox=x=8:y=8:w=1264:h=704:t=6:c=lime,drawbox=x=600:y=320:w=80:h=80:t=fill:c=orange" -c:v libx264 -pix_fmt yuv420p grid.mp4
cargo run -- grid.mp4
```

Open http://127.0.0.1:8787. Drag the four handles clockwise around the intended surface. Select **Render clip** to see the result. Move the browser to the HDMI display and select **Fullscreen**. Use **Edit corners** to adjust and render again. The source preview shows the unwarped clip until you render.

Replace grid.mp4 with a short 16:9 MP4 exported from TouchDesigner. Other aspect ratios stretch to fit. Rendering uses the CPU and requires temporary disk space. Stop with Ctrl+C. Corner positions and renders are temporary.

## Phone and Chromecast

On a trusted LAN, supply the server's IPv4 address followed by the optional Chromecast IPv4 address. For example:

```sh
cargo run --release -- grid.mp4 192.168.1.20 192.168.1.41
```

Open the printed URL on your phone. Both devices need access to TCP port 8787 on the server. Render first, then select **Cast**. This launches the default media receiver and can replace current playback. Pause and resume target the rendered URL. Finish playback before replacing a render.

Anyone who can reach the server can read the source and rendered videos and operate the controls. Cast uses an unverified device certificate. Keep the service off public networks.

## Prototype status

Local rendering tested on Windows. Chromecast commands and Armbian on the KICKPI K3B await hardware testing. Cast plays once. Automatic reconnection, saved projects, live input and remote control of the HDMI browser are still open work.

Run `cargo test` and `cargo clippy --all-targets -- -D warnings` for development checks.

[MIT license](LICENSE)
