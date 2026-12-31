# /// script
# requires-python = ">=3.10"
# dependencies = ["moderngl>=5.10", "pillow>=10"]
# ///
"""Render periodic GLSL scenes to silent, local H.264 loops and JPEG posters."""
import argparse
import json
import math
from pathlib import Path
import subprocess

import moderngl
from PIL import Image, ImageDraw

SERIES = {
    "Dreamcore": ["After School", "Cloud Stair", "Lost Key", "Lunar Baths"],
    "Cybercore": ["Helix Drive", "Thorn Angel", "Liquid Link", "Ion Engine"],
    "Aqua Y2K": ["Reef Radio", "Hilltop OS", "Blue Current", "Drop Portal"],
    "Outrun": ["Night Route", "Pacific FM"],
    "Op Art": ["Silk Screen", "Rotary"],
    "Liquid Light": ["Citrine", "Ultraviolet"],
}
TRACKS = [(style, name) for style, names in SERIES.items() for name in names]
ROOT = Path(__file__).parent
VERTEX = """#version 330
out vec2 uv;
void main(){
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(p*2.-1.,0.,1.);
    uv = (p-.5)*vec2(16./9.,-1.);
}"""


def render(args):
    width = args.width
    size = (width, width * 9 // 16)
    ctx = moderngl.create_standalone_context()
    fb = ctx.simple_framebuffer(size, components=3)
    fb.use()
    args.out.mkdir(parents=True, exist_ok=True)
    sheet = Image.new("RGB", (960, 207 * math.ceil(len(args.ids)/3)), "#0c0c10")
    labels = ImageDraw.Draw(sheet)
    catalog = []
    for pos, i in enumerate(args.ids):
        style, name = TRACKS[i]
        print(style, name, flush=True)
        group = "dream" if i < 4 else "chrome" if i < 8 else "aqua" if i < 12 else "after"
        shader = (ROOT / "common.glsl").read_text() + "\n" + (ROOT / (group + ".glsl")).read_text()
        prog = ctx.program(vertex_shader=VERTEX, fragment_shader=shader.replace("TRACK", str(i)))
        vao = ctx.vertex_array(prog, [])

        def frame(phase):
            prog["t"].value = math.tau * phase
            vao.render(vertices=3)
            return fb.read(components=3, alignment=1)

        stem = f"{style} - {name}"
        poster = Image.frombytes("RGB", size, frame(args.phase))
        x, y = 320 * (pos % 3), 207 * (pos // 3)
        sheet.paste(poster.resize((320, 180), Image.Resampling.LANCZOS), (x, y))
        labels.text((x+7, y+186), stem, fill="white")
        if not args.preview:
            poster.resize((480, 270), Image.Resampling.LANCZOS).save(args.out / (stem+".jpg"), quality=91)
            movie = args.out / (stem+".mp4")
            tmp = movie.with_suffix(".part.mp4")
            cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
                   "-s", "%dx%d" % size, "-r", str(args.fps), "-i", "-", "-an",
                   "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p",
                   "-g", str(args.fps*2), "-bf", "0", "-refs", "1", "-coder", "0",
                   "-movflags", "+faststart", str(tmp)]
            count = args.fps * args.seconds
            with subprocess.Popen(cmd, stdin=subprocess.PIPE) as enc:
                for n in range(count):
                    enc.stdin.write(frame(n/count))
                enc.stdin.close()
                if enc.wait():
                    raise RuntimeError(f"Encoding failed for {name}")
            tmp.replace(movie)
            catalog.append(stem)
        vao.release()
        prog.release()
    sheet.save(args.out / "contact.jpg", quality=95)
    if catalog:
        (args.out / "catalog.json").write_text(json.dumps(catalog, indent=2)+"\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--width", type=int, default=576)
    parser.add_argument("--fps", type=int, default=48)
    parser.add_argument("--seconds", type=int, default=12)
    parser.add_argument("--phase", type=float, default=.14)
    parser.add_argument("--ids", type=int, nargs="+", default=list(range(len(TRACKS))))
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args()
    if args.width <= 0 or args.width % 32 or args.fps <= 0 or args.seconds <= 0:
        parser.error("use a positive width divisible by 32 and positive fps and duration")
    if any(i < 0 or i >= len(TRACKS) for i in args.ids):
        parser.error("track index out of range")
    render(args)
